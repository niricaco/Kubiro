// Comparison of two drawing revisions on their rendered pictures. Pure functions, no DOM: a picture is an "ink" map
// (0 = empty paper, 255 = fully drawn) of the same size and scale for both drawings, so it works the same for every
// format the viewer shows. The shift between the two pictures is found and removed; rotation and a different scale are
// not corrected, and when the pictures do not line up after the shift the result says so instead of showing false changes.

export interface InkImage {
  width: number;
  height: number;
  /** One byte per pixel, row by row from the top: how much is drawn there. */
  ink: Uint8Array;
}

export interface CompareOptions {
  /** Ink above this counts as drawn (default 48). */
  threshold?: number;
  /** Pixels around a line that still count as the same line (default 1). */
  tolerance?: number;
}

export interface CompareResult {
  /** False when the two pictures could not be lined up (different scale, rotated, or not the same drawing). */
  aligned: boolean;
  /** Why not, when `aligned` is false. */
  reason?: 'empty' | 'mismatch';
  /** How far picture B was moved (pixels) to meet picture A. */
  shift: { dx: number; dy: number };
  /** Share (0..1) of A's lines that B has too after the shift, and the other way round. */
  matchA: number;
  matchB: number;
  /** Pixel counts of lines only in A (removed), only in B (new), and in both (unchanged). */
  removed: number;
  added: number;
  unchanged: number;
  /** (removed + added) as a share of all drawn pixels, in percent. */
  changedPercent: number;
  /** The result picture, RGBA: grey = unchanged, red = removed, blue = new, on white. Null when not aligned. */
  rgba: Uint8ClampedArray | null;
}

/** Lines of the pictures must match at least this much (both ways) for the pictures to count as lined up. */
export const MIN_MATCH = 0.25;

/** The picture is split into this many tiles each way; the shift must be the same in every tile that has lines. */
const TILES = 4;
/** A tile needs at least this many drawn pixels (in the sample) to vote on the shift. */
const TILE_MIN_POINTS = 150;

const nextPow2 = (n: number) => {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
};

/** In-place radix-2 FFT of `n` points with the given stride (rows: stride 1, columns: stride = width). */
function fft(re: Float64Array, im: Float64Array, offset: number, stride: number, n: number, inverse: boolean) {
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const a = offset + i * stride;
      const b = offset + j * stride;
      [re[a], re[b]] = [re[b], re[a]];
      [im[a], im[b]] = [im[b], im[a]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = offset + (i + k) * stride;
        const b = offset + (i + k + len / 2) * stride;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

function fft2(re: Float64Array, im: Float64Array, n: number, inverse: boolean) {
  for (let y = 0; y < n; y++) fft(re, im, y * n, 1, n, inverse);
  for (let x = 0; x < n; x++) fft(re, im, x, n, n, inverse);
}

/** Smaller picture whose pixel is on when any pixel of its block is drawn (thin lines survive). */
function reduce(mask: Uint8Array, width: number, height: number, factor: number) {
  const w = Math.ceil(width / factor);
  const h = Math.ceil(height / factor);
  const out = new Float64Array(w * h);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    const orow = Math.floor(y / factor) * w;
    for (let x = 0; x < width; x++) if (mask[row + x]) out[orow + Math.floor(x / factor)] = 1;
  }
  return { data: out, w, h };
}

/** Phase correlation: how many pixels picture B has to move to lie over picture A (coarse, in reduced pixels). */
function phaseShift(a: { data: Float64Array; w: number; h: number }, b: { data: Float64Array; w: number; h: number }) {
  const n = nextPow2(Math.max(a.w, a.h, b.w, b.h) * 2);
  const load = (src: { data: Float64Array; w: number; h: number }) => {
    const re = new Float64Array(n * n);
    const im = new Float64Array(n * n);
    for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) re[y * n + x] = src.data[y * src.w + x];
    fft2(re, im, n, false);
    return { re, im };
  };
  const A = load(a);
  const B = load(b);
  const re = new Float64Array(n * n);
  const im = new Float64Array(n * n);
  for (let i = 0; i < n * n; i++) {
    // A * conj(B), normalised to unit length: only the phase (the shift) is kept
    const r = A.re[i] * B.re[i] + A.im[i] * B.im[i];
    const m = A.im[i] * B.re[i] - A.re[i] * B.im[i];
    const len = Math.hypot(r, m) + 1e-9;
    re[i] = r / len;
    im[i] = m / len;
  }
  fft2(re, im, n, true);
  let best = -Infinity;
  let at = 0;
  for (let i = 0; i < n * n; i++) {
    if (re[i] > best) {
      best = re[i];
      at = i;
    }
  }
  const y = Math.floor(at / n);
  const x = at % n;
  return { dx: x > n / 2 ? x - n : x, dy: y > n / 2 ? y - n : y };
}

