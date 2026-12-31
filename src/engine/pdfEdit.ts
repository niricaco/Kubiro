import { unzlibSync } from 'fflate';

/**
 * Puts a new PDF together from pages of one or more PDFs: merge, reorder, delete, extract, rotate. Everything happens in
 * the browser. PDF.js copies the pages (with their fonts, links, form fields, bookmarks and annotations); it cannot turn
 * a page, so the turns are added to its result as a small incremental update (setRotations).
 */

/** One page of the new file: which source it comes from, which page of it (from 1), and how far it is turned. */
export interface PagePick {
  source: number;
  page: number;
  /** Added to the page's own rotation, clockwise: 0, 90, 180 or 270. */
  turn: number;
}

interface PdfPageLike {
  ref: { num: number; gen: number } | null;
  rotate: number;
}
interface PdfDocLike {
  numPages: number;
  getPage(n: number): Promise<PdfPageLike>;
  extractPages(infos: unknown[]): Promise<Uint8Array | null>;
}
export interface PdfjsLike {
  getDocument(p: { data: Uint8Array; verbosity: number }): { promise: Promise<unknown>; destroy(): Promise<void> };
}

/** What PDF.js expects: one entry per source with its pages in ascending order, and where each of them goes. */
export function extractionPlan(picks: PagePick[]): { source: number; includePages: number[]; pageIndices: number[] }[] {
  const bySource = new Map<number, { page: number; at: number }[]>();
  picks.forEach((p, at) => {
    const list = bySource.get(p.source) ?? [];
    list.push({ page: p.page - 1, at });
    bySource.set(p.source, list);
  });
  return [...bySource.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([source, list]) => {
      list.sort((a, b) => a.page - b.page);
      return { source, includePages: list.map((x) => x.page), pageIndices: list.map((x) => x.at) };
    });
}

/** Builds the new file. Throws when a source could not be read in full: a page never goes missing silently. */
export async function buildPdf(pdfjs: PdfjsLike, sources: Uint8Array[], picks: PagePick[]): Promise<Uint8Array> {
  if (picks.length === 0) throw new Error('No pages');
  const plan = extractionPlan(picks);
  const open = async <T>(data: Uint8Array, use: (doc: PdfDocLike) => Promise<T>): Promise<T> => {
    const task = pdfjs.getDocument({ data: data.slice(), verbosity: 0 });
    try {
      return await use((await task.promise) as PdfDocLike);
    } finally {
      await task.destroy();
    }
  };
  // the first source is the open document (null stands for it), the others travel as bytes
  const merged = await open(sources[plan[0].source], (doc) =>
    doc.extractPages(
      plan.map((p, i) => ({
        document: i === 0 ? null : sources[p.source].slice(),
        includePages: p.includePages,
        pageIndices: p.pageIndices,
      })),
    ),
  );
  if (!merged) throw new Error('The pages could not be copied');

  const pages = (data: Uint8Array) =>
    open(data, async (doc) => {
      const out: { num: number; rotate: number }[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const p = await doc.getPage(i);
        out.push({ num: p.ref?.num ?? -1, rotate: p.rotate });
      }
      return out;
    });
  const before = await pages(merged);
  if (before.length !== picks.length) throw new Error('Some pages could not be copied');
  const turns = new Map<number, number>();
  picks.forEach((p, i) => {
    if (p.turn % 360 !== 0) turns.set(before[i].num, (((before[i].rotate + p.turn) % 360) + 360) % 360);
  });
  if (turns.size === 0) return merged;
  const turned = setRotations(merged, turns);
  const after = await pages(turned);
  if (after.length !== before.length || after.some((p, i) => p.rotate !== (turns.get(before[i].num) ?? before[i].rotate)))
    throw new Error('The pages could not be turned');
  return turned;
}

const latin1 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
};
const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const indexOf = (b: Uint8Array, text: string, from: number) => {
  const t = bytes(text);
  for (let i = from; i <= b.length - t.length; i++) {
    let k = 0;
    while (k < t.length && b[i + k] === t[k]) k++;
    if (k === t.length) return i;
  }
  return -1;
};

/**
 * Appends an incremental update that sets /Rotate of the given page objects (object number -> degrees). Only for files
 * PDF.js has just written: their page objects stand uncompressed, with /Rotate right before /MediaBox, and the cross
 * reference is one stream.
 */
