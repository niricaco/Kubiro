import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_NAME_RE } from '../../src/utils/cloudLink';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { OPEN_EXTENSIONS, filesFromArgv } = require('../../electron/openFiles.cjs') as {
  OPEN_EXTENSIONS: string[];
  filesFromArgv: (argv: string[], exists?: (p: string) => boolean) => string[];
};

describe('desktop: files the OS hands to the app', () => {
  it('opens exactly the model formats the app opens (PDF stays out of the OS association)', () => {
    const appExts = [...SUPPORTED_NAME_RE.source.matchAll(/[a-z0-9]+/g)].map((m) => m[0]).filter((e) => !['i'].includes(e));
    const wanted = OPEN_EXTENSIONS.filter((e) => SUPPORTED_NAME_RE.test(`x.${e}`));
    expect(wanted).toEqual(OPEN_EXTENSIONS); // nothing the app cannot open
    for (const e of OPEN_EXTENSIONS) expect(SUPPORTED_NAME_RE.test(`model.${e.toUpperCase()}`)).toBe(true);
    expect(appExts.filter((e) => !OPEN_EXTENSIONS.includes(e) && e !== 'pdf' && e.length > 1 && SUPPORTED_NAME_RE.test(`x.${e}`))).toEqual([]);
    expect(OPEN_EXTENSIONS).not.toContain('pdf');
  });

  it('keeps electron-builder\'s file associations in line with that list', () => {
    const yml = fs.readFileSync('electron-builder.yml', 'utf8');
    const m = yml.match(/ext: \[([^\]]+)\]/);
    expect(m).toBeTruthy();
    expect(m![1].split(',').map((s) => s.trim())).toEqual(OPEN_EXTENSIONS);
  });

  it('takes supported, existing files from the command line and skips options and the app path', () => {
    const exists = (p: string) => !p.includes('missing');
    expect(filesFromArgv(['.', '--no-sandbox', 'C:\\work\\plan.IFC', '/tmp/a.glb', '/tmp/missing.ifc', '/tmp/notes.txt', '/tmp/a.glb'], exists)).toEqual([
      'C:\\work\\plan.IFC',
      '/tmp/a.glb',
    ]);
    expect(filesFromArgv([], exists)).toEqual([]);
  });
});

describe('the lists of openable file types agree', () => {
  it('the app, the desktop association, the link check and the file dialog open the same formats', async () => {
    const { MODEL_EXTENSIONS, PICKER_EXTENSIONS, OPENABLE_NAME_RE } = await import('../../src/utils/openTypes');
    expect([...MODEL_EXTENSIONS]).toEqual(OPEN_EXTENSIONS);
    for (const e of MODEL_EXTENSIONS) {
      expect(SUPPORTED_NAME_RE.test(`m.${e}`), e).toBe(true);
      expect(PICKER_EXTENSIONS, e).toContain(`.${e}`); // the dialog must offer it (.brp was missing)
      expect(OPENABLE_NAME_RE.test(`M.${e.toUpperCase()}`), e).toBe(true);
    }
    expect(OPENABLE_NAME_RE.test('a.pdf')).toBe(true);
    expect(OPENABLE_NAME_RE.test('a.nwd')).toBe(false);
    expect(OPENABLE_NAME_RE.test('a.txt')).toBe(false);
    expect(PICKER_EXTENSIONS).toEqual(expect.arrayContaining(['.pdf', '.nwd', '.nwc']));
    // Open Models imports BCF issue files, so the file dialog must let the user pick them (1.86.22 offered only models)
    expect(PICKER_EXTENSIONS).toEqual(expect.arrayContaining(['.bcfzip', '.bcf']));
  });
});
