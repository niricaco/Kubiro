import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bodySize } from '../../src/utils/bodySize';
import { loadModels } from '../../src/cli/loadModel';
import { buildQuantityRows, elementQuantities, solidVolume } from '../../src/utils/quantityExport';
import { worldTriangles } from '../../src/utils/solidCheck';
import type { ElementMesh } from '../../src/types/bim';

const rad = Math.PI / 180;
/** Turned in plan, then tipped up along its own length. */
const placed = (plan: number, slope: number, at: [number, number, number] = [12.3, 4.5, -67.8]) =>
  new THREE.Matrix4().makeRotationY(plan * rad).multiply(new THREE.Matrix4().makeRotationZ(slope * rad)).setPosition(...at);
const mesh = (geometry: THREE.BufferGeometry, matrixWorld = new THREE.Matrix4()): ElementMesh => ({ geometry, matrixWorld }) as ElementMesh;
const size = (g: THREE.BufferGeometry, m: THREE.Matrix4, kind: string) => {
  const T = worldTriangles([mesh(g, m)]);
  const volume = solidVolume(T);
  const s = bodySize(T, kind, typeof volume === 'number' ? volume : null)!;
  return [s.length, s.width, s.height].map((v) => Math.round(v * 1000) / 1000);
};
const quantities = (...meshes: ElementMesh[]) => {
  const q = elementQuantities({ meshes })!;
  return [q.volume === null ? null : Math.round(q.volume * 1e5) / 1e5, q.note];
};
/** A box without the face on one side (0..5: +x -x +y -y +z -z). */
const without = (g: THREE.BoxGeometry, face: number) => {
  const open = g.clone();
  const index = [...g.getIndex()!.array];
  index.splice(face * 6, 6);
  open.setIndex(index);
  return open;
};
const box = (x: number, y: number, z: number, at: [number, number, number] = [0, 0, 0]) => new THREE.BoxGeometry(x, y, z).translate(...at);
const PLACES: [number, number][] = [[0, 0], [45, 0], [30, 35]];

