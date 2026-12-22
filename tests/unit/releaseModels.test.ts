import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { releaseGoneModels, releaseModelGpu } from '../../src/utils/releaseModels';
import type { LoadedIfcModel } from '../../src/types/bim';

/** A model with one real BatchedMesh (whose dispose throws when run twice) and one element mesh. */
function model() {
  const group = new THREE.Group();
  const batch = new THREE.BatchedMesh(4, 64, 64, new THREE.MeshStandardMaterial());
  group.add(batch);
  const elementGeometry = new THREE.BoxGeometry();
  let freed = 0;
  elementGeometry.addEventListener('dispose', () => freed++);
  const m = {
    group,
    batches: [{ mesh: batch, isTransparent: false, instanceToExpressId: new Map() }],
    elements: new Map([[1, { meshes: [new THREE.Mesh(elementGeometry)] }]]),
  } as unknown as LoadedIfcModel;
  return { m, freed: () => freed };
}

describe('releasing a model that left the screen', () => {
  it('may run twice (a state update React runs again) without throwing, and frees each buffer once', () => {
    const { m, freed } = model();
    const scene = new THREE.Scene();
    scene.add(m.group);
    releaseModelGpu(m);
    expect(() => releaseModelGpu(m)).not.toThrow();
    expect(freed()).toBe(1);
    expect(m.group.parent, 'taken off the scene').toBeNull();
  });

  it('keeps a model whose object was only remade around the same group (visibility, colour)', () => {
    const { m, freed } = model();
    const toggled = { ...m, visible: false } as LoadedIfcModel;
    releaseGoneModels([m], [toggled]);
    expect(freed()).toBe(0);
  });

  it('frees every model a new set replaces, and none of the new ones', () => {
    const a = model();
    const b = model();
    const c = model();
    releaseGoneModels([a.m, b.m], [c.m]);
    expect([a.freed(), b.freed(), c.freed()]).toEqual([1, 1, 0]);
    // the effect running again with the same lists changes nothing
    expect(() => releaseGoneModels([a.m, b.m], [c.m])).not.toThrow();
    expect([a.freed(), b.freed()]).toEqual([1, 1]);
  });
});