/** Pixels of `mask` grown by `r` in every direction (square neighbourhood). */
function grow(mask: Uint8Array, width: number, height: number, r: number): Uint8Array {
  if (r <= 0) return mask;
  const horizontal = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let last = -Infinity;
    for (let x = 0; x < width; x++) {
      if (mask[row + x]) last = x;
      if (x - last <= r) horizontal[row + x] = 1;
    }
    last = Infinity;
    for (let x = width - 1; x >= 0; x--) {
      if (mask[row + x]) last = x;
      if (last - x <= r) horizontal[row + x] = 1;
    }
  }
  const out = new Uint8Array(mask.length);
  for (let x = 0; x < width; x++) {
    let last = -Infinity;
    for (let y = 0; y < height; y++) {
      if (horizontal[y * width + x]) last = y;
      if (y - last <= r) out[y * width + x] = 1;
    }
    last = Infinity;
    for (let y = height - 1; y >= 0; y--) {
      if (horizontal[y * width + x]) last = y;
      if (last - y <= r) out[y * width + x] = 1;
    }
  }
  return out;
}

/** B's picture moved by (dx, dy), same size (what moves out of the frame is lost). */
function moved(mask: Uint8Array, width: number, height: number, dx: number, dy: number): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    const sy = y - dy;
    if (sy < 0 || sy >= height) continue;
    for (let x = 0; x < width; x++) {
      const sx = x - dx;
      if (sx >= 0 && sx < width && mask[sy * width + sx]) out[y * width + x] = 1;
    }
  }
  return out;
}

/** Share of the points that lie on `near` (the other picture, possibly grown) when that one is moved by (dx, dy). */
function matchAt(points: Int32Array, near: Uint8Array, width: number, height: number, dx: number, dy: number): number {
  let hit = 0;
  const n = points.length / 2;
  if (n === 0) return 0;
  for (let i = 0; i < n; i++) {
    const x = points[2 * i] - dx;
    const y = points[2 * i + 1] - dy;
    if (x >= 0 && x < width && y >= 0 && y < height && near[y * width + x]) hit++;
  }
  return hit / n;
}

/** Up to `max` drawn pixels spread evenly over the picture (x, y pairs). */
function samplePoints(mask: Uint8Array, width: number, height: number, max: number): Int32Array {
  let count = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) count++;
  const step = Math.max(1, Math.floor(count / max));
  const pts: number[] = [];
  let seen = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] && seen++ % step === 0) pts.push(i % width, Math.floor(i / width));
  }
  return Int32Array.from(pts);
}

/** `other` is the other drawing grown by the tolerance, so a line a pixel off for rounding is no disagreement. */
function tilesAgree(points: Int32Array, other: Uint8Array, wide: Uint8Array, width: number, height: number, dx: number, dy: number): boolean {
  const tiles: number[][] = Array.from({ length: TILES * TILES }, () => []);
  for (let i = 0; i < points.length; i += 2) {
    const t = Math.min(TILES - 1, Math.floor((points[i + 1] * TILES) / height)) * TILES + Math.min(TILES - 1, Math.floor((points[i] * TILES) / width));
    tiles[t].push(points[i], points[i + 1]);
  }
  let voting = 0;
  let against = 0;
  for (const list of tiles) {
    if (list.length / 2 < TILE_MIN_POINTS) continue;
    const pts = Int32Array.from(list);
    const at = (sx: number, sy: number) => matchAt(pts, other, width, height, sx, sy);
    const here = at(dx, dy);
    let best = { sx: dx, sy: dy, score: here };
    for (let sy = dy - 4; sy <= dy + 4; sy++) for (let sx = dx - 4; sx <= dx + 4; sx++) {
      const sc = at(sx, sy);
      if (sc > best.score) best = { sx, sy, score: sc };
    }
    if (best.score < 0.6) {
      // Lines that are close to the other drawing's lines everywhere but on none of them: the drawing is rotated or at
      // another scale. (Lines that are simply not there any more are changed lines: no vote.)
      if (matchAt(pts, wide, width, height, dx, dy) >= 0.85) {
        voting++;
        against++;
      }
      continue;
    }
    voting++;
    if (Math.max(Math.abs(best.sx - dx), Math.abs(best.sy - dy)) >= 1 && best.score - here >= 0.2) against++;
  }
  return against < Math.max(2, Math.ceil(voting * 0.2));
}