describe('sizes along the own directions of an element', () => {
  const beam = new THREE.BoxGeometry(6, 0.3, 0.2);
  const wall = new THREE.BoxGeometry(6, 3, 0.2);

  it('a beam has the same length, width and height however it lies', () => {
    for (const [plan, slope] of [...PLACES, [0, 30], [73, -12]]) {
      for (const kind of ['IFCBEAM', 'IFCMEMBER', 'mesh']) expect(size(beam, placed(plan, slope), kind), `${kind} ${plan} ${slope}`).toEqual([6, 0.2, 0.3]);
    }
  });

  it('a wall is measured in plan along its own direction, its height is vertical', () => {
    expect(size(wall, placed(45, 0), 'IFCWALLSTANDARDCASE')).toEqual([6, 0.2, 3]);
    expect(size(new THREE.BoxGeometry(8, 0.2, 5), placed(20, 0), 'IFCSLAB')).toEqual([8, 5, 0.2]);
  });

  const tipped = (x: number, y: number, z: number) => {
    const c = Math.cos(35 * rad), s = Math.sin(35 * rad);
    return [x * c + y * s, z, x * s + y * c].map((v) => Math.round(v * 1000) / 1000);
  };
  /** Turned in plan, leaned over sideways, and turned in its own plane. */
  const leaned = (plan: number, lean: number, turn = 0) =>
    placed(plan, 0).multiply(new THREE.Matrix4().makeRotationX(lean * rad)).multiply(new THREE.Matrix4().makeRotationZ(turn * rad));

  it('a tilted plate has its own sizes', () => {
    for (const m of [placed(0, 0), leaned(0, 35), leaned(45, 35), leaned(20, 40, 15), leaned(0, 1.5)]) expect(size(wall, m, 'IFCWALL')).toEqual([6, 0.2, 3]);
    // leaned over by more than 45 degrees it lies rather than stands
    expect(size(wall, leaned(30, 60), 'IFCWALL')).toEqual([6, 3, 0.2]);
    const slab = new THREE.BoxGeometry(6, 0.2, 3);
    for (const m of [placed(0, 0), placed(0, 35), placed(45, 35), leaned(0, 35), leaned(20, 30, 10)]) expect(size(slab, m, 'IFCSLAB')).toEqual([6, 3, 0.2]);
    expect(size(slab, leaned(30, 60), 'IFCSLAB')).toEqual([6, 0.2, 3]);
  });

  it('upright walls, also with a sloping top or tipped up in their own plane, stay measured in plan and vertically', () => {
    const shape = new THREE.Shape([[0, 0], [6, 0], [6, 5], [0, 2]].map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false });
    expect(size(g, placed(30, 0), 'IFCWALL')).toEqual([6, 0.2, 5]);
    expect(size(wall, placed(30, 35), 'IFCWALL')).toEqual(tipped(6, 3, 0.2));
  });

  it('what is not surely a plate keeps the sizes in plan', () => {
    /** The plan sizes of a slab x long, y thick, z wide, tipped up by 35 degrees along its length. */
    const lying = (x: number, y: number, z: number) => tipped(x, y, z).sort((a, b) => b - a);
    const sorted = (g: THREE.BufferGeometry) => size(g, placed(0, 35), 'IFCSLAB').sort((a, b) => b - a);
    expect(sorted(new THREE.BoxGeometry(6, 2, 3))).toEqual(lying(6, 2, 3)); // a block
    // thinner in the middle: two thicknesses
    const at = (y: number) => [[0, 0], [6, 0], [6, y], [4, y], [4, 0.2], [2, 0.2], [2, y], [0, y]].map(([u, v]) => new THREE.Vector2(u - 3, v - 0.2));
    const stepped = new THREE.ExtrudeGeometry(new THREE.Shape(at(0.4)), { depth: 3, bevelEnabled: false });
    expect(sorted(stepped)).toEqual(lying(6, 0.4, 3));
    // an open one has no volume to tell by
    expect(sorted(without(new THREE.BoxGeometry(6, 0.2, 3), 0))).toEqual(lying(6, 0.2, 3));
  });

  it('pipes have their length whatever their direction, columns their height', () => {
    const pipe = new THREE.CylinderGeometry(0.05, 0.05, 4, 32); // stands
    for (const m of [placed(0, 0), placed(0, 90), placed(25, 60)]) {
      const [l, w, h] = size(pipe, m, 'IFCPIPESEGMENT');
      expect(l).toBe(4);
      expect(w).toBeCloseTo(0.1, 2);
      expect(h).toBeCloseTo(0.1, 2);
    }
    expect(size(new THREE.BoxGeometry(0.4, 3, 0.3), placed(33, 0), 'IFCCOLUMN')).toEqual([0.4, 0.3, 3]);
    expect(size(new THREE.BoxGeometry(0.4, 3, 0.3), placed(33, 10), 'IFCCOLUMN')).toEqual([0.4, 0.3, 3]);
  });

  it('mitred ends and unequal sections do not turn the axis of a beam', () => {
    // an angle section with one end cut at 45 degrees
    const shape = new THREE.Shape([[0, 0], [0.2, 0], [0.2, 0.02], [0.02, 0.02], [0.02, 0.3], [0, 0.3]].map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: 2, bevelEnabled: false });
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) if (pos.getZ(i) > 1) pos.setZ(i, 2 + pos.getX(i));
    for (const [plan, slope] of PLACES) expect(size(g, placed(plan, slope).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)), 'IFCBEAM')).toEqual([2.2, 0.2, 0.3]);
  });

  it('a slab with a very finely divided round edge is measured at once', () => {
    const disc = (n: number, rx: number, rz: number, turn = 0) => {
      const T = new Float64Array(n * 9);
      const at = (i: number) => {
        const t = (2 * Math.PI * i) / n;
        const x = rx * Math.cos(t), z = rz * Math.sin(t);
        return [x * Math.cos(turn) - z * Math.sin(turn), 0, x * Math.sin(turn) + z * Math.cos(turn)];
      };
      for (let i = 0; i < n; i++) T.set([0, 0, 0, ...at(i), ...at(i + 1)], i * 9);
      return T;
    };
    bodySize(disc(1000, 5, 5), 'IFCSLAB', null);
    const round = disc(40_000, 5, 5), oval = disc(40_000, 5, 3, 0.4);
    const start = performance.now();
    const sizes = [bodySize(round, 'IFCSLAB', null)!, bodySize(oval, 'IFCSLAB', null)!];
    const ms = performance.now() - start;
    expect([sizes[0].length, sizes[0].width]).toEqual([10, 10]);
    expect(sizes[1].length).toBeCloseTo(10, 3);
    expect(sizes[1].width).toBeCloseTo(6, 3);
    expect(ms).toBeLessThan(1000); // about 50 ms; going through the whole edge for every piece of it took 14 s
  });

  it('the smallest rectangle is the same as when every direction is tried', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let round = 0; round < 60; round++) {
      const n = 3 + Math.floor(random() * 30);
      const T = new Float64Array(n * 3);
      for (let i = 0; i < n; i++) T.set([random() * 9, 0, random() * 4], i * 3);
      const area = (u: number, v: number) => {
        let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
        for (let i = 0; i < T.length; i += 3) {
          const a = T[i] * u + T[i + 2] * v, b = T[i + 2] * u - T[i] * v;
          a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
        }
        return (a1 - a0) * (b1 - b0);
      };
      let least = area(1, 0) * 0.99;
      for (let i = 0; i < T.length; i += 3) for (let j = 0; j < i; j += 3) {
        const len = Math.hypot(T[i] - T[j], T[i + 2] - T[j + 2]);
        least = Math.min(least, area((T[i] - T[j]) / len, (T[i + 2] - T[j + 2]) / len));
      }
      const s = bodySize(T, 'IFCSLAB', null)!;
      const got = s.length * s.width;
      expect(Math.abs(got / least - 1) < 1e-9 || Math.abs(got / area(1, 0) - 1) < 1e-9, `${got} ${least}`).toBe(true);
      expect(got).toBeLessThanOrEqual(area(1, 0) + 1e-9);
      if (least < area(1, 0) * 0.98) expect(got).toBeCloseTo(least, 9);
    }
  });

  it('a round slab and a shape without a direction of their own keep the sizes along the axes', () => {
    const [l, w, h] = size(new THREE.CylinderGeometry(2, 2, 0.2, 64), placed(0, 0), 'IFCSLAB');
    expect([l, w, h]).toEqual([4, 4, 0.2]);
  });
});

