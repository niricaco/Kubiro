import * as THREE from 'three';

/** Height scale of a flattened model (not exactly 0, so the transform stays invertible for picking). */
export const FLAT_SCALE = 0.001;

interface FlatTarget {
  group: THREE.Group;
  worldBox: THREE.Box3;
  elements?: Map<number, { worldBox: THREE.Box3 }>;
}

const squash = (box: THREE.Box3, pivot: number, ratio: number) => {
  if (box.isEmpty()) return;
  box.min.y = pivot + (box.min.y - pivot) * ratio;
  box.max.y = pivot + (box.max.y - pivot) * ratio;
};

/**
 * Flattens a model to a plan (or restores it): the height axis (viewer Y = file Z) is squashed about the middle of
 * the model's height range. Works on any format because it only transforms the model group and the stored boxes.
 * Mutates the model in place; calling it twice with the same value changes nothing.
 */
export function setModelFlat(model: FlatTarget, flat: boolean): boolean {
  const g = model.group;
  const cur = g.scale.y;
  const target = flat ? FLAT_SCALE : 1;
  if (Math.abs(cur - target) < 1e-12) return false;
  const ud = g.userData as { flat?: { pivot: number; pos: number } };
  if (flat) {
    const pivot = model.worldBox.isEmpty() ? g.position.y : (model.worldBox.min.y + model.worldBox.max.y) / 2;
    ud.flat = { pivot, pos: g.position.y };
    g.position.y = pivot + FLAT_SCALE * (g.position.y - pivot);
  } else if (ud.flat) {
    g.position.y = ud.flat.pos;
  }
  const pivot = ud.flat?.pivot ?? g.position.y;
  const ratio = target / cur;
  g.scale.y = target;
  g.updateMatrixWorld(true);
  squash(model.worldBox, pivot, ratio);
  if (model.elements) for (const el of model.elements.values()) squash(el.worldBox, pivot, ratio);
  if (!flat) delete ud.flat;
  return true;
}
