import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadCategoryColors, saveCategoryColors } from '../../src/utils/categoryColors';
import { cleanTopic, loadIssues } from '../../src/utils/issueStorage';

const fakeStorage = (initial: Record<string, string>) => {
  const m = new Map(Object.entries(initial));
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() };
};
afterEach(() => vi.unstubAllGlobals());

describe('saved data of the wrong shape (valid JSON that is not what was written)', () => {
  it('colour settings: null, a list, numbers or a map of junk give no colours and no error', () => {
    for (const raw of ['null', '[]', '123', '"x"', '{"a.ifc":null}', '{"a.ifc":[1]}', '{"a.ifc":{"IFCWALL":5}}']) {
      vi.stubGlobal('localStorage', fakeStorage({ kubiro_category_colors: raw }));
      expect(loadCategoryColors(['a.ifc'])).toEqual({});
      expect(() => saveCategoryColors(['a.ifc'], { IFCWALL: '#ff0000' })).not.toThrow();
      expect(loadCategoryColors(['a.ifc'])).toEqual({ IFCWALL: '#ff0000' });
    }
  });

  it('colour settings written by the app are read back', () => {
    vi.stubGlobal('localStorage', fakeStorage({ kubiro_category_colors: '{"a.ifc":{"IFCWALL":"#112233"}}' }));
    expect(loadCategoryColors(['a.ifc'])).toEqual({ IFCWALL: '#112233' });
  });

  it('issues: entries that are not issues are dropped and missing parts get defaults', () => {
    vi.stubGlobal('localStorage', fakeStorage({ 'kubiro_bcf_issues_v1': JSON.stringify([null, 5, {}, { guid: 'g1' }, { guid: 'g2', title: 7, comments: [null, { text: 'hi' }], viewpoints: [{}, { camera: { position: [1, 2, 3], target: [0, 0, 0] } }] }]) }));
    const issues = loadIssues();
    expect(issues.map((i) => i.guid)).toEqual(['g1', 'g2']);
    expect(issues[0]).toMatchObject({ title: '(untitled)', status: 'Open', comments: [], viewpoints: [] });
    expect(issues[1].title).toBe('(untitled)');
    expect(issues[1].comments).toHaveLength(1);
    expect(issues[1].viewpoints).toHaveLength(1);
    expect(issues[1].viewpoints[0]).toMatchObject({ clips: [], components: [], fov: 50 });
  });

  it('an issue as the app writes it is kept whole', () => {
    const t = { guid: 'g', title: 'T', description: 'd', status: 'Closed', priority: 'High', author: 'a', createdAt: 'c', modifiedAt: 'm', assignedTo: 'z', comments: [{ guid: 'c1', author: 'a', date: 'd', text: 'x', viewpointGuid: 'v1' }], viewpoints: [{ guid: 'v1', camera: { position: [1, 2, 3] as [number, number, number], target: [0, 0, 0] as [number, number, number] }, fov: 40, clips: [{ axis: 'x' as const, position: 1, flip: false }], components: [{ ifcGuid: 'abc' }], snapshot: 'data:image/png;base64,AA==' }] };
    expect(cleanTopic(JSON.parse(JSON.stringify(t)))).toEqual(t);
  });
});