describe('volume only of closed bodies', () => {
  it('a beam and a wall have their volume in any position, with one face missing none', () => {
    for (const g of [new THREE.BoxGeometry(6, 0.3, 0.2), new THREE.BoxGeometry(6, 3, 0.2)]) {
      const { width, height, depth } = g.parameters;
      for (const [plan, slope] of PLACES) {
        expect(quantities(mesh(g, placed(plan, slope)))).toEqual([Math.round(width * height * depth * 1e5) / 1e5, '']);
        for (const face of [0, 2, 5]) expect(quantities(mesh(without(g, face), placed(plan, slope)))).toEqual([null, 'open']);
      }
    }
  });

  it('an open cube has no volume wherever it stands', () => {
    for (const x of [0, 1, 10, 1000]) expect(quantities(mesh(without(new THREE.BoxGeometry(1, 1, 1), 2), placed(0, 0, [x, x, x])))).toEqual([null, 'open']);
    expect(quantities(mesh(new THREE.BoxGeometry(1, 1, 1), placed(0, 0, [1e5, 0, 1e5])))).toEqual([1, '']);
  });

  it('bodies that lie in each other are marked, bodies side by side are added up', () => {
    const cube = new THREE.BoxGeometry(1, 1, 1);
    const at = (x: number, y = 0) => new THREE.Matrix4().makeTranslation(x, y, 0);
    expect(quantities(mesh(cube), mesh(cube, at(0.5)))).toEqual([null, 'overlap']);
    expect(quantities(mesh(mergeGeometries([box(1, 1, 1), box(1, 1, 1, [0.5, 0.2, 0.1])])))).toEqual([null, 'overlap']);
    expect(quantities(mesh(cube), mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2)))).toEqual([null, 'overlap']); // one wholly in the other
    expect(quantities(mesh(cube), mesh(cube, at(3)))).toEqual([2, '']);
    expect(quantities(mesh(cube), mesh(cube, at(1)))).toEqual([2, '']); // the layers of a wall
    expect(quantities(mesh(cube), mesh(cube, at(1, 0.3)))).toEqual([2, '']);
    expect(quantities(mesh(cube), mesh(cube))).toEqual([null, 'open']); // the same one twice
  });

  it('a hollow is taken off, turned faces and mirrored parts are not', () => {
    const inwards = (g: THREE.BufferGeometry) => {
      const index = g.getIndex()!;
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i);
        index.setX(i, index.getX(i + 1));
        index.setX(i + 1, a);
      }
      return g;
    };
    expect(quantities(mesh(mergeGeometries([box(1, 1, 1), inwards(box(0.5, 0.5, 0.5))])))).toEqual([0.875, '']);
    expect(quantities(mesh(inwards(box(1, 1, 1))))).toEqual([1, '']);
    expect(quantities(mesh(box(1, 1, 1)), mesh(inwards(box(1, 1, 1, [3, 0, 0]))))).toEqual([2, '']);
    expect(quantities(mesh(box(1, 1, 1), new THREE.Matrix4().makeScale(-1, 1, 1)), mesh(box(1, 1, 1, [3, 0, 0])))).toEqual([2, '']);
  });

  it('a body whose faces are spread over several meshes, or divided differently along an edge, is closed', () => {
    const cube = new THREE.BoxGeometry(1, 1, 1);
    const only = (faces: number[]) => {
      const g = cube.clone();
      g.setIndex(faces.flatMap((f) => [...cube.getIndex()!.array].slice(f * 6, f * 6 + 6)));
      return g;
    };
    expect(quantities(mesh(only([0, 1, 2])), mesh(only([3, 4, 5])))).toEqual([1, '']);
    // the top in 3 x 3 pieces: its corners lie on the edges of the undivided sides
    const top = new THREE.PlaneGeometry(1, 1, 3, 3).rotateX(-Math.PI / 2).translate(0, 0.5, 0);
    expect(quantities(mesh(only([0, 1, 3, 4, 5])), mesh(top))).toEqual([1, '']);
    // seen from both sides, but with nothing inside
    const sheet = new THREE.PlaneGeometry(1, 1);
    expect(quantities(mesh(sheet), mesh(sheet, new THREE.Matrix4().makeRotationY(Math.PI)))).toEqual([null, 'open']);
  });
});

describe('point clouds', () => {
  it('their points are never taken for triangles: no surface, volume or note', async () => {
    const models = await loadModels(['tests/fixtures/room.ply']);
    const elements = models.flatMap((m) => [...m.elements.values()]);
    expect(elements.length).toBeGreaterThan(0);
    for (const el of elements) expect(el.meshes).toEqual([]);
    for (const row of buildQuantityRows(models)) expect([row.surfaceM2, row.volumeM3, row.note]).toEqual([null, null, '']);
  });
});
