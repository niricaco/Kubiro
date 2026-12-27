import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { clashJob, makePairTester, runClashDetection, runClashDetectionAsync, type ClashRunOptions } from '../../src/engine/clashDetection';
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

function meshModel(fileName: string, defs: { geom: THREE.BufferGeometry; pos: [number, number, number]; rotZ?: number }[]): LoadedIfcModel {
  const modelId = `m${uid++}`;
  const elements = new Map<number, IfcElementRecord>();
  defs.forEach((d, i) => {
    d.geom.computeBoundingBox();
    const mesh = new THREE.Mesh(d.geom);
    mesh.position.set(...d.pos);
    mesh.rotation.z = d.rotZ ?? 0;
    mesh.updateMatrixWorld(true);
    elements.set(i + 1, {
      id: `${modelId}:${i + 1}`, modelId, expressID: i + 1, ifcType: 'IFCFLOWSEGMENT', name: `${fileName}#${i}`,
      globalId: '', storeyId: null, storeyName: 'L1', meshes: [mesh], renderInstances: [], worldBox: new THREE.Box3(), propertySets: [],
    } as unknown as IfcElementRecord);
  });
  return { id: modelId, fileName, visible: true, group: new THREE.Group(), elements } as unknown as LoadedIfcModel;
}
const pipe = (len: number, r = 0.03) => new THREE.CylinderGeometry(r, r, len, 16, 1);
const beam = (len: number) => new THREE.BoxGeometry(0.1, 0.1, len);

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
  it('a diagonal pipe beside a beam is not a clash although their boxes overlap', () => {
    // pipe along the diagonal (1,1,0): its box is a big square; the beam lies in that box but far from the pipe axis
    const pipes = meshModel('spr.ifc', [{ geom: pipe(6), pos: [0, 0, 0], rotZ: -Math.PI / 4 }]);
    const beams = meshModel('st.ifc', [{ geom: beam(1), pos: [1.5, -1.5, 0] }]);
    const res = runClashDetection(base([pipes, beams]));
    expect(res).toHaveLength(0);
  });
  it('a pipe through a beam is a hard clash with a real penetration depth, and the tolerance ignores shallow ones', () => {
    const pipes = meshModel('spr.ifc', [{ geom: pipe(1.2), pos: [0, 0, 0], rotZ: Math.PI / 2 }]);
    const beams = meshModel('st.ifc', [{ geom: beam(2), pos: [0, 0, 0] }]);
    const res = runClashDetection(base([pipes, beams]));
    expect(res).toHaveLength(1);
    expect(res[0].severity).toBe('hard');
    // the depth is the real overlap (a 60 mm pipe in a 100 mm beam), not the size of a box
    expect(res[0].penetrationMm).toBeGreaterThan(50);
    expect(res[0].penetrationMm).toBeLessThan(150);
    // a tolerance deeper than the penetration makes the clash disappear
    expect(runClashDetection(base([pipes, beams], { toleranceMm: 200 }))).toHaveLength(0);
  });
  it('a shallow touch is ignored once the tolerance exceeds its depth', () => {
    const a = meshModel('a.ifc', [{ geom: new THREE.BoxGeometry(1, 1, 1), pos: [0, 0, 0] }]);
    const b = meshModel('b.ifc', [{ geom: new THREE.BoxGeometry(1, 1, 1), pos: [0.98, 0, 0] }]); // 20 mm overlap in x
    expect(runClashDetection(base([a, b], { toleranceMm: 0 }))).toHaveLength(1);
    expect(runClashDetection(base([a, b], { toleranceMm: 15 }))).toHaveLength(1);
    expect(runClashDetection(base([a, b], { toleranceMm: 30 }))).toHaveLength(0);
  });
  it('containment is a real inside test: an element inside the other is a clash, one in its empty box is not', () => {
    const big = meshModel('big.ifc', [{ geom: new THREE.BoxGeometry(2, 2, 2), pos: [0, 0, 0] }]);
    const small = meshModel('small.ifc', [{ geom: new THREE.BoxGeometry(0.2, 0.2, 0.2), pos: [0, 0, 0] }]);
    expect(runClashDetection(base([big, small]))).toHaveLength(1);
    const diag = meshModel('diag.ifc', [{ geom: pipe(6), pos: [0, 0, 0], rotZ: -Math.PI / 4 }]);
    const inBox = meshModel('box.ifc', [{ geom: new THREE.BoxGeometry(0.2, 0.2, 0.2), pos: [1.5, -1.5, 0] }]);
    expect(runClashDetection(base([diag, inBox]))).toHaveLength(0);
  });
  it('clearance is a separate option: near pairs are reported only when asked for', () => {
    const a = meshModel('a.ifc', [{ geom: new THREE.BoxGeometry(1, 1, 1), pos: [0, 0, 0] }]);
    const b = meshModel('b.ifc', [{ geom: new THREE.BoxGeometry(1, 1, 1), pos: [1.03, 0, 0] }]); // 30 mm gap
    expect(runClashDetection(base([a, b], { toleranceMm: 50 }))).toHaveLength(0);
    const res = runClashDetection(base([a, b], { clearanceMm: 50 }));
    expect(res).toHaveLength(1);
    expect(res[0].severity).toBe('clearance');
  });
  it('same model, self-check off, ungrouped: zero pairs; with the option on they appear', () => {
    const spr = meshModel('spr.ifc', [
      { geom: pipe(2), pos: [0, 0, 0], rotZ: Math.PI / 2 },
      { geom: pipe(1), pos: [0.5, 0, 0], rotZ: Math.PI / 2 },
    ]);
    const other = makeModel('st.ifc', [{ pos: [50, 50, 50] }]);
    const cfg: ClashGroupConfig = { groups: [{ id: 'g', name: 'G', members: [{ kind: 'model', fileName: 'st.ifc' }] }], disabledPairs: [] };
    expect(runClashDetection(base([spr, other], { groups: cfg }))).toHaveLength(0);
    expect(runClashDetection(base([spr, other], { groups: { ...cfg, checkWithinModel: true } })).length).toBeGreaterThan(0);
  });
  it('a pipe or beam that ends inside a wall is a hard clash with the depth it reaches into the wall', () => {
    const wall = () => meshModel('w.ifc', [{ geom: new THREE.BoxGeometry(0.3, 4, 3), pos: [0, 0, 0] }]);
    // a 200 mm pipe ending 200 mm inside a 300 mm wall: only the front face is crossed, the end cap is inside
    const stub = meshModel('p.ifc', [{ geom: new THREE.CylinderGeometry(0.1, 0.1, 1.05, 16), pos: [-0.475, 0, 0], rotZ: Math.PI / 2 }]);
    const r1 = runClashDetection(base([wall(), stub]));
    expect(r1).toHaveLength(1);
    expect(r1[0].penetrationMm).toBeGreaterThan(150);
    // a beam end 50 mm into the wall
    const beamEnd = meshModel('b.ifc', [{ geom: new THREE.BoxGeometry(1.0, 0.2, 0.4), pos: [-0.6, 0, 0] }]);
    const r2 = runClashDetection(base([wall(), beamEnd]));
    expect(r2).toHaveLength(1);
    expect(r2[0].penetrationMm).toBeGreaterThan(40);
    expect(r2[0].penetrationMm).toBeLessThan(60);
    expect(runClashDetection(base([wall(), beamEnd], { toleranceMm: 60 }))).toHaveLength(0);
  });
  it('flush contacts stay ignored: a wall end butting against another wall, a slab resting on a wall', () => {
    const wallA = meshModel('a.ifc', [{ geom: new THREE.BoxGeometry(0.3, 4, 3), pos: [0, 0, 0] }]);
    const butt = meshModel('b.ifc', [{ geom: new THREE.BoxGeometry(2, 0.25, 3), pos: [-1.15, 0, 0] }]); // ends on the face x = -0.15
    expect(runClashDetection(base([wallA, butt]))).toHaveLength(0);
    const slab = meshModel('s.ifc', [{ geom: new THREE.BoxGeometry(3, 5, 0.2), pos: [0, 0, 1.6] }]); // bottom on the wall top z = 1.5
    expect(runClashDetection(base([wallA, slab]))).toHaveLength(0);
  });
});

