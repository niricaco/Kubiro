import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = path.resolve(import.meta.dirname, '../../.github/workflows');
const files = fs.readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f));
const read = (f: string) => fs.readFileSync(path.join(DIR, f), 'utf8').replace(/\r\n/g, '\n');

describe('GitHub workflows', () => {
  it('actions that are not from GitHub are pinned to an exact commit', () => {
    const loose = files.flatMap((f) =>
      [...read(f).matchAll(/^\s*(?:- )?uses:\s*(\S+)/gm)].map((m) => m[1]).filter((u) => !/^actions\//.test(u) && !/@[0-9a-f]{40}$/.test(u)).map((u) => `${f}: ${u}`));
    expect(loose).toEqual([]);
  });

  it('every workflow states its permissions, and none gives write access to the contents to all of its jobs', () => {
    for (const f of files) {
      const top = read(f).split(/^jobs:/m)[0];
      expect(top, f).toMatch(/^permissions:\n(?: {2}\S.*\n)+/m);
      expect(top, f).not.toMatch(/^permissions:\s*write-all|^ {2}contents:\s*write/m);
    }
  });

  it('only the job that publishes the release may write to the repository', () => {
    const jobs = read('build-desktop.yml').split(/^jobs:/m)[1].split(/^ {2}(?=[\w-]+:\n)/m).slice(1);
    const writers = jobs.filter((j) => /contents:\s*write/.test(j)).map((j) => j.slice(0, j.indexOf(':')));
    expect(writers).toEqual(['release']);
  });
});
