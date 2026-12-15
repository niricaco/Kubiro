import * as THREE from 'three';
import type { CadTextItem } from './cadWorker';

// CAD text is drawn as textured quads from a glyph atlas (system sans-serif font rendered once on a canvas).
// The quads lie in the drawing plane, so text keeps its true size and orientation when the camera moves.

const CELL = 64; // atlas cell, px
const FONT_PX = 48;
const PAD = 4;
const BASELINE = 52; // px from the cell top
const ATLAS = 2048;
const COLS = ATLAS / CELL;
const MAX_GLYPHS = COLS * COLS; // 1024 distinct characters
const MAX_QUADS = 400_000;
/** CAD text height is the cap height; one em is about 1/0.72 of it. */
const EM = 1 / 0.72;

interface Glyph {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  adv: number; // advance in em
}

export function buildTextMesh(texts: CadTextItem[]): THREE.Mesh | null {
  if (texts.length === 0 || typeof document === 'undefined') return null;
  const chars = new Set<string>();
  for (const t of texts) for (const ch of t.s) if (ch !== ' ') chars.add(ch);
  const list = Array.from(chars).slice(0, MAX_GLYPHS);

  const canvas = document.createElement('canvas');
  canvas.width = ATLAS;
  canvas.height = Math.max(CELL, Math.ceil(list.length / COLS) * CELL);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.font = `${FONT_PX}px sans-serif`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#fff';
  const glyphs = new Map<string, Glyph>();
  list.forEach((ch, i) => {
    const cx = (i % COLS) * CELL;
    const cy = Math.floor(i / COLS) * CELL;
    const adv = Math.min(CELL - 2 * PAD, ctx.measureText(ch).width);
    ctx.fillText(ch, cx + PAD, cy + BASELINE);
    glyphs.set(ch, {
      u0: cx / canvas.width,
      u1: (cx + CELL) / canvas.width,
      v0: 1 - (cy + CELL) / canvas.height,
      v1: 1 - cy / canvas.height,
      adv: adv / FONT_PX,
    });
  });
  const spaceAdv = ctx.measureText(' ').width / FONT_PX || 0.3;

  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  let quads = 0;
  // vertical extent of a cell in text heights, relative to the baseline
  const yBottom = -(CELL - BASELINE) / FONT_PX * EM;
  const yTop = (BASELINE / FONT_PX) * EM;
  const pad = (PAD / FONT_PX) * EM;

  for (const t of texts) {
    let width = 0;
    for (const ch of t.s) width += (glyphs.get(ch)?.adv ?? spaceAdv) * EM;
    // a known target length (PDF text items): stretch or squeeze the glyphs so the string is exactly as long as in the file
    const xLen = Math.hypot(t.x[0], t.x[1], t.x[2]);
    const kx = t.w && t.w > 0 && width > 0 && xLen > 0 ? Math.min(2.5, Math.max(0.4, t.w / (width * xLen))) : 1;
    let pen = t.ha === 1 ? -width / 2 : t.ha === 2 ? -width : 0;
    for (const ch of t.s) {
      const g = glyphs.get(ch);
      if (!g) {
        pen += spaceAdv * EM;
        continue;
      }
      if (quads >= MAX_QUADS) break;
      const x0 = (pen - pad) * kx;
      const x1 = (pen - pad + (CELL / FONT_PX) * EM) * kx;
      const corners: [number, number, number, number][] = [
        [x0, yBottom, g.u0, g.v0],
        [x1, yBottom, g.u1, g.v0],
        [x1, yTop, g.u1, g.v1],
        [x0, yTop, g.u0, g.v1],
      ];
      const base = quads * 4;
      for (const [lx, ly, u, v] of corners) {
        pos.push(
          t.o[0] + t.x[0] * lx + t.y[0] * ly,
          t.o[1] + t.x[1] * lx + t.y[1] * ly,
          t.o[2] + t.x[2] * lx + t.y[2] * ly
        );
        uv.push(u, v);
        col.push(t.rgb[0] / 255, t.rgb[1] / 255, t.rgb[2] / 255);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      quads++;
      pen += g.adv * EM;
    }
  }
  if (quads === 0) return null;

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geom.setIndex(idx);
  geom.computeBoundingSphere();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    vertexColors: true,
    transparent: true,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.raycast = () => {};
  return mesh;
}
