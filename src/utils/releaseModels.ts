import * as THREE from 'three';
import type { ElementGeometry, LoadedIfcModel } from '../types/bim';

type Releasable = Pick<LoadedIfcModel, 'group' | 'batches' | 'elements'>;

// a model's GPU buffers are released once: three's BatchedMesh.dispose throws when it runs a second time
const released = new WeakSet<THREE.Object3D>();

/** Takes a model off the scene and releases its GPU buffers (batches, element geometry, CAD lines, PDF picture tiles). Safe to call twice. */
export function releaseModelGpu(model: Releasable): void {
  if (released.has(model.group)) return;
  released.add(model.group);
  model.group.removeFromParent();
  model.group.traverse((o) => {
    if (o.userData.cadLayer !== undefined) {
      const ls = o as THREE.LineSegments;
      ls.geometry?.dispose();
      const mat = ls.material as (THREE.Material & { map?: THREE.Texture | null }) | undefined;
      mat?.map?.dispose(); // the picture tiles of a PDF page
      mat?.dispose();
    }
  });
  for (const b of model.batches) {
    b.mesh.dispose();
    if (Array.isArray(b.mesh.material)) b.mesh.material.forEach((m) => m.dispose());
    else b.mesh.material.dispose();
  }
  const disposedGeoms = new Set<ElementGeometry>();
  for (const el of model.elements.values()) {
    for (const mesh of el.meshes) {
      if (!disposedGeoms.has(mesh.geometry)) {
        disposedGeoms.add(mesh.geometry);
        mesh.geometry.dispose();
      }
    }
  }
}

/**
 * Releases the models that were on the screen (`shown`) and are no longer in `now`. A model is the same model while it
 * keeps its group: a visibility or colour change makes a new object around the same group and is not released.
 */
export function releaseGoneModels<M extends Releasable>(shown: readonly M[], now: readonly M[]): void {
  const kept = new Set(now.map((m) => m.group));
  for (const gone of shown) if (!kept.has(gone.group)) releaseModelGpu(gone);
}
