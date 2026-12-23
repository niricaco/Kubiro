import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import * as THREE from 'three';
import { parseMeshFile } from '../../src/engine/meshParser';

describe('parseMeshFile colours', () => {
  it('keeps a plain red glTF material as the element colour', async () => {
    const buf = new Uint8Array(fs.readFileSync('tests/fixtures/red-box.glb'));
    const { model } = await parseMeshFile(buf, 'red-box.glb', 0, null, false, 'en');
    expect(model.elementCount).toBe(1);
    const el = [...model.elements.values()][0];
    expect(el.renderInstances.length).toBeGreaterThan(0);
    const ri = el.renderInstances[0] as unknown as { hasOwnColor?: boolean; baseColorHex?: number | string };
    expect(ri.hasOwnColor).toBe(true);
    const hex = typeof ri.baseColorHex === 'string' ? parseInt(ri.baseColorHex, 16) : (ri.baseColorHex ?? 0);
    const c = new THREE.Color(hex);
    expect(c.r).toBeGreaterThan(c.g * 2);
  });

  it('computes valid normals for indexed meshes that come without normals', async () => {
    const buf = new Uint8Array(fs.readFileSync('tests/fixtures/red-box.glb')); // no NORMAL attribute
    const { model } = await parseMeshFile(buf, 'red-box.glb', 0, null, false, 'en');
    const geom = [...model.elements.values()][0].meshes[0].geometry;
    const n = geom.getAttribute('normal')!;
    expect(n).toBeDefined();
    for (let i = 0; i < n.count; i++) {
      const len = Math.hypot(n.getX(i), n.getY(i), n.getZ(i));
      expect(len).toBeGreaterThan(0.99);
    }
  });
});
