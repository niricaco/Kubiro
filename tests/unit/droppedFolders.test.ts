import { describe, expect, it } from 'vitest';
import { collectDropped } from '../../src/utils/fileHandles';

type Fake = { isFile: boolean; isDirectory: boolean; name: string; file?: (ok: (f: File) => void, err?: (e: unknown) => void) => void; createReader?: () => { readEntries: (ok: (e: Fake[]) => void) => void } };
const file = (name: string): Fake => ({ isFile: true, isDirectory: false, name, file: (ok) => ok(new File(['x'], name)) });
const dir = (name: string, children: Fake[]): Fake => ({
  isFile: false,
  isDirectory: true,
  name,
  createReader: () => {
    let done = false;
    return {
      readEntries: (ok) => {
        if (done) ok([]);
        else {
          done = true;
          ok(children);
        }
      },
    };
  },
});
const drop = (entries: Fake[]) =>
  ({
    files: [],
    items: entries.map((e) => ({ kind: 'file', webkitGetAsEntry: () => e })),
  }) as unknown as DataTransfer;
const accept = (n: string) => /\.(ifc|glb)$/i.test(n);

describe('dropping folders', () => {
  it('reads a folder recursively, keeps supported files and skips the rest quietly', async () => {
    const res = await collectDropped(drop([dir('proj', [file('a.ifc'), file('notes.txt'), dir('sub', [file('c.GLB'), file('.hidden.ifc')])])]), accept);
    expect(res.hadFolder).toBe(true);
    expect(res.files.map((f) => f.name).sort()).toEqual(['a.ifc', 'c.GLB']);
  });
  it('a folder without supported files gives no files but is reported as a folder', async () => {
    const res = await collectDropped(drop([dir('docs', [file('readme.txt')])]), accept);
    expect(res).toMatchObject({ hadFolder: true, files: [] });
  });
  it('files dropped next to a folder are kept as they are', async () => {
    const res = await collectDropped(drop([file('x.step'), dir('p', [file('b.ifc')])]), accept);
    expect(res.files.map((f) => f.name).sort()).toEqual(['b.ifc', 'x.step']);
  });
});

describe('dropping folders with Windows shortcuts', () => {
  it('collects the shortcuts with their path in the drop, apart from the model files', async () => {
    const res = await collectDropped(drop([dir('pkg', [file('a.ifc'), file('Arch.lnk'), dir('mep', [file('MEP.LNK'), file('web.url')])])]), accept);
    expect(res.files.map((f) => f.name)).toEqual(['a.ifc']);
    expect(res.shortcuts.map((s) => s.relPath).sort()).toEqual(['pkg/Arch.lnk', 'pkg/mep/MEP.LNK', 'pkg/mep/web.url']);
  });
  it('a shortcut the browser refuses to read is still listed, and the other files still open', async () => {
    const refused: Fake = { isFile: true, isDirectory: false, name: 'x.lnk', file: (_ok, err?: (e: unknown) => void) => err?.(new Error('blocked')) } as Fake;
    const res = await collectDropped(drop([dir('pkg', [refused, file('b.glb')])]), accept);
    expect(res.files.map((f) => f.name)).toEqual(['b.glb']);
    expect(res.shortcuts.map((s) => s.relPath)).toEqual(['pkg/x.lnk']);
  });
});