describe('which pairs a run checked (host.clash.tested)', () => {
  const pair = (m1: LoadedIfcModel, m2: LoadedIfcModel, i = 1, j = 1) => [
    { model: m1, el: m1.elements.get(i)! },
    { model: m2, el: m2.elements.get(j)! },
  ] as const;

  it('counts pairs the run could test, near or far, and not the ones its filters left out', () => {
    const m1 = makeModel('a.ifc', [{ pos: [0, 0, 0], type: 'IFCWALL' }, { pos: [50, 0, 0], type: 'IFCSLAB' }]);
    const m2 = makeModel('b.ifc', [{ pos: [0.5, 0, 0], type: 'IFCWALL' }]);
    const options = base([m1, m2], { hiddenTypes: new Set(['IFCSLAB']) });
    runClashDetection(options); // fills the element boxes
    const tested = makePairTester(options);
    expect(tested(...pair(m1, m2, 1, 1))).toBe(true);
    expect(tested(pair(m1, m2, 1, 1)[1], pair(m1, m2, 1, 1)[0])).toBe(true);
    // a type hidden at the start is not tested, however the view changes later
    expect(tested(...pair(m1, m2, 2, 1))).toBe(false);
    const later = makePairTester(base([m1, m2]));
    expect(later(...pair(m1, m2, 2, 1))).toBe(true);
  });

  it('follows the targets, the groups and visibility as they were at the start, and never pairs an element with itself', () => {
    const m1 = makeModel('a.ifc', [{ pos: [0, 0, 0], type: 'IFCWALL' }, { pos: [2, 0, 0], type: 'IFCBEAM' }]);
    const m2 = makeModel('b.ifc', [{ pos: [0.5, 0, 0], type: 'IFCWALL' }]);
    const options = base([m1, m2], { targetA: { kind: 'layer', ifcType: 'IFCWALL' }, targetB: { kind: 'model', modelId: m2.id } });
    runClashDetection(options);
    const tested = makePairTester(options);
    expect(tested(...pair(m1, m2, 1, 1))).toBe(true);
    expect(tested(...pair(m1, m2, 2, 1))).toBe(false); // a beam is not in target A
    expect(tested({ model: m1, el: m1.elements.get(1)! }, { model: m1, el: m1.elements.get(1)! })).toBe(false);
    // a model hidden at the start, shown later, is still left out; a model opened after the run is unknown
    m2.visible = false;
    const hidden = makePairTester(options);
    m2.visible = true;
    expect(hidden(...pair(m1, m2, 1, 1))).toBe(false);
    const m3 = makeModel('c.ifc', [{ pos: [0.5, 0, 0], type: 'IFCWALL' }]);
    expect(tested(...pair(m1, m3, 1, 1))).toBe(false);
  });
});
