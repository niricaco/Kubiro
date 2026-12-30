import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clashJob, runClashDetection } from '../../src/engine/clashDetection';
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
        "a:3__b:1 hard 849 @ 0.173 -0.204 0.034",
        "a:2__b:1 hard 778 @ -0.084 0.380 0.274",
        "a:3__b:2 hard 313 @ 0.120 0.506 0.837",
        "a:3__b:3 hard 148 @ 0.993 0.703 1.106",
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

  /** One geometry out of boxes [size, centre]. */
  const parts = (...boxes: [number[], number[]][]) =>
    mergeGeometries(boxes.map(([size, at]) => new THREE.BoxGeometry(size[0], size[1], size[2]).translate(at[0], at[1], at[2])));

  it('a thin plate that only touches another element along its edges is not a clash', () => {
    const beam = model('b', parts([[1, 0.01, 0.2], [0, 0.05, 0]], [[1, 0.01, 0.2], [0, -0.05, 0]], [[1, 0.09, 0.0075], [0, 0, 0.004]]), [moved(0, 0, 0)]);
    const stiffener = (z: number) => model('a', new THREE.BoxGeometry(0.003, 0.09, 0.08), [moved(0, 0, z)]);
    expect(run(stiffener(0.04775), beam)).toEqual([]);
    expect(run(stiffener(0.0475), beam)).toEqual([]); // sunk 0.25 mm into the web
    expect(run(stiffener(0.0375), beam).map((c) => c.severity)).toEqual(['hard']); // 10 mm through the web
  });

  it('a pane in a groove is a clash only where it goes into the material', () => {
    // a U channel along x: bottom and two cheeks 3 mm apart, 15 mm deep
    const channel = model('b', parts([[1, 0.043, 0.02], [0, 0, -0.01]], [[1, 0.02, 0.015], [0, 0.0115, 0.0075]], [[1, 0.02, 0.015], [0, -0.0115, 0.0075]]), [moved(0, 0, 0)]);
    const pane = (z: number) => model('a', new THREE.BoxGeometry(0.8, 0.003, 0.5), [moved(0, 0, 0.25 + z)]);
    expect(run(pane(0), channel)).toEqual([]);
    expect(run(pane(-0.01), channel).map((c) => c.severity)).toEqual(['hard']); // 10 mm into the bottom
  });

  it('a pipe through a hole in a thin plate is a clash only when it runs into the plate', () => {
    const shape = new THREE.Shape([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => new THREE.Vector2(x, y)));
    shape.holes.push(new THREE.Path().absarc(0, 0, 0.06, 0, Math.PI * 2, true));
    const plate = model('a', new THREE.ExtrudeGeometry(shape, { depth: 0.003, bevelEnabled: false, curveSegments: 24 }), [moved(0, 0, 0)]);
    const pipe = (x: number, y = 0) => model('b', new THREE.CylinderGeometry(0.05, 0.05, 1, 24).rotateX(Math.PI / 2), [moved(x, y, 0)]);
    expect(run(plate, pipe(0))).toEqual([]);
    expect(run(plate, pipe(0.012))).toEqual([]); // 2 mm into the rim of the hole
    expect(run(plate, pipe(0.05)).map((c) => c.severity)).toEqual(['hard']);
    expect(run(plate, pipe(0.5, 0.5)).map((c) => c.severity)).toEqual(['hard']);
  });

  it('a pipe through a surface without any thickness is a clash', () => {
    const sheet = model('a', new THREE.PlaneGeometry(4, 4), [moved(0, 0, 0)]);
    const pipe = model('b', new THREE.CylinderGeometry(0.05, 0.05, 1, 24).rotateX(Math.PI / 2), [moved(0.5, 0.5, 0), moved(1, 1, 0.5)]);
    expect(run(sheet, pipe).map((c) => c.elementBExpressID)).toEqual([1]); // the second one stands on it
  });

  it('parts of any thickness that only touch along their edges are not a clash', () => {
    const beam = () => model('b', parts([[1, 0.01, 0.2], [0, 0.05, 0]], [[1, 0.01, 0.2], [0, -0.05, 0]], [[1, 0.09, 0.0075], [0, 0, 0.004]]), [moved(0, 0, 0)]);
    for (const thick of [0.006, 0.01, 0.02]) {
      const stiffener = (z: number) => model('a', new THREE.BoxGeometry(thick, 0.09, 0.08), [moved(0, 0, z)]);
      expect(run(stiffener(0.04775), beam()), `touching, ${thick}`).toEqual([]);
      expect(run(stiffener(0.0475), beam()), `sunk 0.25 mm, ${thick}`).toEqual([]);
      expect(run(stiffener(0.0375), beam()).map((c) => c.severity), `through the web, ${thick}`).toEqual(['hard']);
    }
    // a wall in the corner of a slab with an upstand
    const slab = () => model('b', parts([[8, 0.2, 4], [0, -0.1, 0]], [[0.3, 3, 4], [-0.15, 1.5, 0]]), [moved(0, 0, 0)]);
    const wall = (x: number, y: number) => model('a', new THREE.BoxGeometry(3, 2.5, 0.2).translate(1.5, 1.25, 0), [moved(x, y, 0)]);
    expect(run(wall(0, 0), slab())).toEqual([]);
    expect(run(wall(-0.01, 0), slab()).map((c) => c.severity)).toEqual(['hard']);
    expect(run(wall(0, -0.01), slab()).map((c) => c.severity)).toEqual(['hard']);
  });

  it('never drops a real overlap while looking for contacts along edges', () => {
    // random boxes on a grid, some a few millimetres off; the true overlap of every pair is known
    let seed = 7;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const grid = () => Math.round(random() * 20) * 50;
    const off = () => (random() < 0.6 ? 0 : Math.round((random() - 0.5) * 6));
    const box = () => {
      const lo = [grid(), grid(), grid()];
      const hi = lo.map((v) => v + (random() < 0.35 ? [10, 50, 100, 200, 400][Math.floor(random() * 5)] : 200 + grid()));
      return { lo: lo.map((v) => v + off()), hi: hi.map((v) => v + off()) };
    };
    type Box = ReturnType<typeof box>;
    const overlap = (a: Box, b: Box) => Math.min(...[0, 1, 2].map((i) => Math.min(a.hi[i], b.hi[i]) - Math.max(a.lo[i], b.lo[i])));
    const inside = (a: Box, b: Box) => [0, 1, 2].every((i) => a.lo[i] >= b.lo[i] && a.hi[i] <= b.hi[i]);
    const solid = (boxes: Box[]) =>
      parts(...boxes.map(({ lo, hi }): [number[], number[]] => [lo.map((v, i) => (hi[i] - v) / 1000), lo.map((v, i) => (hi[i] + v) / 2000)]));
    let real = 0;
    for (let k = 0; k < 4000; k++) {
      const a = box();
      const others = Array.from({ length: 1 + Math.floor(random() * 3) }, box);
      if (Math.max(...others.map((b) => overlap(a, b))) <= 6) continue;
      // bodies wholly inside each other without crossing faces are the containment test's business
      if (others.some((b) => inside(a, b) || inside(b, a))) continue;
      real++;
      const found = run(model('a', solid([a]), [moved(0, 0, 0)]), model('b', solid(others), [moved(0, 0, 0)]));
      if (found.length !== 1) throw new Error(`missed: ${JSON.stringify({ a, others })}`);
    }
    expect(real).toBeGreaterThan(1000);
  });

  it('finds a piece of an element that lies wholly inside another one', () => {
    const slab = model('a', new THREE.BoxGeometry(4, 0.3, 4), [moved(0, 0, 0)]);
    const railing = model('b', new THREE.BoxGeometry(0.1, 0.02, 0.1), [moved(0, 0, 0)]);
    const post = new THREE.BoxGeometry(0.05, 1, 0.05);
    post.computeBoundingBox();
    railing.elements.get(1)!.meshes.push({ geometry: post, matrixWorld: moved(0, 0.7, 0) });
    expect(run(slab, railing).map((c) => [c.severity, c.penetrationMm])).toEqual([['hard', 20]]);
  });

  it('a pipe that ends a hair short of the far face of a wall is a clash', () => {
    const wall = model('a', new THREE.BoxGeometry(4, 3, 0.2), [moved(0, 0, 0)]);
    // 1 m long, from outside to 0.5 mm before the far face
    const pipe = model('b', new THREE.CylinderGeometry(0.05, 0.05, 1, 24).rotateX(Math.PI / 2), [moved(0, 0, 0.4005), moved(1, 0, 0.6)]);
    expect(run(wall, pipe).map((c) => [c.elementBExpressID, c.severity])).toEqual([[1, 'hard']]); // the second one only touches
  });

  it('turned parts that cut into each other stay a clash', () => {
    const solid = (id: string, half: number[], matrix: number[]) =>
      model(id, new THREE.BoxGeometry(half[0] * 2, half[1] * 2, half[2] * 2), [new THREE.Matrix4().fromArray(matrix)]);
    // a 20 mm plate 48 mm deep in the corner of a block
    const block = solid('a', [0.427868, 0.201076, 0.100209], [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const plate = solid('b', [0.743638, 0.01, 0.123266], [0.534447, -0.625247, 0.568711, 0, 0.632028, -0.151101, -0.760071, 0, 0.561165, 0.76566, 0.314418, 0, 0.255, 0.17, -0.23, 1]);
    expect(run(block, plate).map((c) => c.severity)).toEqual(['hard']);
    // a beam 32 mm deep in a mirrored block
    const beam = solid('a', [0.744562, 0.065185, 0.073584], [-0.622494, 0.634572, -0.458061, 0, -0.780185, -0.549334, 0.299237, 0, 0.061741, -0.543645, -0.837041, 0, 0, 0, 0, 1]);
    const mirrored = solid('b', [0.307536, 0.235107, 0.066475], [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.28, 0.225, 0.115, 1]);
    expect(run(beam, mirrored).map((c) => c.severity)).toEqual(['hard']);
  });
});

