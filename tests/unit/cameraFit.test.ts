import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { boxFitDistance } from '../../src/utils/cameraFit';

/** How much of the picture the box covers from that distance (1 = edge to edge), in width and height. */
const cover = (size: THREE.Vector3, back: THREE.Vector3, fov: number, aspect: number) => {
  const cam = new THREE.PerspectiveCamera(fov, aspect, 0.001, 1e6);
  cam.position.copy(back).normalize().multiplyScalar(boxFitDistance(size, back, fov, aspect));
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  let x = 0;
  let y = 0;
  for (let i = 0; i < 8; i++) {
    const p = new THREE.Vector3(i & 1 ? size.x : -size.x, i & 2 ? size.y : -size.y, i & 4 ? size.z : -size.z).multiplyScalar(0.5).project(cam);
    x = Math.max(x, Math.abs(p.x));
    y = Math.max(y, Math.abs(p.y));
  }
  return { x, y };
};

describe('camera distance for a box', () => {
  it('fills the view in one direction and cuts nothing off, whatever the shape of the box and the view', () => {
    for (const size of [[1, 1, 1], [4, 0.5, 0.5], [0.5, 3, 0.5], [2000, 1, 900], [0.02, 0.01, 0.03]]) {
      for (const back of [[0.68, 0.52, 0.68], [0, 0, 1], [1, 0, 0], [0, 1, 1e-4]]) {
        for (const aspect of [0.4, 0.6, 1, 1.8]) {
          for (const fov of [50, 2]) {
            const c = cover(new THREE.Vector3(...size), new THREE.Vector3(...back), fov, aspect);
            expect(Math.max(c.x, c.y), `${size} ${back} ${aspect}`).toBeCloseTo(1, 3);
          }
        }
      }
    }
  });
});
