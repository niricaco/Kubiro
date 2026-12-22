// Reads the drawing scale from the rendered page picture when the PDF has no text for it (letters drawn as outlines).
// Only the bottom strip of the sheet is read, in pieces, at a modest resolution, in a worker that is shut down again
// afterwards. The recognition files come from our own origin (no drawing data leaves the browser) and are loaded on
// first use only.
import { detectScales, type ScaleCandidate, type ScaleText } from '../utils/scaleDetect';
import type { PicturePlacement } from './pdfPicture';

/** Bottom strip of the sheet, as fractions of its width: left, middle, right (a little overlap so no text is cut). */
export const STRIP_PIECES: [number, number][] = [
  [0, 0.4],
  [0.6, 1],
  [0.3, 0.7],
];
export const STRIP_HEIGHT = 0.25;
/** Longest side of a piece handed to the recogniser, px. */
export const PIECE_MAX_SIDE = 2600;

type Pt = [number, number];

/** The part of the picture inside [x0,x1] x [z0,z1] (drawing units), drawn upright at `scale` px per unit. */
export function cropPicture(tiles: PicturePlacement[], x0: number, x1: number, z0: number, z1: number, scale: number): HTMLCanvasElement | null {
  const w = Math.max(1, Math.round((x1 - x0) * scale));
  const h = Math.max(1, Math.round((z1 - z0) * scale));
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  for (const t of tiles) {
    if (!t.canvas) continue; // blank white margin
    const q = t.quad as Pt[];
    const xs = q.map((p) => p[0]), zs = q.map((p) => p[1]);
    if (Math.max(...xs) < x0 || Math.min(...xs) > x1 || Math.max(...zs) < z0 || Math.min(...zs) > z1) continue;
    const cw = t.canvas.width, ch = t.canvas.height;
    // tile pixel -> drawing unit is affine (top-left, top-right, bottom-left corners); then drawing unit -> piece pixel
    ctx.setTransform(
      (scale * (q[1][0] - q[0][0])) / cw, (scale * (q[1][1] - q[0][1])) / cw,
      (scale * (q[3][0] - q[0][0])) / ch, (scale * (q[3][1] - q[0][1])) / ch,
      scale * (q[0][0] - x0), scale * (q[0][1] - z0),
    );
    ctx.drawImage(t.canvas, 0, 0);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return out;
}

/** Text lines of a recognised piece -> items placed one above the other, far from the other pieces (pieces never share a line). */
export function linesToItems(text: string, piece: number): ScaleText[] {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((str, i) => ({ str, x: 0, y: piece * 1e6 - i * 10, h: 10 }));
}

const WHITELIST = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:/';

/** Scale candidates read off the page picture; empty when nothing was recognised. */
export async function ocrScales(
  tiles: PicturePlacement[],
  frame: [number, number][],
  shouldStop: () => boolean = () => false,
): Promise<ScaleCandidate[]> {
  const xs = frame.map((p) => p[0]), zs = frame.map((p) => p[1]);
  const X0 = Math.min(...xs), X1 = Math.max(...xs), Z0 = Math.min(...zs), Z1 = Math.max(...zs);
  const W = X1 - X0, H = Z1 - Z0;
  if (!(W > 0 && H > 0) || tiles.length === 0) return [];
  const abs = (p: string) => new URL(`${import.meta.env.BASE_URL}${p}`, location.href).href;
  // The reader is optional: without a network (and without a cached copy) its worker script cannot load, and the browser
  // reports that as an uncaught error. Look first, and read no scale instead.
  // (not in the desktop app, which loads from file: addresses that fetch cannot read)
  if (/^https?:$/.test(location.protocol)) {
    try {
      const probe = await fetch(abs('ocr/worker.min.js'), { method: 'HEAD' });
      if (!probe.ok) return [];
    } catch {
      return [];
    }
  }
  const { createWorker, PSM } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    workerPath: abs('ocr/worker.min.js'),
    corePath: abs('ocr/core'),
    langPath: abs('ocr/lang'),
    cacheMethod: 'none',
    gzip: true,
  });
  try {
    await worker.setParameters({ tessedit_char_whitelist: WHITELIST, tessedit_pageseg_mode: PSM.SPARSE_TEXT, user_defined_dpi: '300' });
    const items: ScaleText[] = [];
    for (let i = 0; i < STRIP_PIECES.length; i++) {
      if (shouldStop()) break;
      const [a, b] = STRIP_PIECES[i];
      const x0 = X0 + W * a, x1 = X0 + W * b, z0 = Z1 - H * STRIP_HEIGHT, z1 = Z1;
      const scale = Math.min(PIECE_MAX_SIDE / (x1 - x0), PIECE_MAX_SIDE / (z1 - z0));
      const cv = cropPicture(tiles, x0, x1, z0, z1, scale);
      if (!cv) continue;
      const { data } = await worker.recognize(cv);
      cv.width = cv.height = 0; // release the piece right away
      items.push(...linesToItems(data.text, i));
      const found = detectScales(items, 0, 0);
      if (found.some((c) => c.labelled)) break; // a labelled scale is as good as it gets: stop reading
    }
    return detectScales(items, 0, 0);
  } finally {
    await worker.terminate();
  }
}
