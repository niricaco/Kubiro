import { describe, expect, it } from 'vitest';
import { lnk } from '../helpers/lnk';
import { fileUrlToPath, parseLnk, parseUrlShortcut, shortcutPathsFromDrop, shortcutTarget } from '../../src/utils/shortcuts';

describe('Windows shortcuts (.lnk)', () => {
  it('reads a local target path, also after a target ID list', () => {
    expect(parseLnk(lnk({ local: 'D:\\Projects\\HVAC\\model.ifc', idList: true }))?.target).toBe('D:\\Projects\\HVAC\\model.ifc');
  });
  it('prefers the Unicode path, so accented folder names survive', () => {
    expect(parseLnk(lnk({ local: 'D:\\Tervek\\Gépészet\\épület.ifc', unicode: true }))?.target).toBe('D:\\Tervek\\Gépészet\\épület.ifc');
  });
  it('reads a network share target (server name + path suffix)', () => {
    expect(parseLnk(lnk({ net: '\\\\nas\\projects', suffix: 'Struct\\frame.ifc' }))?.target).toBe('\\\\nas\\projects\\Struct\\frame.ifc');
  });
  it('reads the relative path after the description string', () => {
    const info = parseLnk(lnk({ local: 'C:\\x\\a.ifc', name: 'Architecture model', relative: '..\\..\\Arch\\a.ifc' }));
    expect(info).toEqual({ target: 'C:\\x\\a.ifc', relativePath: '..\\..\\Arch\\a.ifc' });
    expect(shortcutTarget('a.lnk', lnk({ relative: '..\\b.ifc' }))).toBe('..\\b.ifc');
  });
  it('rejects bytes that are not a shell link, and survives a cut file', () => {
    expect(parseLnk(new TextEncoder().encode('not a shortcut at all, but long enough to have a header of seventy-six bytes'))).toBeNull();
    const full = lnk({ local: 'D:\\a\\b.ifc', name: 'x', relative: 'b.ifc' });
    expect(() => parseLnk(full.subarray(0, 90))).not.toThrow();
  });
});

describe('Internet shortcuts (.url) and file addresses', () => {
  it('reads a file:/// address and ignores web addresses', () => {
    expect(parseUrlShortcut('[InternetShortcut]\r\nURL=file:///D:/Projekt%20A/MEP/sprinkler.ifc\r\n')).toBe('D:\\Projekt A\\MEP\\sprinkler.ifc');
    expect(parseUrlShortcut('[InternetShortcut]\nURL=https://kubiro.app/\n')).toBeNull();
    expect(shortcutTarget('site.url', new TextEncoder().encode('[InternetShortcut]\nURL=https://example.com'))).toBeNull();
  });
  it('turns file URLs into Windows, UNC and POSIX paths', () => {
    expect(fileUrlToPath('file:///C:/a/b.ifc')).toBe('C:\\a\\b.ifc');
    expect(fileUrlToPath('file://server/share/x.ifc')).toBe('\\\\server\\share\\x.ifc');
    expect(fileUrlToPath('file:///home/me/x.ifc')).toBe('/home/me/x.ifc');
  });
});

describe('desktop: paths of the shortcuts in a drop', () => {
  const f = (name: string) => new File([], name);
  it('uses a shortcut\'s own path, else places it under its dropped folder', () => {
    const root = f('Package');
    const own = f('own.lnk');
    const inner = f('inner.lnk');
    const pathOf = (x: File) => (x === root ? 'D:\\Jobs\\Package\\' : x === own ? 'D:\\Desk\\own.lnk' : '');
    expect(
      shortcutPathsFromDrop(
        [
          { file: own, relPath: 'own.lnk' },
          { file: inner, relPath: 'Package/MEP/inner.lnk' },
          { file: f('lost.lnk'), relPath: 'Elsewhere/lost.lnk' },
        ],
        [root, own],
        pathOf,
        '\\',
      ),
    ).toEqual(['D:\\Desk\\own.lnk', 'D:\\Jobs\\Package\\MEP\\inner.lnk']);
  });

describe('an Internet shortcut made to be slow', () => {
  it('is read in a moment', () => {
    for (const text of ['\n'.repeat(100_000), `URL=${' '.repeat(100_000)}x`, `URL=file:///a${' '.repeat(100_000)}x`]) {
      const started = performance.now();
      parseUrlShortcut(text);
      expect(performance.now() - started).toBeLessThan(200);
    }
  });
  it('still gives the path with spaces around it', () => {
    expect(parseUrlShortcut('[InternetShortcut]\r\n URL = file:///D:/a%20b/x.ifc  \r\n')).toBe('D:\\a b\\x.ifc');
  });
});
});
