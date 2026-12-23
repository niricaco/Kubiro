import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildBcfZip, type BcfTopic, type BcfVersion } from '../../src/engine/bcf';

// The BCF files Kubiro writes are checked against the official buildingSMART schemas (tests/fixtures/bcf-schemas) with xmllint.
const hasXmllint = spawnSync('xmllint', ['--version']).status === 0;
if (!hasXmllint && process.env.CI) throw new Error('xmllint is needed for the BCF schema check (apt install libxml2-utils)');

const vp = (guid: string, extra: Partial<BcfTopic['viewpoints'][number]> = {}): BcfTopic['viewpoints'][number] => ({
  guid,
  camera: { position: [10, 5, 8], target: [0, 1, 0] },
  fov: 50,
  clips: [{ axis: 'y', position: 2.5, flip: false }],
  components: [{ ifcGuid: '2O2Fr$t4X7Zf8NOew3FLOH' }, { authoringToolId: 'a.step|12' }],
  hidden: [{ ifcGuid: '3ZvctVUKr0kugbFTf53O9L' }],
  ...extra,
});
const topic = (guid: string, extra: Partial<BcfTopic> = {}): BcfTopic => ({
  guid,
  title: 'A clash',
  description: 'Two elements overlap',
  status: 'Open',
  priority: 'Normal',
  author: 'someone@example.com',
  createdAt: '2026-12-23T10:00:00.000Z',
  modifiedAt: '2026-12-23T10:00:00.000Z',
  comments: [{ guid: '11111111-1111-4111-8111-111111111111', author: 'a@b.c', date: '2026-12-23T11:00:00.000Z', text: 'seen', viewpointGuid: '22222222-2222-4222-8222-222222222222' }],
  viewpoints: [vp('22222222-2222-4222-8222-222222222222')],
  ...extra,
});

// the cases that real use produces: nothing typed, nothing selected, no view, odd characters, other formats
const cases: [string, BcfTopic[]][] = [
  ['complete topic', [topic('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', { assignedTo: 'x@y.z' })]],
  ['empty description and priority', [topic('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', { description: '', priority: '' })]],
  ['no components selected, nothing hidden', [topic('cccccccc-cccc-4ccc-8ccc-cccccccccccc', { viewpoints: [vp('22222222-2222-4222-8222-222222222222', { components: [], hidden: [], clips: [] })] })]],
  ['no viewpoint at all', [topic('dddddddd-dddd-4ddd-8ddd-dddddddddddd', { viewpoints: [], comments: [] })]],
  ['odd text and a due-date-like title', [topic('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', { title: 'Árvíztűrő <b>&"1', description: 'a\nb\t<c>' })]],
  ['comment without a viewpoint, custom status', [topic('ffffffff-ffff-4fff-8fff-ffffffffffff', { status: 'Waiting for design', comments: [{ guid: '33333333-3333-4333-8333-333333333333', author: 'a', date: '2026-12-23T11:00:00.000Z', text: 'x' }] })]],
  ['empty title, status and author', [topic('abababab-abab-4bab-8bab-abababababab', { title: '', status: '', author: '', comments: [{ guid: '33333333-3333-4333-8333-333333333334', author: '', date: '2026-12-23T11:00:00.000Z', text: '' }] })]],
  ['two topics, two viewpoints, a snapshot', [
    topic('99999999-9999-4999-8999-999999999991', { viewpoints: [vp('44444444-4444-4444-8444-444444444441', { aspect: 1.5, snapshot: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' }), vp('44444444-4444-4444-8444-444444444442')], comments: [] }),
    topic('99999999-9999-4999-8999-999999999992'),
  ]],
];

const schemaOf = (version: BcfVersion, name: string) => path.resolve('tests/fixtures/bcf-schemas', version, name);

function check(version: BcfVersion, topics: BcfTopic[]): string[] {
  const dir = mkdtempSync(path.join(tmpdir(), 'bcfschema-'));
  const problems: string[] = [];
  try {
    const files = unzipSync(buildBcfZip(topics, version));
    for (const [name, data] of Object.entries(files)) {
      const base = path.basename(name);
      const xsd = base === 'markup.bcf' ? 'markup.xsd' : base.endsWith('.bcfv') ? 'visinfo.xsd' : base === 'bcf.version' ? 'version.xsd' : base === 'extensions.xml' ? 'extensions.xsd' : '';
      if (!xsd) continue;
      const f = path.join(dir, 'f.xml');
      writeFileSync(f, data);
      const r = spawnSync('xmllint', ['--noout', '--schema', schemaOf(version, xsd), f], { encoding: 'utf8' });
      if (r.status !== 0) problems.push(`${name}: ${r.stderr.split('\n').filter((l) => !l.includes('validates') && l.trim()).slice(0, 3).join(' | ')}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return problems;
}

describe.skipIf(!hasXmllint)('BCF files written by Kubiro are valid against the buildingSMART schemas', () => {
  for (const version of ['2.1', '3.0'] as const) {
    for (const [name, topics] of cases) {
      it(`${version}: ${name}`, () => {
        expect(check(version, topics)).toEqual([]);
      });
    }
  }
});