describe('detailed meshes', () => {
  /** The same places in every run (a small linear generator). */
  const places = (n: number, half: number) => {
    let seed = 12345;
    const next = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
    return Array.from({ length: n }, () => moved(next() * half, 0, next() * half));
  };
  const pipes = () => model('b', new THREE.CylinderGeometry(0.03, 0.03, 1, 16), places(30, 4.8));
  const triangles = (g: THREE.BufferGeometry) => g.getIndex()!.count / 3;

  it('finds every pipe that goes through a slab, however finely the slab is divided', () => {
    for (const n of [1, 6, 60, 120]) {
      const slab = new THREE.BoxGeometry(10, 0.2, 10, n, 1, n);
      const found = run(model('a', slab, [moved(0, 0, 0)]), pipes());
      expect([triangles(slab), found.length]).toEqual([triangles(slab), 30]);
      for (const c of found) expect(c.penetrationMm).toBeGreaterThanOrEqual(60); // the pipe is 60 mm thick
    }
  });

  it('finds every pipe that goes through an open surface, however finely it is divided', () => {
    for (const n of [10, 60, 120, 300]) {
      const plane = new THREE.PlaneGeometry(10, 10, n, n).rotateX(-Math.PI / 2);
      expect([n, run(model('a', plane, [moved(0, 0, 0)]), pipes()).length]).toEqual([n, 30]);
    }
  });
  // a slab of 10 x 0.2 x 10 m with its top at 0.1, so finely divided that it was thinned or not looked into before
  const slab = (n = 200) => model('a', new THREE.BoxGeometry(10, 0.2, 10, n, 1, n), [moved(0, 0, 0)]);

  it('tells what goes into a finely divided slab, what lies in it and what only touches it', () => {
    const boxes = model('b', new THREE.BoxGeometry(0.06, 0.06, 0.06), [
      moved(1.013, 0.13, 1.017), // stands on it
      moved(-1.013, 0.1, 1.017), // half in: 30 mm
      moved(1.013, 0, -1.017), // wholly inside
      moved(-3.013, 0.2, 2.017), // 70 mm above
    ]);
    expect(run(slab(), boxes).map((c) => [c.elementBExpressID, c.severity, c.penetrationMm]).sort()).toEqual([[2, 'hard', 30], [3, 'hard', 60]]);
    expect(run(slab(), boxes, 80).map((c) => [c.elementBExpressID, c.severity]).sort()).toEqual([[2, 'hard'], [3, 'hard'], [4, 'clearance']]);
    // the same slab in one piece
    expect(run(slab(1), boxes, 80).map((c) => [c.elementBExpressID, c.severity, c.penetrationMm]).sort()).toEqual([[2, 'hard', 30], [3, 'hard', 60], [4, 'clearance', -70]]);
  });

  it('finds the same clashes with a fine and a coarse division of the same shape', () => {
    const at = [turned(0.3, 0.1, 0.2), turned(-1.2, 0.05, 0.9), turned(2.1, 0.3, -1.4), turned(1.1, 0.75, 0.4), turned(-2, -0.4, 0.6)];
    const beams = () => model('b', new THREE.BoxGeometry(1, 0.1, 0.1), at);
    const ids = (n: number) => run(slab(n), beams()).map((c) => c.elementBExpressID).sort();
    expect(ids(150)).toEqual(ids(1));
    expect(ids(1).length).toBeGreaterThan(0);
  });

  it('is not held up by long slivers side by side', () => {
    /** n slivers along x (or y), side by side in the other direction, on the slope z = y / 2 + lift. */
    const slivers = (n: number, alongX: boolean, lift: number) => {
      const P = new Float32Array(n * 9);
      for (let i = 0; i < n; i++) {
        const s = i / n, e = (i + 0.9) / n;
        const corners = alongX ? [[0, s], [1, s], [1, e]] : [[s, 0], [s, 1], [e, 1]];
        corners.forEach(([x, y], c) => P.set([x, y, y / 2 + lift], i * 9 + c * 3));
      }
      return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(P, 3));
    };
    const check = (a: THREE.BufferGeometry, b: THREE.BufferGeometry) => {
      const job = clashJob({
        models: [model('a', a, [moved(0, 0, 0)]), model('b', b, [moved(0, 0, 0)])], targetA: { kind: 'model', modelId: 'a' }, targetB: { kind: 'model', modelId: 'b' },
        toleranceMm: 0, clearanceMm: 0, hiddenTypes: new Set(), hiddenStoreys: new Set(), visibleOnly: false,
      });
      const start = performance.now();
      for (;;) {
        const r = job.next();
        if (r.done) return { ...r.value, ms: performance.now() - start };
      }
    };
    // small triangles against slivers: everything is compared
    const fine = check(new THREE.PlaneGeometry(1, 1, 200, 200).applyMatrix4(new THREE.Matrix4().makeShear(0, 0, 0, 0.5, 0, 0)).translate(0.5, 0.5, 0.27), slivers(200_000, true, 0));
    expect([fine.clashes.length, fine.partialPairs]).toEqual([0, 0]);
    // slivers across slivers: every box meets every other one, 40,000 million pairs
    const crossed = check(slivers(200_000, false, 0.01), slivers(200_000, true, 0));
    expect([crossed.clashes.length, crossed.partialPairs]).toEqual([0, 1]);
    expect([fine.ms < 6000, crossed.ms < 6000]).toEqual([true, true]);
  }, 60_000);

  it('says so when a pair is too detailed to be compared fully', () => {
    const sheet = (y: number) => [new THREE.PlaneGeometry(1, 1, 400, 400).rotateX(-Math.PI / 2 + (y === 0 ? 0 : 0.02)), moved(0, y, 0)] as const;
    const job = (gap: number) => {
      const [g, m] = sheet(0), [h, k] = sheet(gap);
      const run = clashJob({
        models: [model('a', g, [m]), model('b', h, [k])], targetA: { kind: 'model', modelId: 'a' }, targetB: { kind: 'model', modelId: 'b' },
        toleranceMm: 0, clearanceMm: 0, hiddenTypes: new Set(), hiddenStoreys: new Set(), visibleOnly: false,
      });
      for (;;) {
        const r = run.next();
        if (r.done) return r.value;
      }
    };
    expect(job(0.001).partialPairs).toBe(1); // 320,000 triangles each, all in the contact region
    expect(job(1).partialPairs).toBe(0); // far apart: nothing to compare
  });
});
