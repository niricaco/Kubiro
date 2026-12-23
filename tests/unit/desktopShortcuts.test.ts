import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
type Res = { files: string[]; unresolved: { shortcut: string; target: string | null; reason: string }[] };
const { resolveDropPaths } = require('../../electron/shortcuts.cjs') as {
  resolveDropPaths: (paths: string[], readTarget: (p: string) => Promise<string | null>) => Promise<Res>;
};

// A project package folder that only holds shortcuts to models elsewhere (as a real IFC package does to avoid copies).
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kubiro-lnk-'));
const w = (rel: string, data = 'x') => {
  const p = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data);
  return p;
};
const arch = w('elsewhere/Arch/arch.ifc');
const mep = w('elsewhere/MEP/mep.IFC');
w('elsewhere/Struct/frame.ifc');
w('elsewhere/Struct/notes.txt');
const readme = w('elsewhere/readme.txt');
w('package/README.txt');
const targets: Record<string, string | null> = {
  [w('package/Arch.lnk')]: arch,
  [w('package/sub/MEP.lnk')]: mep,
  [w('package/Struct folder.lnk')]: path.join(tmp, 'elsewhere/Struct'),
  [w('package/old.lnk')]: path.join(tmp, 'gone/old.ifc'),
  [w('package/text.lnk')]: readme,
  [w('package/broken.lnk')]: null,
  [w('package/relative.lnk')]: '../elsewhere/Arch/arch.ifc',
  [w('package/website.url')]: null,
};
const readTarget = async (p: string) => targets[p] ?? null;
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('desktop: shortcuts in a dropped folder open the models they point to', () => {
  it('follows shortcuts in the folder and its subfolders, a shortcut to a folder and a relative target', async () => {
    const res = await resolveDropPaths([path.join(tmp, 'package')], readTarget);
    expect(res.files.map((f) => path.relative(tmp, f)).sort()).toEqual(
      [path.join('elsewhere', 'Arch', 'arch.ifc'), path.join('elsewhere', 'MEP', 'mep.IFC'), path.join('elsewhere', 'Struct', 'frame.ifc')].sort(),
    );
  });
  it('reports shortcuts it cannot open with the reason, and ignores web bookmarks', async () => {
    const res = await resolveDropPaths([path.join(tmp, 'package')], readTarget);
    const why = Object.fromEntries(res.unresolved.map((u) => [path.basename(u.shortcut), u.reason]));
    expect(why).toEqual({ 'old.lnk': 'missing', 'text.lnk': 'unsupported', 'broken.lnk': 'unreadable' });
  });
  it('also follows a shortcut file dropped on its own; models dropped directly are left to the window', async () => {
    const res = await resolveDropPaths([path.join(tmp, 'package', 'sub', 'MEP.lnk'), arch], readTarget);
    expect(res).toEqual({ files: [mep], unresolved: [] });
  });
});

describe('desktop: shortcuts that point to another computer are left to the user', () => {
  const { resolveShortcutPaths, isForeignTarget } = require('../../electron/shortcuts.cjs') as {
    resolveShortcutPaths: (
      paths: string[],
      readTarget: (p: string) => Promise<string | null>,
      fsx: { stat: (p: string) => Promise<unknown>; readdir: (p: string) => Promise<unknown[]> },
    ) => Promise<Res>;
    isForeignTarget: (shortcut: string, target: string) => boolean;
  };
  const watch = () => {
    const touched: string[] = [];
    const fsx = {
      stat: async (p: string) => {
        touched.push(p);
        return { isDirectory: () => false, isFile: () => true };
      },
      readdir: async (p: string) => {
        touched.push(p);
        return [];
      },
    };
    return { touched, fsx };
  };

  it('a network target is not read and is reported with its own reason', async () => {
    for (const target of ['\\\\server.example\\share\\model.ifc', '//server.example/share/model.ifc', '\\\\?\\UNC\\server.example\\share\\model.ifc']) {
      const { touched, fsx } = watch();
      const r = await resolveShortcutPaths(['C:\\drop\\model.lnk'], async () => target, fsx);
      expect(touched, target).toEqual([]);
      expect(r.files, target).toEqual([]);
      expect(r.unresolved.map((u) => u.reason), target).toEqual(['network']);
    }
  });
  it('an Internet shortcut with a file address on another computer is treated the same', async () => {
    const { parseUrlShortcut } = await import('../../src/utils/shortcuts');
    const target = parseUrlShortcut('[InternetShortcut]\r\nURL=file://server.example/share/model.ifc\r\n');
    const { touched, fsx } = watch();
    const r = await resolveShortcutPaths(['C:\\drop\\model.url'], async () => target, fsx);
    expect(touched).toEqual([]);
    expect(r.unresolved.map((u) => u.reason)).toEqual(['network']);
  });
  it('a device path is never a model', async () => {
    const { touched, fsx } = watch();
    const r = await resolveShortcutPaths(['C:\\drop\\a.lnk', 'C:\\drop\\b.lnk'], async (p) => (p.endsWith('a.lnk') ? '\\\\.\\pipe\\x.ifc' : '\\\\?\\GLOBALROOT\\Device\\x.ifc'), fsx);
    expect(touched).toEqual([]);
    expect(r.unresolved.map((u) => u.reason)).toEqual(['network', 'network']);
  });
  it('a shortcut on a network share may lead to the same share, and local targets stay allowed', () => {
    expect(isForeignTarget('\\\\Srv\\Projects\\pkg\\a.lnk', '\\\\srv\\projects\\models\\a.ifc')).toBe(false);
    expect(isForeignTarget('\\\\srv\\projects\\pkg\\a.lnk', '\\\\other\\projects\\a.ifc')).toBe(true);
    expect(isForeignTarget('\\\\srv\\projects\\pkg\\a.lnk', '\\\\srv\\other\\a.ifc')).toBe(true);
    expect(isForeignTarget('C:\\drop\\a.lnk', 'D:\\models\\a.ifc')).toBe(false);
    expect(isForeignTarget('C:\\drop\\a.lnk', '\\\\?\\D:\\models\\a.ifc')).toBe(false);
    expect(isForeignTarget('/home/u/drop/a.lnk', '/srv/models/a.ifc')).toBe(false);
  });
});
