import { detectScales, type ScaleCandidate, type ScaleText } from '../utils/scaleDetect';
import { yieldNow } from '../utils/yieldNow';
import type { CadEntityInfo, CadFileDiag, CadLayerResult, CadTextItem, CadWorkerResponse } from './cadWorker';

/** Result in the same shape the DWG worker delivers, so a PDF page goes through the common drawing pipeline. */
export type PdfDone = Extract<CadWorkerResponse, { type: 'done' }>;

/** insUnits value used for PDF pages: 1 unit = 1 PDF point (1/72 in) on paper. */
export const PDF_POINT_UNITS = 99;

interface PdfOps {
  setLineWidth: number; setGState?: number; save: number; restore: number; transform: number; constructPath: number;
  stroke: number; closeStroke: number; fill: number; eoFill: number; fillStroke: number; eoFillStroke: number;
  closeFillStroke: number; closeEOFillStroke: number;
  setStrokeRGBColor: number; setFillRGBColor: number;
  beginMarkedContent: number; beginMarkedContentProps: number; endMarkedContent: number;
  paintFormXObjectBegin: number; paintFormXObjectEnd: number;
}

/** The operators that paint an image, also in the merged forms PDF.js makes of many small ones. */
export function imageOperators(ops: object): Set<number> {
  const names = [
    'paintImageXObject', 'paintInlineImageXObject', 'paintImageMaskXObject', 'paintImageXObjectRepeat',
    'paintInlineImageXObjectGroup', 'paintImageMaskXObjectGroup', 'paintImageMaskXObjectRepeat', 'paintSolidColorImageMask',
  ];
  return new Set(names.map((n) => (ops as Record<string, number | undefined>)[n]).filter((n): n is number => n !== undefined));
}

type Mat = [number, number, number, number, number, number];
const mulM = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

// Plans whose text is drawn as outlines (every letter a filled path) run to a million paths and more: the old limits
// (600 000 paths) cut such a page off part-way through, so everything painted last (title block, legend) was lost.
const MAX_SEGMENTS = 6_000_000;
const MAX_ENTITIES = 2_000_000;
/** Stroke width (PDF points) from which a stroke is drawn as parallel lines. */
const THICK_PT = 1.2;

