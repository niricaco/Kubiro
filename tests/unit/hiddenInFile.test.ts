import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { runClashDetection } from '../../src/engine/clashDetection';
import { listElements } from '../../src/extensions/host';
import { searchElements } from '../../src/utils/elementSearch';
import { hiddenInViewpoint, hidesMoreThanFiles, idsHiddenInFile, withoutHiddenInFile } from '../../src/utils/hiddenInFile';
import { buildQuantityRows } from '../../src/utils/quantityExport';
import { countPerStorey, countPerType } from '../../src/utils/layerCounts';
import type { IfcElementRecord, LoadedIfcModel } from '../../src/types/bim';

/** Three cubes in a row, each 0.4 m into the next; the file hides those in `hidden`. */
function model(hidden: number[]): LoadedIfcModel {
  const elements = new Map<number, IfcElementRecord>();
  for (const n of [1, 2, 3]) {
    const matrixWorld = new THREE.Matrix4().makeTranslation(n * 0.6, 0, 0);
    elements.set(n, {
      id: `m:${n}`, modelId: 'm', expressID: n, ifcType: 'Feature', name: `Cube ${n}`, globalId: '', storeyId: null, storeyName: n === 3 ? 'B' : 'A',
      meshes: [{ geometry: new THREE.BoxGeometry(1, 1, 1), matrixWorld }], renderInstances: [], worldBox: new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(n * 0.6, 0, 0), new THREE.Vector3(1, 1, 1)),
      propertySets: [], ...(hidden.includes(n) ? { hiddenInFile: true as const } : {}),
    });
  }
  for (const el of elements.values()) (el.meshes[0].geometry as THREE.BufferGeometry).computeBoundingBox();
  return { id: 'm', fileName: 'm.FCStd', visible: true, schema: 'FCSTD', group: new THREE.Group(), elements, elementCount: 3, storeys: [{ name: 'A', elevation: 0, count: 2 }, { name: 'B', elevation: 0, count: 1 }] } as unknown as LoadedIfcModel;
}
const clashes = (models: LoadedIfcModel[]) =>
  runClashDetection({ models, targetA: { kind: 'all' }, targetB: { kind: 'all' }, toleranceMm: 0, hiddenTypes: new Set(), hiddenStoreys: new Set(), visibleOnly: false })
    .map((c) => [c.elementAExpressID, c.elementBExpressID].sort().join('-')).sort();
const seen = (models: LoadedIfcModel[]) => ({
  clashes: clashes(models),
  rows: buildQuantityRows(models).map((r) => r.name),
  found: searchElements(models, 'cube').total,
  listed: listElements(models).map((e) => e.id),
});

describe('elements that their file keeps hidden', () => {
  it('do not count until they are switched on', () => {
    const models = [model([2])];
    const hidden = idsHiddenInFile(models);
    expect([...hidden]).toEqual(['m:2']);
    expect(seen(withoutHiddenInFile(models, hidden))).toEqual({ clashes: [], rows: ['Cube 1', 'Cube 3'], found: 2, listed: ['m:1', 'm:3'] });
    expect(seen(withoutHiddenInFile(models, new Set()))).toEqual({ clashes: ['1-2', '2-3'], rows: ['Cube 1', 'Cube 2', 'Cube 3'], found: 3, listed: ['m:1', 'm:2', 'm:3'] });
  });

  it('the numbers of the model and of its levels follow; the model itself stays whole', () => {
    const models = [model([2, 3])];
    const [m] = withoutHiddenInFile(models);
    expect([m.elementCount, m.elements.size, m.storeys.map((s) => s.count)]).toEqual([1, 1, [1, 0]]);
    expect([models[0].elementCount, models[0].elements.size, models[0].storeys.map((s) => s.count)]).toEqual([3, 3, [2, 1]]);
  });

  it('an element that the user hides still counts, as before', () => {
    const models = [model([2])];
    const ids = new Set(['m:1', 'm:2']);
    expect(listElements(withoutHiddenInFile(models, ids)).map((e) => e.id)).toEqual(['m:1', 'm:3']);
    expect([hidesMoreThanFiles(models, ids), hidesMoreThanFiles(models, new Set(['m:2'])), hidesMoreThanFiles(models, new Set())]).toEqual([true, false, false]);
  });

  it('an issue brings back what was switched on, as far as its file can say', () => {
    const models = [model([2, 3])];
    const about = (n: number) => ({ authoringToolId: `m.FCStd|${n}` });
    const hides = (vp: Parameters<typeof hiddenInViewpoint>[1]) => [...hiddenInViewpoint(models, vp)];
    expect(hides({ components: [], hidden: [about(1), about(3)] })).toEqual(['m:1', 'm:3']);
    expect(hides({ components: [], hidden: [] })).toEqual([]); // made in this window with everything on
    expect(hides({ components: [about(1)] })).toEqual(['m:2', 'm:3']); // a BCF file that names nothing hidden
    expect(hides({ components: [about(2)] })).toEqual(['m:3']); // what the issue is about is shown
  });

  it('the layer and level lists of the panel leave them out, too', () => {
    const models = [model([3])];
    models[0].elements.get(1)!.ifcType = 'Wall';
    models[0].elements.get(3)!.ifcType = 'Origin';
    const lists = (ids: Set<string>) => {
      const m = withoutHiddenInFile(models, ids);
      return [countPerType(m).map((c) => `${c.ifcType} ${c.count}`), countPerStorey(m).map((c) => `${c.name} ${c.count}`)];
    };
    expect(lists(idsHiddenInFile(models))).toEqual([['Wall 1', 'Feature 1'], ['A 2']]);
    expect(lists(new Set())).toEqual([['Wall 1', 'Feature 1', 'Origin 1'], ['A 2', 'B 1']]);
  });

  it('models without such elements are passed on as they are', () => {
    const models = [model([])];
    expect(withoutHiddenInFile(models, new Set(['m:1']))).toBe(models);
  });
});
