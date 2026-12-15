/**
 * Renders a PDF page the way a PDF viewer does (fills, text, images, clipping, colours, annotations) and cuts it into
 * texture-sized tiles. The vector lines stay on top for snapping and measuring; the picture guarantees that nothing the
 * page shows is missing, whatever the vector reader cannot express.
 */
export interface PicturePlacement {
  /** null: a blank white tile (margin), drawn as a plain white quad without a texture. */
  canvas: HTMLCanvasElement | null;
  /** Corners in drawing units (x, z): top-left, top-right, bottom-right, bottom-left. */
  quad: [number, number][];
}

export interface PagePicture {
  tiles: PicturePlacement[];
  /** Page outline in drawing units (x, z), clockwise from the top-left, for the frame line of the picture layer. */
  frame: [number, number][];
  pixelWidth: number;
  pixelHeight: number;
}

const TILE = 2048;
const BLANK_CHECK = 256;

/**
 * Longest side of the page picture in pixels. Weak machines (little memory) get a smaller picture: 8192 x 5800 px is
 * about 190 MB while it is cut into tiles, and the tiles take as much again as textures.
 */
export function pictureMaxSide(coarsePointer: boolean, deviceMemoryGb?: number): number {
  if (coarsePointer) return 3000;
  if (deviceMemoryGb !== undefined && deviceMemoryGb > 0) {
    if (deviceMemoryGb <= 2) return 3072;
    if (deviceMemoryGb <= 4) return 4096;
    if (deviceMemoryGb <= 6) return 6144;
  }
  return 8192;
}

/**
 * True when a tile holds nothing but white paper (a margin): it needs no texture at all. Checked on a 256 px copy
 * (8 x 8 pixels averaged): a single dark pixel still shows (about 251), where a 48 px copy averaged it away.
 */
function isBlank(cv: HTMLCanvasElement): boolean {
  const s = document.createElement('canvas');
  s.width = BLANK_CHECK;
  s.height = BLANK_CHECK;
  const c = s.getContext('2d', { willReadFrequently: true });
  if (!c) return false;
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = 'high';
  c.drawImage(cv, 0, 0, BLANK_CHECK, BLANK_CHECK);
  const d = c.getImageData(0, 0, BLANK_CHECK, BLANK_CHECK).data;
  for (let i = 0; i < d.length; i += 4) if (d[i] < 254 || d[i + 1] < 254 || d[i + 2] < 254 || d[i + 3] < 254) return false;
  return true;
}

interface ViewportLike {
  width: number;
  height: number;
  convertToViewportPoint(x: number, y: number): [number, number];
}

/**
 * `pageRot` is the same clockwise rotation extractPdfPage applies (y-up). A page point (x, y) lands on the drawing at
 * [rot * (x, y)] with z = -y; the picture is placed by fitting pixel -> drawing coordinates from three page points.
 */
export async function renderPagePicture(
  page: {
    getViewport(o: { scale: number }): ViewportLike;
    render(o: unknown): { promise: Promise<void> };
    view: number[];
  },
  rotation: number,
  maxSide: number,
  annotationMode: number,
  onProgress?: (f: number) => void,
  maxPixels = Infinity,
): Promise<PagePicture | null> {
  if (typeof document === 'undefined') return null;
  const base = page.getViewport({ scale: 1 });
  const longest = Math.max(base.width, base.height, 1);
  // no lower limit of 1: a very large sheet is drawn smaller instead of failing on the canvas size limit
  const area = Math.max(1, base.width * base.height);
  const scale = Math.min(4, maxSide / longest, Math.sqrt(maxPixels / area));
  const vp = page.getViewport({ scale });
  const W = Math.ceil(vp.width);
  const H = Math.ceil(vp.height);
  let big: HTMLCanvasElement | null = document.createElement('canvas');
  big.width = W;
  big.height = H;
  const ctx = big.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  onProgress?.(0.1);
  await page.render({ canvas: big, canvasContext: ctx, viewport: vp, annotationMode, background: 'rgb(255,255,255)' }).promise;
  onProgress?.(0.8);

  // pixel -> drawing: fit from three page points
  const rad = (((Math.round(rotation / 90) * 90) % 360) * Math.PI) / 180;
  const rc = Math.round(Math.cos(rad));
  const rs = Math.round(Math.sin(rad));
  const toDrawing = (x: number, y: number): [number, number] => [rc * x + rs * y, -(-rs * x + rc * y)];
  const [x0, y0, x1, y1] = page.view;
  const pts: [number, number][] = [
    [x0, y0],
    [x1, y0],
    [x0, y1],
  ];
  const px = pts.map(([x, y]) => vp.convertToViewportPoint(x, y));
  const dr = pts.map(([x, y]) => toDrawing(x, y));
  // affine: drawing = A * pixel + t, solved from the three correspondences
  const dpx1 = px[1][0] - px[0][0], dpy1 = px[1][1] - px[0][1];
  const dpx2 = px[2][0] - px[0][0], dpy2 = px[2][1] - px[0][1];
  const det = dpx1 * dpy2 - dpx2 * dpy1;
  if (Math.abs(det) < 1e-9) return null;
  const solve = (k: 0 | 1) => {
    const d1 = dr[1][k] - dr[0][k];
    const d2 = dr[2][k] - dr[0][k];
    const a = (d1 * dpy2 - d2 * dpy1) / det;
    const b = (dpx1 * d2 - dpx2 * d1) / det;
    const c = dr[0][k] - a * px[0][0] - b * px[0][1];
    return { a, b, c };
  };
  const fx = solve(0);
  const fz = solve(1);
  const map = (X: number, Y: number): [number, number] => [fx.a * X + fx.b * Y + fx.c, fz.a * X + fz.b * Y + fz.c];

  const tiles: PicturePlacement[] = [];
  const cols = Math.ceil(W / TILE);
  const rows = Math.ceil(H / TILE);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const sx = c * TILE;
      const sy = r * TILE;
      const tw = Math.min(TILE, W - sx);
      const th = Math.min(TILE, H - sy);
      const cv = document.createElement('canvas');
      cv.width = tw;
      cv.height = th;
      cv.getContext('2d')!.drawImage(big, sx, sy, tw, th, 0, 0, tw, th);
      if (isBlank(cv)) {
        cv.width = 0; // white margin: a plain white quad, no texture memory
        tiles.push({ canvas: null, quad: [map(sx, sy), map(sx + tw, sy), map(sx + tw, sy + th), map(sx, sy + th)] });
        continue;
      }
      tiles.push({ canvas: cv, quad: [map(sx, sy), map(sx + tw, sy), map(sx + tw, sy + th), map(sx, sy + th)] });
    }
  }
  big.width = 0;
  big.height = 0;
  big = null;
  onProgress?.(1);
  return { tiles, frame: [map(0, 0), map(W, 0), map(W, H), map(0, H)], pixelWidth: W, pixelHeight: H };
}
