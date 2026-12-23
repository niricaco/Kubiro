import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import fs from 'node:fs';
import { BatchGeometryView, toBufferGeometry } from '../../src/engine/batchGeometry';
import { parseIfcFile } from '../../src/engine/ifcParser';
import { parseMeshFile } from '../../src/engine/meshParser';
import { buildSampleIfcModels } from '../../src/engine/sampleIfcModels';
import { meshQuantities } from '../../src/utils/quantityExport';

// Two different shapes in one batch: the second one's data starts in the middle of the shared buffers.
function batchOf(geoms: THREE.BufferGeometry[]) {
  const v = geoms.reduce((n, g) => n + g.getAttribute('position').count, 0);
  const i = geoms.reduce((n, g) => n + g.getIndex()!.count, 0);
  const batch = new THREE.BatchedMesh(geoms.length, v, i, new THREE.MeshBasicMaterial());
  const ids = geoms.map((g) => batch.addGeometry(g));
  return { batch, ids };
}

describe('element geometry read from the batch that draws it', () => {
  const box = new THREE.BoxGeometry(2, 3, 4);
  const cyl = new THREE.CylinderGeometry(0.5, 0.5, 2, 12);
  const { batch, ids } = batchOf([box, cyl]);

  it('gives the positions, normals, triangles and box of the original geometry', () => {
    for (const [k, src] of [box, cyl].entries()) {
      const view = new BatchGeometryView(batch, ids[k]);
      const pos = view.getAttribute('position')!;
      expect(Array.from(pos.array)).toEqual(Array.from(src.getAttribute('position').array));
      expect(Array.from(view.getAttribute('normal')!.array)).toEqual(Array.from(src.getAttribute('normal').array));
      const idx = view.getIndex()!;
      expect(idx.count).toBe(src.getIndex()!.count);
      expect(Array.from({ length: idx.count }, (_, i) => idx.getX(i))).toEqual(Array.from(src.getIndex()!.array));
      src.computeBoundingBox();
      expect(view.boundingBox!.equals(src.boundingBox!)).toBe(true);
    }
  });

  it('works wherever a geometry is read: edges, quantities, a copy for export', () => {
    const view = new BatchGeometryView(batch, ids[1]);
    const fromView = new THREE.EdgesGeometry(view as unknown as THREE.BufferGeometry, 18).getAttribute('position').array;
    const fromSrc = new THREE.EdgesGeometry(cyl, 18).getAttribute('position').array;
    expect(Array.from(fromView)).toEqual(Array.from(fromSrc));
    const m = new THREE.Matrix4();
    expect(meshQuantities([{ geometry: view, matrixWorld: m }])).toEqual(meshQuantities([{ geometry: cyl, matrixWorld: m }]));
    const copy = toBufferGeometry(view);
    expect(copy).toBeInstanceOf(THREE.BufferGeometry);
    expect(Array.from(copy.getIndex()!.array)).toEqual(Array.from(cyl.getIndex()!.array));
    expect(Array.from(copy.getAttribute('position').array)).toEqual(Array.from(cyl.getAttribute('position').array));
    // the copy is the caller's own: changing it leaves the batch alone
    copy.translate(5, 0, 0);
    expect(view.getAttribute('position')!.getX(0)).toBe(cyl.getAttribute('position').getX(0));
  });

  it('loaded models keep no second copy of their shapes (IFC and mesh formats)', async () => {
    const sample = buildSampleIfcModels()[0];
    const ifc = (await parseIfcFile(sample.buffer, sample.fileName, 0, null, false)).model;
    const obj = (await parseMeshFile(new Uint8Array(fs.readFileSync('tests/fixtures/two-boxes.obj')), 'two-boxes.obj', 0, null, false, 'en')).model;
    for (const model of [ifc, obj]) {
      let pieces = 0;
      for (const el of model.elements.values()) {
        for (const mesh of el.meshes) {
          pieces++;
          expect(mesh.geometry).toBeInstanceOf(BatchGeometryView);
          // and the view really is this element's shape: its box, moved to the world, lies inside the element's box
          const b = mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld);
          expect(el.worldBox.clone().expandByScalar(1e-4).containsBox(b)).toBe(true);
        }
      }
      expect(pieces).toBeGreaterThan(1);
    }
  });
});
