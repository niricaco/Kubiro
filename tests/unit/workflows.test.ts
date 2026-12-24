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

  it('a job that may write (repository contents, Pages, identity token) installs no packages and runs no package scripts', () => {
    const offenders: string[] = [];
    for (const f of files) {
      const text = read(f);
      const [top, body = ''] = text.split(/^jobs:/m);
      const writes = (t: string) => /^\s+[\w-]+:\s*write\s*$/m.test(t);
      // a workflow-level write permission reaches every job
      for (const job of body.split(/^ {2}(?=[\w-]+:\n)/m).slice(1)) {
        const name = job.slice(0, job.indexOf(':'));
        if ((writes(top) || writes(job)) && /\b(npm|npx|pnpm|yarn)\s/.test(job.replace(/^\s*#.*$/gm, ''))) offenders.push(`${f}: ${name}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the release still gets the command line tools: a read-only job builds the zip and the release waits for it', () => {
    const text = read('build-desktop.yml');
    const jobs = Object.fromEntries(text.split(/^jobs:/m)[1].split(/^ {2}(?=[\w-]+:\n)/m).slice(1).map((j) => [j.slice(0, j.indexOf(':')), j]));
    expect(jobs.cli).toMatch(/npm run build:cli/);
    expect(jobs.cli).toMatch(/path: release\/kubiro-cli-\*\.zip/);
    expect(jobs.cli).not.toMatch(/contents:\s*write/);
    expect(jobs.release).toMatch(/needs: \[test, build, cli\]/);
    expect(jobs.release).toMatch(/merge-multiple: true/);
    expect(jobs.release).toMatch(/artifacts\/kubiro-cli-\*\.zip/);
  });
});
