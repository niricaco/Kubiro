/**
 * PDF.js writes typed text with the standard Helvetica font, which knows only Western European letters. Text with any
 * other letter (Hungarian ő and ű, Polish ł, Greek, Cyrillic ...) would be saved without an appearance, and most PDF
 * readers would show nothing in its place. Such texts are saved as a sharp picture with a transparent background.
 */

const FREETEXT = 3; // AnnotationEditorType of PDF.js
const STAMP = 13;
/** Pixels per point: 4 is 288 dpi, sharp in print. */
const SHARPNESS = 4;
const LINE_HEIGHT = 1.35; // the line spacing PDF.js uses for its own typed text

/** The letters of WinAnsiEncoding outside ASCII and Latin-1. */
const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
/** True when the standard font can write the whole text. */
export function standardFontCanWrite(text: string): boolean {
  for (const c of text) {
    const code = c.codePointAt(0)!;
    const known = c === '\n' || c === '\r' || (code >= 32 && code < 127) || (code >= 160 && code < 256) || WIN_ANSI_EXTRA.includes(c);
    if (!known) return false;
  }
  return true;
}

export interface SerializedEdit {
  annotationType?: number;
  id?: string | null;
  deleted?: boolean;
  pageIndex: number;
  popupRef?: string;
  value?: string;
  fontSize?: number;
  color?: ArrayLike<number>;
  rect?: number[];
  rotation?: number;
  [key: string]: unknown;
}

function drawText(e: SerializedEdit): ImageBitmap {
  const [x1, y1, x2, y2] = e.rect!;
  let w = Math.abs(x2 - x1);
  let h = Math.abs(y2 - y1);
  if ((e.rotation ?? 0) % 180 !== 0) [w, h] = [h, w];
  const canvas = new OffscreenCanvas(Math.max(1, Math.ceil(w * SHARPNESS)), Math.max(1, Math.ceil(h * SHARPNESS)));
  const ctx = canvas.getContext('2d')!;
  const size = e.fontSize! * SHARPNESS;
  ctx.font = `${size}px Helvetica, Arial, "Liberation Sans", sans-serif`;
  const [r, g, b] = Array.from(e.color ?? [0, 0, 0]);
  ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
  const lines = e.value!.split(/\r\n?|\n/);
  const widest = Math.max(1, ...lines.map((l) => ctx.measureText(l).width));
  const fit = Math.min(1, canvas.width / widest, canvas.height / (lines.length * LINE_HEIGHT * size));
  ctx.scale(fit, fit);
  lines.forEach((l, i) => ctx.fillText(l, 0, size * (1 + i * LINE_HEIGHT)));
  return canvas.transferToImageBitmap();
}

/** The edits as PDF.js should save them: texts the standard font cannot write become pictures in the same place. */
export function withTextPictures(
  edits: Map<string, SerializedEdit>,
  draw: (e: SerializedEdit) => ImageBitmap = drawText,
): { map: Map<string, SerializedEdit>; bitmaps: ImageBitmap[] } {
  const map = new Map<string, SerializedEdit>();
  const bitmaps: ImageBitmap[] = [];
  for (const [key, e] of edits) {
    if (e?.annotationType !== FREETEXT || e.deleted || !e.value || !e.rect || standardFontCanWrite(e.value)) {
      map.set(key, e);
      continue;
    }
    // a text that is already in the file is taken out, and the picture comes in its place
    if (e.id) map.set(key, { id: e.id, deleted: true, pageIndex: e.pageIndex, popupRef: e.popupRef ?? '' });
    const bitmap = draw(e);
    bitmaps.push(bitmap);
    map.set(`${key}_picture`, {
      annotationType: STAMP,
      pageIndex: e.pageIndex,
      rect: e.rect,
      rotation: e.rotation ?? 0,
      bitmapId: `text_${key}`,
      bitmap,
      isSvg: false,
      structTreeParentId: null,
      popupRef: '',
      ...(e.popup ? { popup: e.popup } : {}),
    });
  }
  return { map, bitmaps };
}
