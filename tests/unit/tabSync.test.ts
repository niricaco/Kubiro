import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BcfTopic } from '../../src/engine/bcf';
import { loadAnnotations, mergeStoredAnnotations, saveAnnotations, type Annotation } from '../../src/utils/annotations';
import { createIssueSync, loadIssues } from '../../src/utils/issueStorage';
import { mergeLists } from '../../src/utils/mergeLists';

const item = (id: string, v = 0) => ({ id, v });
const merge = (base: { id: string; v: number }[], mine: { id: string; v: number }[], theirs: { id: string; v: number }[]) =>
  mergeLists(base, mine, theirs, (x) => x.id);

describe('mergeLists: two tabs changed the same list', () => {
  const a = item('a');
  const b = item('b');
  it('keeps what both sides added, new ones in front or at the end as they stood', () => {
    expect(merge([a], [item('new'), a, item('last')], [item('theirs'), item('a')]).map((x) => x.id)).toEqual(['new', 'theirs', 'a', 'last']);
  });
  it('drops what either side removed', () => {
    expect(merge([a, b], [b], [item('a'), item('b')]).map((x) => x.id)).toEqual(['b']);
    expect(merge([a, b], [a, b], [item('b')]).map((x) => x.id)).toEqual(['b']);
  });
  it('takes their change of an item left alone here, and keeps a change made here', () => {
    expect(merge([a, b], [a, item('b', 1)], [item('a', 2), item('b', 3)])).toEqual([item('a', 2), item('b', 1)]);
  });
  it('keeps an item changed here although the other side removed it', () => {
    expect(merge([a], [item('a', 1)], [])).toEqual([item('a', 1)]);
  });
});

describe('issues of several tabs', () => {
  const topic = (guid: string): BcfTopic => ({ guid, title: guid, description: '', status: 'Open', priority: 'Normal', author: '', createdAt: '', modifiedAt: '', comments: [], viewpoints: [] });
  let full = false;
  beforeEach(() => {
    const m = new Map<string, string>();
    full = false;
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (full) throw new Error('quota');
        m.set(k, v);
      },
    });
    return () => vi.unstubAllGlobals();
  });

  it('a tab that saves later keeps the issue another tab stored', () => {
    const one = createIssueSync();
    const two = createIssueSync();
    one.sync([topic('one')]);
    expect(two.sync([topic('two')]).issues.map((x) => x.guid).sort()).toEqual(['one', 'two']);
    expect(loadIssues()).toHaveLength(2);
  });
  it('an issue there was no room for is not lost when another tab stores something', () => {
    const one = createIssueSync();
    const two = createIssueSync();
    full = true;
    const mine = [topic('one')];
    expect(one.sync(mine)).toEqual({ issues: mine, saved: false });
    full = false;
    two.sync([topic('two')]);
    expect(one.sync(mine).issues.map((x) => x.guid).sort()).toEqual(['one', 'two']);
  });
  it('comments and field changes made to the same issue in two tabs are joined', () => {
    createIssueSync().sync([topic('x')]);
    const one = createIssueSync();
    const two = createIssueSync();
    const comment = (guid: string) => ({ guid, author: '', date: '', text: guid });
    one.sync([{ ...one.initial[0], comments: [comment('c1')], status: 'Closed' }]);
    const [joined] = two.sync([{ ...two.initial[0], comments: [comment('c2')], title: 'new title' }]).issues;
    expect(joined.comments.map((c) => c.guid).sort()).toEqual(['c1', 'c2']);
    expect(joined).toMatchObject({ status: 'Closed', title: 'new title' });
    expect(loadIssues()).toEqual([joined]);
  });
  it('returns the same array when nothing came in', () => {
    const one = createIssueSync();
    const mine = [topic('one')];
    expect(one.sync(mine).issues).toBe(mine);
    expect(one.sync(mine).issues).toBe(mine);
  });
});

describe('markup of several tabs', () => {
  const mark = (id: string): Annotation => ({ id, kind: 'pen', color: '#f00', width: 4, pts: [[0, 0, 0]], t: 1 });
  it('joins the marks of both, and keeps the marks of a file dropped from a full store', () => {
    const m: Record<string, string> = {};
    const s = { getItem: (k: string) => m[k] ?? null, setItem: (k: string, v: string) => void (m[k] = v) };
    saveAnnotations('plan', [mark('theirs')], s);
    expect(mergeStoredAnnotations('plan', [], [mark('mine')], s).map((x) => x.id).sort()).toEqual(['mine', 'theirs']);
    const kept = [mark('old')];
    expect(mergeStoredAnnotations('dropped', kept, kept, s)).toEqual(kept);
  });

  it('the last mark of a file deleted in one tab does not come back from the other', () => {
    const m: Record<string, string> = {};
    const s = { getItem: (k: string) => m[k] ?? null, setItem: (k: string, v: string) => void (m[k] = v) };
    saveAnnotations('plan', [mark('m1')], s);
    const baseA = loadAnnotations('plan', s);
    const baseB = loadAnnotations('plan', s);
    saveAnnotations('plan', mergeStoredAnnotations('plan', baseA, [], s), s);
    // the other tab only looks (storage event) ...
    expect(mergeStoredAnnotations('plan', baseB, baseB, s)).toEqual([]);
    // ... or draws at the same moment
    saveAnnotations('plan', mergeStoredAnnotations('plan', baseB, [...baseB, mark('m2')], s), s);
    expect(loadAnnotations('plan', s).map((x) => x.id)).toEqual(['m2']);
  });
  it('the empty entry of a cleared file never pushes out a file with marks', () => {
    const m: Record<string, string> = {};
    const s = { getItem: (k: string) => m[k] ?? null, setItem: (k: string, v: string) => void (m[k] = v) };
    for (let i = 0; i < 60; i++) saveAnnotations(`f${i}`, [mark('a')], s);
    saveAnnotations('f59', [], s);
    saveAnnotations('new', [mark('a')], s);
    expect(loadAnnotations('f0', s)).toHaveLength(1);
  });
});
