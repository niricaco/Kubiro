import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { clashJob, runClashDetection, runClashDetectionAsync, type ClashRunOptions } from '../../src/engine/clashDetection';
import { groupsPerModel, type ClashGroupConfig } from '../../src/utils/clashGroups';
import type { IfcElementRecord, LoadedIfcModel } from '../../src/types/bim';

let uid = 0;
function makeModel(fileName: string, boxes: { pos: [number, number, number]; size?: number; type?: string }[]): LoadedIfcModel {
  const modelId = `m${uid++}`;
  const elements = new Map<number, IfcElementRecord>();
  boxes.forEach((b, i) => {
    const size = b.size ?? 1;
    const geom = new THREE.BoxGeometry(size, size, size);
    geom.computeBoundingBox();
    const mesh = new THREE.Mesh(geom);
    mesh.position.set(...b.pos);
    mesh.updateMatrixWorld(true);
    elements.set(i + 1, {
      id: `${modelId}:${i + 1}`, modelId, expressID: i + 1, ifcType: b.type ?? 'IFCWALL', name: `${fileName}#${i}`,
      globalId: '', storeyId: null, storeyName: 'L1', meshes: [mesh], renderInstances: [], worldBox: new THREE.Box3(), propertySets: [],
    } as unknown as IfcElementRecord);
  });
  return { id: modelId, fileName, visible: true, group: new THREE.Group(), elements } as unknown as LoadedIfcModel;
}

const base = (models: LoadedIfcModel[], extra: Partial<ClashRunOptions> = {}): ClashRunOptions => ({
  models, targetA: { kind: 'all' }, targetB: { kind: 'all' }, toleranceMm: 0,
  hiddenTypes: new Set(), hiddenStoreys: new Set(), visibleOnly: true, ...extra,
});

describe('clash engine', () => {
  it('finds overlapping elements and ignores separated ones (A/B mode)', () => {
    const m1 = makeModel('a.ifc', [{ pos: [0, 0, 0] }, { pos: [10, 0, 0] }]);
    const m2 = makeModel('b.ifc', [{ pos: [0.5, 0, 0] }, { pos: [30, 0, 0] }]);
    const res = runClashDetection(base([m1, m2]));
    expect(res).toHaveLength(1);
    expect(res[0].severity).toBe('hard');
  });
  it('group mode: nothing inside one group; models 1-to-1 finds the cross-model clash', () => {
    const m1 = makeModel('a.ifc', [{ pos: [0, 0, 0] }, { pos: [0.4, 0, 0] }]); // overlap inside model a
    const m2 = makeModel('b.ifc', [{ pos: [0.2, 0, 0] }]);
    const quick = groupsPerModel(['a.ifc', 'b.ifc']);
    const res = runClashDetection(base([m1, m2], { groups: quick }));
    expect(res.every((c) => c.modelAId !== c.modelBId)).toBe(true);
    expect(res.length).toBeGreaterThan(0);
    expect(res[0].groupAName).toBeDefined();
    const oneGroup: ClashGroupConfig = {
      groups: [{ id: 'g', name: 'All', members: [{ kind: 'model', fileName: 'a.ifc' }, { kind: 'model', fileName: 'b.ifc' }] }],
      disabledPairs: [],
    };
    expect(runClashDetection(base([m1, m2], { groups: oneGroup }))).toHaveLength(0);
  });
  it('an ungrouped model is a group of its own: no self-check unless asked for', () => {
    const a = makeModel('a.ifc', [{ pos: [0, 0, 0] }]);
    const sprinkler = makeModel('s.ifc', [{ pos: [20, 0, 0] }, { pos: [20.4, 0, 0] }]); // overlap inside the ungrouped model
    const cfg: ClashGroupConfig = { groups: [{ id: 'g', name: 'G', members: [{ kind: 'model', fileName: 'a.ifc' }] }], disabledPairs: [] };
    expect(runClashDetection(base([a, sprinkler], { groups: cfg }))).toHaveLength(0);
    const res = runClashDetection(base([a, sprinkler], { groups: { ...cfg, checkWithinModel: true } }));
    expect(res).toHaveLength(1);
    expect(res[0].modelAId).toBe(res[0].modelBId);
  });
  it('is fast on thousands of non-touching elements (broad phase)', () => {
    const boxes = Array.from({ length: 6000 }, (_, i) => ({ pos: [(i % 100) * 3, Math.floor(i / 100) * 3, 0] as [number, number, number] }));
    const m = makeModel('big.ifc', boxes);
    const t0 = performance.now();
    const res = runClashDetection(base([m], { groups: { groups: [], disabledPairs: [] } }));
    expect(res).toHaveLength(0);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
  it('the job yields progress and the async runner can be cancelled', async () => {
    const m = makeModel('a.ifc', Array.from({ length: 50 }, (_, i) => ({ pos: [i * 0.5, 0, 0] as [number, number, number] })));
    const job = clashJob(base([m]));
    const first = job.next();
    expect(first.done).toBe(false);
    const signal = { cancelled: true };
    expect(await runClashDetectionAsync(base([m]), { signal })).toBeNull();
    const done = await runClashDetectionAsync(base([m]));
    expect(done?.clashes.length).toBeGreaterThan(0);
  });
});