/** Growable typed array: millions of segments as plain number arrays cost several times the memory. */
class Grow<T extends Float32Array | Uint32Array | Uint8Array> {
  data: T;
  length = 0;
  constructor(private make: (n: number) => T, cap = 4096) {
    this.data = make(cap);
  }
  push(...v: number[]) {
    if (this.length + v.length > this.data.length) {
      const next = this.make(Math.max(this.data.length * 2, this.length + v.length));
      next.set(this.data.subarray(0, this.length));
      this.data = next;
    }
    for (let i = 0; i < v.length; i++) this.data[this.length + i] = v[i];
    this.length += v.length;
  }
  push6(a: number, b: number, c: number, d: number, e: number, f: number) {
    if (this.length + 6 > this.data.length) {
      const next = this.make(this.data.length * 2);
      next.set(this.data.subarray(0, this.length));
      this.data = next;
    }
    const x = this.data;
    const i = this.length;
    x[i] = a; x[i + 1] = b; x[i + 2] = c; x[i + 3] = d; x[i + 4] = e; x[i + 5] = f;
    this.length += 6;
  }
  take(): T {
    return this.data.slice(0, this.length) as T;
  }
}
const hexRgb = (h: unknown): [number, number, number] | null => {
  if (typeof h !== 'string' || !/^#[0-9a-f]{6}$/i.test(h)) return null;
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
};
/**
 * Black or very dark strokes vanish on the dark background: lift them like the DWG path does. Applied by the caller
 * only when the page is not shown as a picture; with the picture underneath the lines keep their real colours.
 */
export function liftDarkColours(layers: { colors: Float32Array | Uint8Array }[]): void {
  for (const l of layers) {
    const c = l.colors;
    const k = c instanceof Uint8Array ? 1 : 255; // bytes or 0..1 floats
    for (let i = 0; i + 2 < c.length; i += 3) {
      const lum = 0.299 * c[i] * k + 0.587 * c[i + 1] * k + 0.114 * c[i + 2] * k;
      if (lum < 70) {
        c[i] = c[i + 1] = c[i + 2] = 225 / k;
      }
    }
  }
}

const hexCache = new Map<number, string>();
const hexOf = (rgb: [number, number, number]): string => {
  const key = (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
  let h = hexCache.get(key);
  if (!h) {
    h = `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    hexCache.set(key, h);
  }
  return h;
};

interface Buf { pos: Grow<Float32Array>; col: Grow<Uint8Array>; ent: Grow<Uint32Array>; texts: CadTextItem[] }

/**
 * Extracts the vector content of one PDF page (paths, text, optional-content layers) as drawing geometry.
 * `page` and `optionalContent` come from pdf.js; geometry is in PDF points, y up, like a CAD drawing.
 */
export async function extractPdfPage(
  page: {
    getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>;
    getTextContent(): Promise<{ items: unknown[] }>;
  },
  OPS: PdfOps,
  optionalContent: { getGroup(id: string): { name?: string } | null; isVisible?(g: unknown): boolean } | null,
  isGroupVisible: (id: string) => boolean,
  /** The page's /Rotate (degrees, clockwise): the drawing is shown the way a PDF viewer shows it. */
  rotation = 0
): Promise<{ done: PdfDone; imageCount: number; scales: ScaleCandidate[] }> {
  const ol = await page.getOperatorList();
  const layers = new Map<string, Buf>();
  const entities: CadEntityInfo[] = [];
  let segs = 0;
  let truncated = false;
  let imageCount = 0;
  const bufOf = (name: string): Buf => {
    let b = layers.get(name);
    if (!b) {
      b = { pos: new Grow((n) => new Float32Array(n)), col: new Grow((n) => new Uint8Array(n)), ent: new Grow((n) => new Uint32Array(n)), texts: [] };
      layers.set(name, b);
    }
    return b;
  };

  const rad = (((Math.round(rotation / 90) * 90) % 360) * Math.PI) / 180;
  const rc = Math.round(Math.cos(rad));
  const rs = Math.round(Math.sin(rad));
  const pageRot: Mat = [rc, -rs, rs, rc, 0, 0]; // clockwise page rotation in y-up space
  let ctm: Mat = pageRot;
  let lineWidth = 1; // in the user space of the current matrix
  // graphics state saved by q / restored by Q: matrix, line width and colours (PDF 8.4.2)
  const stack: { ctm: Mat; lineWidth: number; stroke: [number, number, number]; fillC: [number, number, number] }[] = [];
  let stroke: [number, number, number] = [0, 0, 0];
  let fillC: [number, number, number] = [0, 0, 0];
  const mc: ({ name: string; hidden: boolean } | null)[] = [];
  const currentLayer = () => {
    for (let i = mc.length - 1; i >= 0; i--) if (mc[i]) return mc[i]!;
    return { name: 'PDF', hidden: false };
  };

  const paint = new Set([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const fills = new Set([OPS.fill, OPS.eoFill]);
  const images = imageOperators(OPS);
  const closeOps = new Set([OPS.closeStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);

  for (let i = 0; i < ol.fnArray.length; i++) {
    // a page with a million operators must not freeze the interface: hand the thread back now and then
    if (i > 0 && i % 40_000 === 0) await yieldNow();
    const fn = ol.fnArray[i];
    const args = ol.argsArray[i] as unknown[] | null;
    if (fn === OPS.setLineWidth && args) lineWidth = Number(args[0]) || 0;
    else if (fn === OPS.setGState && args && Array.isArray(args[0])) {
      // an ExtGState can carry the line width too: [['LW', 2], ...]
      for (const kv of args[0] as unknown[]) if (Array.isArray(kv) && kv[0] === 'LW') lineWidth = Number(kv[1]) || 0;
    } else if (fn === OPS.save) stack.push({ ctm, lineWidth, stroke, fillC });
    else if (fn === OPS.restore) {
      const g = stack.pop();
      if (g) ({ ctm, lineWidth, stroke, fillC } = g);
    }
    else if (fn === OPS.transform && args) ctm = mulM(ctm, args as unknown as Mat);
    else if (fn === OPS.paintFormXObjectBegin && args) {
      stack.push({ ctm, lineWidth, stroke, fillC });
      if (Array.isArray(args[0])) ctm = mulM(ctm, args[0] as Mat);
    } else if (fn === OPS.paintFormXObjectEnd) {
      const g = stack.pop();
      if (g) ({ ctm, lineWidth, stroke, fillC } = g);
    }
    else if (fn === OPS.setStrokeRGBColor && args) stroke = hexRgb(args[0]) ?? stroke;
    else if (fn === OPS.setFillRGBColor && args) fillC = hexRgb(args[0]) ?? fillC;
    else if (fn === OPS.beginMarkedContentProps && args) {
      const prop = args[1] as { type?: string; id?: string } | undefined;
      if (args[0] === 'OC' && prop && prop.type === 'OCG' && prop.id) {
        const g = optionalContent?.getGroup(prop.id);
        mc.push({ name: g?.name || `Layer ${prop.id}`, hidden: !isGroupVisible(prop.id) });
      } else mc.push(null);
    } else if (fn === OPS.beginMarkedContent) mc.push(null);
    else if (fn === OPS.endMarkedContent) mc.pop();
    else if (images.has(fn)) imageCount++;
    else if (fn === OPS.constructPath && args) {
      const paintOp = args[0] as number;
      const data = (args[1] as ArrayLike<number>[])[0];
      if (!data || !paint.has(paintOp)) continue;
      const layer = currentLayer();
      if (layer.hidden) continue;
      const isFill = fills.has(paintOp);
      const rgb = isFill ? fillC : stroke;
      const buf = bufOf(layer.name);
      const ent = entities.length;
      if (ent >= MAX_ENTITIES) {
        truncated = true;
        continue;
      }
      let len = 0;
      let startX = 0;
      let startY = 0;
      let cx = 0;
      let cy = 0;
      let n = 0;
      // Thick strokes (pipes, frames) would shrink to hairlines: they are drawn as a few parallel lines.
      const widthPt = isFill ? 0 : lineWidth * Math.sqrt(Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]));
      const half = widthPt >= THICK_PT ? widthPt / 2 : 0;
      const pt = (x: number, y: number): [number, number] => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]];
      const seg = (x0: number, y0: number, x1: number, y1: number) => {
        if (segs >= MAX_SEGMENTS) {
          truncated = true;
          return;
        }
        if (!Number.isFinite(x0 + y0 + x1 + y1)) return;
        buf.pos.push6(x0, 0, -y0, x1, 0, -y1);
        buf.col.push6(rgb[0], rgb[1], rgb[2], rgb[0], rgb[1], rgb[2]);
        buf.ent.push(ent);
        if (half > 0) {
          const dl = Math.hypot(x1 - x0, y1 - y0);
          if (dl > 1e-9) {
            const nx = (-(y1 - y0) / dl) * half;
            const ny = ((x1 - x0) / dl) * half;
            for (const f of [1, -1, 0.5, -0.5]) {
              if (f !== 1 && f !== -1 && half < 1.2) continue; // only the widest strokes get the inner pair
              buf.pos.push6(x0 + nx * f, 0, -(y0 + ny * f), x1 + nx * f, 0, -(y1 + ny * f));
              buf.col.push6(rgb[0], rgb[1], rgb[2], rgb[0], rgb[1], rgb[2]);
              buf.ent.push(ent);
              segs++; // the extra lines count against the segment limit, so the memory cap holds
            }
          }
        }
        len += Math.hypot(x1 - x0, y1 - y0);
        segs++;
        n++;
      };
      let k = 0;
      const d = data as unknown as ArrayLike<number>;
      const total = (d as { length?: number }).length ?? Object.keys(d).length;
      while (k < total) {
        const op = d[k++];
        if (op === 0) {
          const [x, y] = pt(d[k++], d[k++]);
          startX = cx = x;
          startY = cy = y;
        } else if (op === 1) {
          const [x, y] = pt(d[k++], d[k++]);
          seg(cx, cy, x, y);
          cx = x;
          cy = y;
        } else if (op === 2) {
          const [x1, y1] = pt(d[k++], d[k++]);
          const [x2, y2] = pt(d[k++], d[k++]);
          const [x3, y3] = pt(d[k++], d[k++]);
          let px = cx;
          let py = cy;
          for (let s = 1; s <= 8; s++) {
            const t = s / 8;
            const u = 1 - t;
            const x = u * u * u * cx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
            const y = u * u * u * cy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
            seg(px, py, x, y);
            px = x;
            py = y;
          }
          cx = x3;
          cy = y3;
        } else if (op === 3) {
          const [x1, y1] = pt(d[k++], d[k++]);
          const [x2, y2] = pt(d[k++], d[k++]);
          let px = cx;
          let py = cy;
          for (let s = 1; s <= 6; s++) {
            const t = s / 6;
            const u = 1 - t;
            const x = u * u * cx + 2 * u * t * x1 + t * t * x2;
            const y = u * u * cy + 2 * u * t * y1 + t * t * y2;
            seg(px, py, x, y);
            px = x;
            py = y;
          }
          cx = x2;
          cy = y2;
        } else if (op === 4) {
          if (Math.hypot(cx - startX, cy - startY) > 1e-9) seg(cx, cy, startX, startY);
          cx = startX;
          cy = startY;
        } else break;
      }
      if (closeOps.has(paintOp) && Math.hypot(cx - startX, cy - startY) > 1e-9) seg(cx, cy, startX, startY);
      if (n > 0) entities.push({ t: isFill ? 'FILL' : 'PATH', l: layer.name, c: hexOf(rgb), len, n });
      else {
        // nothing was drawn: remove the empty entity slot again
        for (const b of layers.values()) while (b.ent.length && b.ent.data[b.ent.length - 1] === ent) b.ent.length--;
      }
    }
  }

  // Text
  const tc = await page.getTextContent();
  let textCount = 0;
  const scaleTexts: ScaleText[] = [];
  for (const it of tc.items as { str?: string; transform?: number[]; height?: number; width?: number }[]) {
    if (!it.str || !it.str.trim() || !it.transform) continue;
    const [a, b, c, dd, e, f] = mulM(pageRot, it.transform as Mat);
    if (!Number.isFinite(a + b + c + dd + e + f)) continue;
    const ent = entities.length;
    if (ent >= MAX_ENTITIES) break;
    entities.push({ t: 'TEXT', l: 'Text', txt: it.str, pos: [e, f, 0] });
    bufOf('Text').texts.push({
      s: it.str,
      o: [e, 0, -f],
      // the transform scales by the font size (an em); CAD text height is the cap height, about 0.72 em
      x: [a * 0.72, 0, -b * 0.72],
      y: [c * 0.72, 0, -dd * 0.72],
      w: it.width && it.width > 0 ? it.width : undefined,
      ha: 0,
      rgb: [225, 225, 225],
      e: ent,
    });
    textCount++;
    if (scaleTexts.length < 20000) scaleTexts.push({ str: it.str, x: e, y: f, h: Math.hypot(c, dd) });
  }
  // the printed scale, if the page has text that says it (the title block corner is found relative to the text's own extent)
  let scales: ScaleCandidate[] = [];
  if (scaleTexts.length > 0) {
    const minX = Math.min(...scaleTexts.map((i) => i.x)), maxX = Math.max(...scaleTexts.map((i) => i.x));
    const minY = Math.min(...scaleTexts.map((i) => i.y)), maxY = Math.max(...scaleTexts.map((i) => i.y));
    scales = detectScales(scaleTexts.map((i) => ({ ...i, x: i.x - minX, y: i.y - minY })), maxX - minX, maxY - minY);
  }

  const out: CadLayerResult[] = [];
  for (const [name, b] of layers) {
    if (b.pos.length === 0 && b.texts.length === 0) continue;
    out.push({ name, positions: b.pos.take(), colors: b.col.take(), texts: b.texts, ent: b.ent.take() });
  }
  const typeCounts: Record<string, number> = {};
  for (const e of entities) typeCounts[e.t] = (typeCounts[e.t] ?? 0) + 1;
  const diag: CadFileDiag = {
    typeCounts, segmentsByType: { PATH: segs }, insertCount: 0, blockCount: 0, blockEntityTotal: 0, paperSpaceEntities: 0,
    layerCount: out.length, hiddenLayerCount: 0, textItems: textCount, pointCount: 0, header: {},
  };
  return {
    done: { type: 'done', layers: out, entities, insUnits: PDF_POINT_UNITS, entityCount: entities.length, skipped: {}, truncated, diag },
    imageCount,
    scales,
  };
}
