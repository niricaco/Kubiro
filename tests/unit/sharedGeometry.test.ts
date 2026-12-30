import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { parseMeshFile } from '../../src/engine/meshParser';

describe('objects that share one geometry', () => {
  it('hold its triangles once and keep their own place, colour and name', async () => {
    const shape = new THREE.SphereGeometry(1, 32, 16);
    const root = new THREE.Group();
    const n = 40;
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ color: i % 2 ? 0xff0000 : 0x0000ff }));
      m.name = `Bolt ${i}`;
      m.position.set(i * 5, 0, 0);
      root.add(m);
    }
    const other = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    other.name = 'Box';
    root.add(other);
    root.updateMatrixWorld(true);
    const { model } = await parseMeshFile(new Uint8Array(0), 'bolts.fcstd', 0, null, false, 'en', { object: root });

    const sphere = shape.getAttribute('position').count;
    const box = other.geometry.getAttribute('position').count;
    const stored = model.batches.reduce((s, b) => s + b.mesh.geometry.getAttribute('position').count, 0);
    expect(stored).toBe(sphere + box);
    // what is drawn is still counted for every object
    expect(model.triangleCount).toBe((n * shape.getIndex()!.count + other.geometry.getIndex()!.count) / 3);

    const bolts = [...model.elements.values()].filter((e) => e.name.startsWith('Bolt'));
    expect(bolts.map((e) => e.name)).toEqual(Array.from({ length: n }, (_, i) => `Bolt ${i}`));
    const centre = (e: (typeof bolts)[number]) => e.worldBox!.getCenter(new THREE.Vector3()).x;
    expect(centre(bolts[7]) - centre(bolts[0])).toBeCloseTo(35, 4);
    expect(new Set(bolts.map((e) => e.renderInstances[0].baseColorHex)).size).toBe(2);
    // each element reads its own whole shape (measuring, clash detection, quantities)
    for (const e of [bolts[0]!, bolts[n - 1]!]) {
      expect(e.meshes[0]!.geometry.getAttribute('position')!.count).toBe(sphere);
      expect(e.meshes[0]!.geometry.getIndex()!.count).toBe(shape.getIndex()!.count);
    }
  });
});