export function compareInk(a: InkImage, b: InkImage, options: CompareOptions = {}): CompareResult {
  if (a.width !== b.width || a.height !== b.height) throw new Error('compareInk needs two pictures of the same size');
  const { width, height } = a;
  const threshold = options.threshold ?? 48;
  const tolerance = options.tolerance ?? 1;
  const A = new Uint8Array(a.ink.length);
  const B = new Uint8Array(b.ink.length);
  let na = 0;
  let nb = 0;
  for (let i = 0; i < A.length; i++) {
    if (a.ink[i] > threshold) {
      A[i] = 1;
      na++;
    }
    if (b.ink[i] > threshold) {
      B[i] = 1;
      nb++;
    }
  }
  const fail = (reason: 'empty' | 'mismatch', dx = 0, dy = 0, matchA = 0, matchB = 0): CompareResult => ({
    aligned: false, reason, shift: { dx, dy }, matchA, matchB, removed: 0, added: 0, unchanged: 0, changedPercent: 0, rgba: null,
  });
  if (na < 20 || nb < 20) return fail('empty');

  // coarse shift on reduced pictures, then the best one within a few pixels of it on the full pictures
  const factor = Math.max(1, Math.ceil(Math.max(width, height) / 256));
  const coarse = phaseShift(reduce(A, width, height, factor), reduce(B, width, height, factor));
  const ptsA = samplePoints(A, width, height, 20000);
  const ptsB = samplePoints(B, width, height, 20000);
  const nearA = grow(A, width, height, tolerance);
  const nearB = grow(B, width, height, tolerance);
  let best = { dx: coarse.dx * factor, dy: coarse.dy * factor, score: -1 };
  const search = (cx: number, cy: number, radius: number) => {
    for (let dy = cy - radius; dy <= cy + radius; dy++) {
      for (let dx = cx - radius; dx <= cx + radius; dx++) {
        // B moved by (dx, dy) over A: A's lines must be on B's, and B's on A's (exact, so a shift of a pixel counts)
        const s = Math.min(matchAt(ptsA, B, width, height, dx, dy), matchAt(ptsB, A, width, height, -dx, -dy));
        if (s > best.score) best = { dx, dy, score: s };
      }
    }
  };
  search(best.dx, best.dy, factor + 1);
  // a zero shift is tried as well: the phase peak of nearly identical pictures can be a pixel off
  search(0, 0, 2);
  const { dx, dy } = best;
  const matchA = matchAt(ptsA, nearB, width, height, dx, dy);
  const matchB = matchAt(ptsB, nearA, width, height, -dx, -dy);
  if (Math.min(matchA, matchB) < MIN_MATCH) return fail('mismatch', dx, dy, matchA, matchB);
  // One shift for the whole sheet is not enough: a small rotation or a slightly different scale moves the lines by
  // a few pixels near the edges and nothing in the middle, and would show up as changes all over. Every tile with
  // lines must agree with the shift (a tile that is mostly changed lines does not vote).
  if (!tilesAgree(ptsA, nearB, grow(B, width, height, 5), width, height, dx, dy)) return fail('mismatch', dx, dy, matchA, matchB);

  const Bm = moved(B, width, height, dx, dy);
  const Bn = grow(Bm, width, height, tolerance);
  const An = nearA;
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
  let removed = 0;
  let added = 0;
  let unchanged = 0;
  const paint = (i: number, r: number, g: number, bl: number) => {
    rgba[4 * i] = r;
    rgba[4 * i + 1] = g;
    rgba[4 * i + 2] = bl;
  };
  const del = new Uint8Array(A.length);
  const add = new Uint8Array(A.length);
  for (let i = 0; i < A.length; i++) {
    if (A[i] && !Bn[i]) {
      del[i] = 1;
      removed++;
    } else if (Bm[i] && !An[i]) {
      add[i] = 1;
      added++;
    } else if (A[i] || Bm[i]) {
      unchanged++;
      paint(i, 185, 185, 185);
    }
  }
  // changes are drawn a little thicker than the lines so they stand out
  const delG = grow(del, width, height, 1);
  const addG = grow(add, width, height, 1);
  for (let i = 0; i < A.length; i++) {
    if (delG[i]) paint(i, 215, 40, 40);
    else if (addG[i]) paint(i, 25, 95, 215);
  }
  const all = removed + added + unchanged;
  return { aligned: true, shift: { dx, dy }, matchA, matchB, removed, added, unchanged, changedPercent: all ? Math.round((1000 * (removed + added)) / all) / 10 : 0, rgba };
}

