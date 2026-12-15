/**
 * Renders a PDF page the way a PDF viewer does (fills, text, images, clipping, colours, annotations) and cuts it into
 * texture-sized tiles. The vector lines stay on top for snapping and measuring; the picture guarantees that nothing the
 * page shows is missing, whatever the vector reader cannot express.
 */
export interface PicturePlacement {
  canvas: HTMLCanvasElement;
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
      tiles.push({ canvas: cv, quad: [map(sx, sy), map(sx + tw, sy), map(sx + tw, sy + th), map(sx, sy + th)] });
    }
  }
  big.width = 0;
  big.height = 0;
  big = null;
  onProgress?.(1);
  return { tiles, frame: [map(0, 0), map(W, 0), map(W, H), map(0, H)], pixelWidth: W, pixelHeight: H };
}
