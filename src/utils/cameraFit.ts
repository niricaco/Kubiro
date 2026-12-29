import * as THREE from 'three';

/**
 * How far from the centre of a box the camera must be, looking at it along `back` (from the box towards the camera, Y up),
 * for all eight corners to be in the picture. Follows the real outline of the box, so a long or flat model fills a narrow
 * (portrait) view; a sphere around the box leaves most of such a view empty.
 */
export function boxFitDistance(size: THREE.Vector3, back: THREE.Vector3, fovDeg: number, aspect: number): number {
  const b = back.clone().normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(b);
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0); // straight from above or below
  right.normalize();
  const up = b.clone().cross(right);
  const tanY = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2);
  const tanX = tanY * Math.max(aspect, 0.2);
  const d = new THREE.Vector3();
  let need = 0;
  for (let i = 0; i < 8; i++) {
    d.set(i & 1 ? size.x : -size.x, i & 2 ? size.y : -size.y, i & 4 ? size.z : -size.z).multiplyScalar(0.5);
    const z = d.dot(b);
    need = Math.max(need, z + Math.abs(d.dot(right)) / tanX, z + Math.abs(d.dot(up)) / tanY);
  }
  return need;
}
