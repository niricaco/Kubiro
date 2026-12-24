import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { runClashDetection } from '../../src/engine/clashDetection';
import type { IfcElementRecord, LoadedIfcModel } from '../../src/types/bim';

/** One element per matrix, all with the same shape. */
function model(id: string, geometry: THREE.BufferGeometry, places: THREE.Matrix4[]): LoadedIfcModel {
  geometry.computeBoundingBox();
  const elements = new Map<number, IfcElementRecord>();
  places.forEach((matrixWorld, i) => {
    elements.set(i + 1, {
      id: `${id}:${i + 1}`, modelId: id, expressID: i + 1, ifcType: 'IFCFLOWFITTING', name: `${id}${i + 1}`, storeyName: 'L1',
      meshes: [{ geometry, matrixWorld }], worldBox: new THREE.Box3(), propertySets: [],
    } as unknown as IfcElementRecord);
  });
  return { id, fileName: id, visible: true, group: new THREE.Group(), elements } as unknown as LoadedIfcModel;
}
const turned = (x: number, y: number, z: number) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, y, z)).setPosition(x, y, z);
const moved = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
const run = (a: LoadedIfcModel, b: LoadedIfcModel, clearanceMm = 0) =>
  runClashDetection({
    models: [a, b], targetA: { kind: 'model', modelId: a.id }, targetB: { kind: 'model', modelId: b.id },
    toleranceMm: 0, clearanceMm, hiddenTypes: new Set(), hiddenStoreys: new Set(), visibleOnly: false,
  });
const summary = (a: LoadedIfcModel, b: LoadedIfcModel, clearanceMm = 0) =>
  run(a, b, clearanceMm).map((c) => `${c.id} ${c.severity} ${c.penetrationMm} @ ${c.intersectionCenter.map((v) => v.toFixed(3)).join(' ')}`);

afterEach(() => vi.restoreAllMocks());

describe('clash narrow phase', () => {
  // The expected lists were written by the engine of 1.93.0, which kept an object per corner and box.
  it('reports the same clashes, depths and places for detailed, turned shapes as before the flat triangle arrays', () => {
    const tori = (id: string, off: number) =>
      model(id, new THREE.TorusGeometry(1, 0.2, 16, 24), [0, 1, 2].map((i) => turned(off + i * 0.35, off * 0.7, i * 0.2)));
    expect(summary(tori('a', 0), tori('b', 0.45))).toMatchInlineSnapshot(`
      [
        "a:3__b:1 hard 849 @ 0.173 -0.204 0.034",
        "a:2__b:1 hard 778 @ -0.084 0.380 0.274",
        "a:3__b:2 hard 313 @ 0.120 0.506 0.837",
        "a:3__b:3 hard 148 @ 0.993 0.703 1.106",
      ]
    `);
    expect(summary(tori('a', 0), tori('b', 0.45), 50)).toMatchInlineSnapshot(`
      [
        "a:3__b:1 hard 994 @ 0.163 -0.132 0.160",
        "a:2__b:1 hard 812 @ 0.036 0.390 0.291",
        "a:3__b:2 hard 795 @ 0.278 0.347 0.837",
        "a:3__b:3 hard 323 @ 1.114 0.649 1.023",
        "a:2__b:2 clearance -11 @ 0.372 0.788 0.612",
        "a:1__b:3 clearance -41 @ 0.853 -0.231 -0.138",
      ]
    `);
  });

  it('gives the distance of detailed shapes that do not touch, and only within the clearance', () => {
    const torus = () => new THREE.TorusGeometry(1, 0.2, 48, 60);
    const a = model('a', torus(), [moved(0, 0, 0)]);
    const b = model('b', torus(), [moved(0, 0, 0.43)]);
    expect(run(a, b, 50).map((c) => [c.severity, c.penetrationMm])).toEqual([['clearance', -30]]);
    expect(run(a, b, 29)).toEqual([]);
  });

  it('does not measure triangles whose boxes are further apart than the clearance', () => {
    const torus = () => new THREE.TorusGeometry(1, 0.2, 48, 60); // 5760 triangles
    const measured = vi.spyOn(THREE.Triangle.prototype, 'closestPointToPoint');
    run(model('a', torus(), [moved(0, 0, 0)]), model('b', torus(), [moved(0, 0, 0.43)]), 50);
    expect(measured.mock.calls.length).toBeGreaterThan(0);
    // 6 measurements per triangle pair: one element holds 480 triangles of the 50 mm zone, 230,000 pairs
    expect(measured.mock.calls.length).toBeLessThan(200_000);
  });

  it('reports a beam through a plate thinner than the flush limit, and not one that lies against it', () => {
    const plate = model('a', new THREE.BoxGeometry(4, 0.002, 4), [moved(0, 0, 0)]);
    const beams = model('b', new THREE.BoxGeometry(0.1, 1, 0.1), [
      moved(0.3, 0.501, 0.2), // stands on the plate
      moved(1, 0, 1), // goes through
      moved(-1, 0.4995, 0), // sunk 1.5 mm into it
      moved(0, 0.4, 1), // goes through by 100 mm
      moved(2.048, 0, 0), // through, but only 2 mm in from the edge of the plate
    ]);
    expect(run(plate, beams).map((c) => [c.elementBExpressID, c.severity, c.penetrationMm]).sort()).toEqual([[2, 'hard', 100], [4, 'hard', 100]]);
  });
});
