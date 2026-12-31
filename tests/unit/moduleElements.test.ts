import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { elementInfo, listElements, modelInfo } from '../../src/extensions/host';
import type { IfcElementRecord, LoadedIfcModel } from '../../src/types/bim';

// models.elements / kubiro.elements: what a module sees of the building (type + box, no properties)
const el = (modelId: string, n: number, ifcType: string, min: number[], max: number[]): IfcElementRecord =>
  ({ id: `${modelId}:${n}`, modelId, expressID: n, ifcType, name: `${ifcType} ${n}`, storeyId: 1, storeyName: 'L0', worldBox: new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)) }) as unknown as IfcElementRecord;
const model = (id: string, visible: boolean, els: IfcElementRecord[]) =>
  ({ id, visible, elements: new Map(els.map((e) => [e.expressID, e])) }) as unknown as LoadedIfcModel;

const hall = model('m1', true, [
  el('m1', 1, 'IfcColumn', [0, 0, 0], [0.4, 8, 0.4]),
  el('m1', 2, 'IfcColumn', [12, 0, 0], [12.4, 8, 0.4]),
  el('m1', 3, 'IfcBeam', [0, 8, 0], [12.4, 8.6, 0.4]),
]);
const hidden = model('m2', false, [el('m2', 1, 'IfcColumn', [0, 0, 0], [1, 1, 1])]);

describe('listElements', () => {
  it('lists every element of the visible models with type and box', () => {
    const all = listElements([hall, hidden]);
    expect(all.map((e) => e.id)).toEqual(['m1:1', 'm1:2', 'm1:3']);
    expect(all[2]).toEqual({ id: 'm1:3', modelId: 'm1', type: 'IfcBeam', name: 'IfcBeam 3', path: 'L0/IfcBeam/IfcBeam 3', storey: 'L0', box: { min: [0, 8, 0], max: [12.4, 8.6, 0.4] } });
    expect(listElements([hall, hidden], { visibleOnly: false })).toHaveLength(4);
  });
  it('filters by type (any case), box overlap, model and limit', () => {
    expect(listElements([hall], { types: ['ifccolumn'] }).map((e) => e.id)).toEqual(['m1:1', 'm1:2']);
    expect(listElements([hall], { box: { min: [11, 0, 0], max: [13, 9, 1] } }).map((e) => e.id)).toEqual(['m1:2', 'm1:3']);
    expect(listElements([hall, hidden], { modelId: 'm2', visibleOnly: false }).map((e) => e.id)).toEqual(['m2:1']);
    expect(listElements([hall], { limit: 1 })).toHaveLength(1);
  });
  it('returns every element of a big model, whole or in parts', () => {
    const big = model('big', true, Array.from({ length: 45_000 }, (_, i) => el('big', i, i % 3 ? 'IfcPipeSegment' : 'IfcPipeFitting', [i, 0, 0], [i + 1, 1, 1])));
    const all = listElements([big, hall]).map((e) => e.id);
    expect(all).toHaveLength(45_003);
    for (const types of [undefined, ['ifcpipefitting']]) {
      const want = listElements([big, hall], { types }).map((e) => e.id);
      const got: string[] = [];
      for (;;) {
        const part = listElements([big, hall], { types, limit: 10_000, offset: got.length });
        got.push(...part.map((e) => e.id));
        if (part.length < 10_000) break;
      }
      expect(got).toEqual(want);
    }
    expect(listElements([hall], { offset: 3 })).toEqual([]);
  });
});

describe('the id of an element inside its file', () => {
  it('is given with the element and in the list, for any format that has one', () => {
    const wall = { ...el('m1', 7, 'IfcWall', [0, 0, 0], [1, 1, 1]), globalId: '2O2Fr$t4X7Zf8NOew3FLOH', propertySets: [] } as unknown as IfcElementRecord;
    const line = { ...el('m3', 9, 'WALLS', [0, 0, 0], [1, 0, 1]), globalId: 'cad_1F', propertySets: [] } as unknown as IfcElementRecord;
    expect(elementInfo(wall).guid).toBe('2O2Fr$t4X7Zf8NOew3FLOH');
    expect(listElements([model('m1', true, [wall]), model('m3', true, [line])]).map((e) => e.guid)).toEqual(['2O2Fr$t4X7Zf8NOew3FLOH', 'cad_1F']);
  });
  it('is left out when the element has none', () => {
    const bare = { ...el('m1', 8, 'IfcWall', [0, 0, 0], [1, 1, 1]), propertySets: [] } as unknown as IfcElementRecord;
    expect(elementInfo(bare)).not.toHaveProperty('guid');
    expect(listElements([model('m1', true, [bare])])[0]).not.toHaveProperty('guid');
  });
});

describe('modelInfo', () => {
  it("gives modules the viewer's origin offset (viewer = file + originOffset), so file coordinates can be placed", () => {
    const m = { id: 'm1', fileName: 'hall.ifc', visible: true, elementCount: 3, storeys: [{ name: 'L0', elevation: 0, id: 1 }], originOffset: [-120, -0.5, 48] } as unknown as LoadedIfcModel;
    expect(modelInfo(m)).toEqual({ id: 'm1', fileName: 'hall.ifc', visible: true, elementCount: 3, storeys: [{ name: 'L0', elevation: 0 }], originOffset: [-120, -0.5, 48], typeStatus: 'unsupported', materialStatus: 'unsupported', materialDetailStatus: 'unsupported', propertyDataStatus: 'unsupported', predefinedTypeStatus: 'unsupported', attributeStatus: 'unsupported', classificationStatus: 'unsupported', partOfStatus: 'unsupported' });
    const { originOffset: _o, ...plain } = m as LoadedIfcModel & { originOffset?: unknown };
    expect(modelInfo(plain as LoadedIfcModel)).not.toHaveProperty('originOffset');
  });
  it('gives the length unit of the file when it states one, and has no such key when it does not', () => {
    const base = { id: 'm1', fileName: 'hall.ifc', visible: true, elementCount: 3, storeys: [] } as unknown as LoadedIfcModel;
    expect(modelInfo({ ...base, lengthUnit: 0.001 })).toHaveProperty('lengthUnit', 0.001);
    expect(modelInfo(base)).not.toHaveProperty('lengthUnit');
  });
});