export function setRotations(pdf: Uint8Array, rotations: Map<number, number>): Uint8Array {
  const tail = latin1(pdf.subarray(Math.max(0, pdf.length - 64)));
  const start = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail)?.[1] ?? NaN);
  if (!Number.isFinite(start)) throw new Error('No cross reference');
  const streamAt = indexOf(pdf, 'stream\n', start);
  if (streamAt < 0) throw new Error('No cross reference stream');
  let dict = latin1(pdf.subarray(start, streamAt));
  // the file ID holds arbitrary bytes: taken out first, so that nothing in it is read as a key
  const str = String.raw`(?:\((?:\\[\s\S]|[^\\()])*\)|<[0-9A-Fa-f\s]*>)`;
  const id = new RegExp(String.raw`/ID\s*\[\s*${str}\s*${str}\s*\]`).exec(dict)?.[0] ?? '';
  if (id) dict = dict.replace(id, () => '');
  const nums = (key: string) =>
    (new RegExp(String.raw`/${key}\s*\[([\d\s]*)\]`).exec(dict)?.[1] ?? '').trim().split(/\s+/).filter(Boolean).map(Number);
  const refOf = (key: string) => new RegExp(String.raw`/${key}\s+\d+\s+\d+\s+R`).exec(dict)?.[0] ?? '';
  const size = Number(/\/Size\s+(\d+)/.exec(dict)?.[1]);
  const length = Number(/\/Length\s+(\d+)/.exec(dict)?.[1]);
  const w = nums('W');
  const root = refOf('Root');
  if (!size || !length || w.length !== 3 || !root) throw new Error('Unknown cross reference');
  const raw = pdf.subarray(streamAt + 7, streamAt + 7 + length);
  const table = /\/FlateDecode/.test(dict) ? unzlibSync(raw) : raw;
  const index = nums('Index');
  if (index.length === 0) index.push(0, size);

  const offsets = new Map<number, number>();
  let at = 0;
  const field = (n: number) => {
    let v = 0;
    for (let i = 0; i < n; i++) v = v * 256 + table[at++];
    return v;
  };
  for (let s = 0; s < index.length; s += 2)
    for (let n = index[s]; n < index[s] + index[s + 1]; n++) {
      const type = w[0] ? field(w[0]) : 1;
      const offset = field(w[1]);
      field(w[2]);
      if (type === 1 && rotations.has(n)) offsets.set(n, offset);
    }

  const parts: Uint8Array[] = [pdf];
  let total = pdf.length;
  const push = (b: Uint8Array) => {
    parts.push(b);
    total += b.length;
  };
  if (pdf[pdf.length - 1] !== 0x0a) push(bytes('\n'));
  const rows: [number, number][] = [];
  for (const [num, degrees] of [...rotations].sort((a, b) => a[0] - b[0])) {
    const from = offsets.get(num);
    const end = from === undefined ? -1 : indexOf(pdf, '\nendobj', from);
    if (from === undefined || end < 0) throw new Error('Page object not found');
    const text = latin1(pdf.subarray(from, end));
    const found = text.match(/ \/Rotate \d+ \/MediaBox /g);
    if (!text.startsWith(`${num} 0 obj`) || found?.length !== 1) throw new Error('Unknown page object');
    rows.push([num, total]);
    push(bytes(`${text.replace(found[0], ` /Rotate ${degrees} /MediaBox `)}\nendobj\n`));
  }
  // the new cross reference stream lists the changed pages and itself
  const xrefAt = total;
  rows.push([size, xrefAt]);
  const data = new Uint8Array(rows.length * 6);
  rows.forEach(([, offset], i) => {
    data[i * 6] = 1;
    new DataView(data.buffer).setUint32(i * 6 + 1, offset);
  });
  push(
    bytes(
      `${size} 0 obj\n<< /Type /XRef /Size ${size + 1} /Prev ${start} ${root} ${refOf('Info')} ${refOf('Encrypt')} ${id} ` +
        `/W [1 4 1] /Index [${rows.map(([n]) => `${n} 1`).join(' ')}] /Length ${data.length} >>\nstream\n`,
    ),
  );
  push(data);
  push(bytes(`\nendstream\nendobj\nstartxref\n${xrefAt}\n%%EOF\n`));
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** "Offer.pdf" + "merged" -> "Offer-merged.pdf" */
export const pdfNameWith = (fileName: string, suffix: string) => `${fileName.replace(/\.pdf$/i, '')}-${suffix}.pdf`;