/** One text of a drawing, placed in its picture (pixels). */
export interface PlacedText {
  s: string;
  x: number;
  y: number;
}

export interface TextChange {
  kind: 'changed' | 'removed' | 'added';
  from?: string;
  to?: string;
  /** Where, in picture A's pixels. */
  x: number;
  y: number;
}

/**
 * Texts that differ between the two drawings. B's texts are moved by the picture shift first; a text that is gone
 * and a new one close to where it stood count as one changed text.
 */
export function compareTexts(a: PlacedText[], b: PlacedText[], shift: { dx: number; dy: number }, near: number, max = 300): TextChange[] {
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
  const bs = b.map((t) => ({ s: norm(t.s), x: t.x + shift.dx, y: t.y + shift.dy, used: false }));
  const gone: { s: string; x: number; y: number }[] = [];
  for (const t of a) {
    const s = norm(t.s);
    if (!s) continue;
    // the same text in the same place: unchanged
    let k = -1;
    let bestD = Infinity;
    bs.forEach((o, i) => {
      if (o.used || o.s !== s) return;
      const d = Math.hypot(o.x - t.x, o.y - t.y);
      if (d < bestD) {
        bestD = d;
        k = i;
      }
    });
    if (k >= 0 && bestD <= near * 2) bs[k].used = true;
    else gone.push({ s, x: t.x, y: t.y });
  }
  const out: TextChange[] = [];
  for (const g of gone) {
    let k = -1;
    let bestD = near;
    bs.forEach((o, i) => {
      if (o.used) return;
      const d = Math.hypot(o.x - g.x, o.y - g.y);
      if (d < bestD) {
        bestD = d;
        k = i;
      }
    });
    if (k >= 0) {
      bs[k].used = true;
      out.push({ kind: 'changed', from: g.s, to: bs[k].s, x: g.x, y: g.y });
    } else out.push({ kind: 'removed', from: g.s, x: g.x, y: g.y });
  }
  for (const o of bs) if (!o.used && o.s) out.push({ kind: 'added', to: o.s, x: o.x - shift.dx, y: o.y - shift.dy });
  return out.slice(0, max);
}

/**
 * How much is drawn where, from a picture of a model on a transparent background (RGBA, as read from the renderer).
 * A drawing of lines on nothing: everything opaque is ink. A sheet with paper (a PDF page, a filled plan): the most
 * common colour is the paper and ink is what differs from it. Either way the result does not depend on the colours
 * a format happens to draw with (light lines made for a dark screen, dark lines on white paper).
 */
export function inkFromRgba(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): InkImage {
  const n = width * height;
  const ink = new Uint8Array(n);
  let opaque = 0;
  const hist = new Uint32Array(4096);
  for (let i = 0; i < n; i++) {
    if (rgba[4 * i + 3] > 128) {
      opaque++;
      hist[((rgba[4 * i] >> 4) << 8) | ((rgba[4 * i + 1] >> 4) << 4) | (rgba[4 * i + 2] >> 4)]++;
    }
  }
  if (opaque === 0) return { width, height, ink };
  let top = 0;
  for (let k = 1; k < 4096; k++) if (hist[k] > hist[top]) top = k;
  const paper = [((top >> 8) << 4) + 8, (((top >> 4) & 15) << 4) + 8, ((top & 15) << 4) + 8];
  const papered = hist[top] / n >= 0.35;
  for (let i = 0; i < n; i++) {
    const a = rgba[4 * i + 3];
    if (!papered) ink[i] = a;
    else if (a > 0) {
      const d = Math.max(Math.abs(rgba[4 * i] - paper[0]), Math.abs(rgba[4 * i + 1] - paper[1]), Math.abs(rgba[4 * i + 2] - paper[2]));
      ink[i] = Math.min(255, Math.round(Math.max(0, d - 12) * 1.5 * (a / 255))); // a little slack: the paper colour is a bin
    }
  }
  return { width, height, ink };
}
