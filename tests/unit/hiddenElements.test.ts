import { describe, expect, it } from 'vitest';
import { hiddenKeys, resolveHiddenKeys } from '../../src/utils/hiddenElements';
import type { LoadedIfcModel } from '../../src/types/bim';

const el = (modelId: string, expressID: number, globalId: string) => ({ id: `${modelId}:${expressID}`, expressID, globalId });
const model = (id: string, fileName: string, schema: string, els: ReturnType<typeof el>[]) =>
  ({ id, fileName, schema, elements: new Map(els.map((e) => [e.expressID, e])) }) as unknown as LoadedIfcModel;

describe('hiddenElements', () => {
  const a = model('m1', 'a.ifc', 'IFC4', [el('m1', 5, 'GUID-5'), el('m1', 6, 'GUID-6')]);
  const b = model('m2', 'b.step', 'STEP', [el('m2', 1, 'mesh_x')]);
  it('round-trips IFC and non-IFC elements through file-name keys', () => {
    const keys = hiddenKeys([a, b], new Set(['m1:5', 'm2:1']), 'file');
    expect(keys).toEqual(['g:GUID-5', 'f:b.step|1']);
    // after a reload the model ids differ
    const a2 = model('n1', 'a.ifc', 'IFC4', [el('n1', 50, 'GUID-5')]);
    const b2 = model('n2', 'b.step', 'STEP', [el('n2', 1, 'mesh_y')]);
    expect([...resolveHiddenKeys([a2, b2], keys)].sort()).toEqual(['n1:50', 'n2:1']);
  });
  it('index keys carry no file names', () => {
    const keys = hiddenKeys([a, b], new Set(['m2:1']), 'index');
    expect(keys).toEqual(['i:1|1']);
    expect(keys[0]).not.toContain('b.step');
    expect([...resolveHiddenKeys([a, b], keys)]).toEqual(['m2:1']);
  });
  it('ignores unknown keys', () => {
    expect(resolveHiddenKeys([a], ['g:nope', 'f:zzz|1', 'x', 'i:9|1']).size).toBe(0);
  });
});
