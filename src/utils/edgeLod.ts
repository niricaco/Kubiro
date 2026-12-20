// Edges only where they help. Far away, the edges of thin parts (pipes, sprinkler heads, bolts) are drawn so close
// together that the part becomes a black smudge. Every edge line therefore carries the size of its part (the middle
// extent of the part's oriented box: a pipe's diameter, a wall's height, a slab's width), worked out once when the
// edges are built. The GPU hides an edge whose part is smaller than a few pixels on screen and fades it in as you
// zoom closer, so nothing is recomputed while orbiting or zooming. Works the same for every format.
import type * as THREE from 'three';

/** A part smaller than this on screen (CSS pixels) has no edges; they are fully shown from twice this size. */
export const EDGE_LOD_MIN_PX = 10;

/**
 * Size of a part for the edge rule: the middle extent of its oriented bounding box (principal axes of the vertices).
 * Long thin parts give their thickness, whatever direction they run in; flat parts give their width.
 * positions: x,y,z triples. Large meshes are sampled (at most ~4000 vertices).
 */
export function partThickness(positions: ArrayLike<number>): number {
  const n = Math.floor(positions.length / 3);
  if (n === 0) return 0;
  const step = Math.max(1, Math.floor(n / 4000));
  let cnt = 0;
  let mx = 0;
  let my = 0;
  let mz = 0;
  for (let i = 0; i < n; i += step) {
    mx += positions[i * 3];
    my += positions[i * 3 + 1];
    mz += positions[i * 3 + 2];
    cnt++;
  }
  mx /= cnt;
  my /= cnt;
  mz /= cnt;
  // covariance
  let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
  for (let i = 0; i < n; i += step) {
    const x = positions[i * 3] - mx;
    const y = positions[i * 3 + 1] - my;
    const z = positions[i * 3 + 2] - mz;
    xx += x * x;
    xy += x * y;
    xz += x * z;
    yy += y * y;
    yz += y * z;
    zz += z * z;
  }
  const axes = eigenVectors([
    [xx, xy, xz],
    [xy, yy, yz],
    [xz, yz, zz],
  ]);
  const ext: number[] = [];
  for (const a of axes) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < n; i += step) {
      const d = positions[i * 3] * a[0] + positions[i * 3 + 1] * a[1] + positions[i * 3 + 2] * a[2];
      if (d < lo) lo = d;
      if (d > hi) hi = d;
    }
    ext.push(hi - lo);
  }
  ext.sort((a, b) => a - b);
  return ext[1];
}

/** Eigenvectors of a symmetric 3x3 matrix (Jacobi rotations); unit vectors. */
function eigenVectors(m: number[][]): number[][] {
  const a = m.map((r) => [...r]);
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let sweep = 0; sweep < 24; sweep++) {
    let off = 0;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 3; q++) off += a[p][q] * a[p][q];
    if (off < 1e-20) break;
    for (let p = 0; p < 3; p++) {
      for (let q = p + 1; q < 3; q++) {
        if (Math.abs(a[p][q]) < 1e-30) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < 3; k++) {
          const akp = a[k][p];
          const akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < 3; k++) {
          const apk = a[p][k];
          const aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < 3; k++) {
          const vkp = v[k][p];
          const vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }
  return [0, 1, 2].map((j) => [v[0][j], v[1][j], v[2][j]]);
}

/** Largest scale factor of a 4x4 column-major matrix (to turn a local size into a world size). */
export function maxScale(e: ArrayLike<number>): number {
  const sx = Math.hypot(e[0], e[1], e[2]);
  const sy = Math.hypot(e[4], e[5], e[6]);
  const sz = Math.hypot(e[8], e[9], e[10]);
  return Math.max(sx, sy, sz);
}

/**
 * How visible an edge is (0..1) at one pixel, the same rule as the shader: the part's size in device pixels at that
 * pixel's depth (projection[1][1] · viewport height / 2 / clip w; for orthographic views w = 1) against the threshold.
 */
export function edgeFade(size: number, p11: number, viewportH: number, clipW: number, minPx: number): number {
  if (minPx <= 0) return 1;
  const px = (size * p11 * 0.5 * viewportH) / Math.max(clipW, 1e-6);
  const t = Math.min(1, Math.max(0, (px - minPx) / minPx));
  return t * t * (3 - 2 * t); // smoothstep(minPx, 2 minPx, px)
}

export interface EdgeLodUniforms {
  uEdgeViewH: { value: number };
  uEdgeMinPx: { value: number };
}

/**
 * Makes a LineBasicMaterial hide/fade edges by part size (attribute `aSize` on the edge geometry). Returns the
 * uniforms: set uEdgeViewH to the viewport height in device pixels and uEdgeMinPx to the threshold in device
 * pixels (0 shows every edge, e.g. in the "edges only" display mode).
 */
export function applyEdgeLod(mat: THREE.LineBasicMaterial): EdgeLodUniforms {
  const uniforms: EdgeLodUniforms = { uEdgeViewH: { value: 1000 }, uEdgeMinPx: { value: EDGE_LOD_MIN_PX } };
  mat.transparent = true;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    // the size is checked per pixel (depth from gl_FragCoord.w), so a long edge that runs from near to far is
    // drawn where it is close and fades out where it is far
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSize;\nvarying float vEdgeScale;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vEdgeScale = aSize * projectionMatrix[1][1] * 0.5;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uEdgeViewH;\nuniform float uEdgeMinPx;\nvarying float vEdgeScale;')
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        'float edgePx = vEdgeScale * uEdgeViewH * gl_FragCoord.w;\n' +
          '  float edgeFade = uEdgeMinPx <= 0.0 ? 1.0 : smoothstep(uEdgeMinPx, 2.0 * uEdgeMinPx, edgePx);\n' +
          '  vec4 diffuseColor = vec4( diffuse, opacity * edgeFade );\n' +
          '  if ( diffuseColor.a < 0.02 ) discard;',
      );
  };
  mat.customProgramCacheKey = () => 'kubiro-edge-lod';
  mat.needsUpdate = true;
  return uniforms;
}
