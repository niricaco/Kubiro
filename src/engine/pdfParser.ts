import { recallPdfScale, rememberPdfScale } from "../utils/pdfScaleMemory";
import * as THREE from "three";
import type { LoadedIfcModel } from "../types/bim";
import type { Language } from "../i18n/LanguageContext";
import { parseCadFile } from "./cadParser";
import { extractPdfPage, imageOperators } from "./pdfExtract";
import { pictureMaxSide, renderPagePicture, type PicturePlacement } from "./pdfPicture";
import type { CadLayerResult } from "./cadWorker";
import { readOperators, type PageOperators } from "./pdfOperators";
import type { PDFPageProxy } from "pdfjs-dist";
// pdf.js (Apache-2.0) is loaded on first use; its worker is a separate hashed file.
import { withNestingGuard } from "./pdfDepth";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

export const MAX_PDF_PAGES = 20;
const PICTURE_LAYER = "Original picture";
/** Pixels of all page pictures of one file together (4 bytes each, kept for re-scaling): ~256 MB desktop, ~36 MB phone. */
const PICTURE_BUDGET = 64_000_000;
const PICTURE_BUDGET_COARSE = 9_000_000;
/** A sheet is never drawn below this (about 1700 x 1200 px), even in a long set. */
const MIN_PICTURE_PIXELS = 2_000_000;
/** Phones keep fewer pages and smaller scans (memory). */
const coarse = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(pointer: coarse)").matches;
/** Assumed printed scale 1:N until the user sets or calibrates it (a typical building plan). */
const DEFAULT_SCALE = 50;

/** Loads pdf.js with its worker configured (shared by the drawing importer and the document panel). */
export async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  return withNestingGuard(pdfjs);
}

/** The document's Title metadata, or null when there is none. */
export async function pdfTitle(buffer: Uint8Array): Promise<string | null> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: buffer.slice(), verbosity: 0 });
  try {
    const doc = await task.promise;
    const meta = await doc.getMetadata();
    const title = (meta.info as { Title?: unknown } | undefined)?.Title;
    return typeof title === 'string' && title.trim() ? title.trim() : null;
  } catch {
    return null;
  } finally {
    await task.destroy();
  }
}

/** What the first pages of a PDF hold (the first two are enough to tell a document from a drawing). */
export interface PdfPageStats {
  paths: number;
  texts: number;
  images: number;
  /** Size as shown, in points. */
  width: number;
  height: number;
}

/** A standing office sheet (A4, Letter or smaller): letters, reports and forms, hardly ever a plan. */
const isOfficeSheet = (p: PdfPageStats) => p.height > p.width && p.width <= 630 && p.height <= 1010;

/**
 * Text document (specification, report, letter, scanned paper) or drawing? A document has plenty of text and few vector
 * paths compared with it; on a standing office sheet a few lines of text, or a scan without any vectors, are enough.
 * Anything unclear counts as a drawing; one click in the document panel or the Files tab changes the choice.
 */
export function kindOfPdf(pages: PdfPageStats[]): "document" | "drawing" {
  const sum = (key: "paths" | "texts" | "images") => pages.reduce((n, p) => n + p[key], 0);
  const paths = sum("paths");
  const texts = sum("texts");
  if (texts >= 30 && paths <= texts * 1.5) return "document";
  if (pages.length === 0 || !pages.every(isOfficeSheet)) return "drawing";
  if (texts >= 3 && paths <= texts) return "document";
  return sum("images") > 0 && paths <= 5 ? "document" : "drawing";
}

/** What one page says: its drawing operators and its text. */
interface PageContent {
  ops: PageOperators;
  text: Awaited<ReturnType<PDFPageProxy["getTextContent"]>>;
}

/** A PDF that has been read to decide its kind; the drawing importer goes on with it instead of reading it again. */
export interface OpenedPdf {
  kind: "document" | "drawing";
  task: PdfTask;
  /** The pages read so far, by number; the importer takes each one out as it uses it. */
  pages: Map<number, PageContent>;
}
type PdfTask = ReturnType<Awaited<ReturnType<typeof loadPdfjs>>["getDocument"]>;

/**
 * Opens a PDF and decides its kind. For a drawing the open file is handed on (the caller passes it to parsePdfFile,
 * which closes it): reading a dense page is most of the opening time, and PDF.js keeps what it has read.
 */
export async function openPdf(buffer: Uint8Array): Promise<OpenedPdf> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: buffer.slice(), verbosity: 0 });
  const read: OpenedPdf["pages"] = new Map();
  try {
    const doc = await task.promise;
    const pages: PdfPageStats[] = [];
    const images = imageOperators(pdfjs.OPS);
    for (let p = 1; p <= Math.min(2, doc.numPages); p++) {
      const page = await doc.getPage(p);
      const ops = await readOperators(page);
      const view = page.getViewport({ scale: 1 });
      const stats: PdfPageStats = { paths: 0, texts: 0, images: 0, width: view.width, height: view.height };
      for (const fn of ops.fnArray) {
        if (fn === pdfjs.OPS.constructPath) stats.paths++;
        else if (images.has(fn)) stats.images++;
      }
      const text = await page.getTextContent();
      stats.texts = text.items.length;
      read.set(p, { ops, text });
      pages.push(stats);
    }
    const kind = kindOfPdf(pages);
    if (kind === "document") {
      read.clear();
      await task.destroy();
    }
    return { kind, task, pages: read };
  } catch {
    return { kind: "drawing", task, pages: read }; // the importer says what is wrong with the file
  }
}

export interface PdfModelResult {
  model: LoadedIfcModel;
  modelOffset: THREE.Vector3;
  notice?: string;
}

/**
 * Opens a PDF as drawings: one model per page (the first visible). Vector paths become snappable, measurable lines,
 * optional-content layers become layers, text stays text. A scanned page (an image and almost no vectors) is shown as
 * the picture. Paper size is the default scale (1:1); the scale can be changed per page afterwards.
 */
export async function parsePdfFile(
  buffer: Uint8Array,
  fileName: string,
  modelIndex: number,
  sharedOffset: THREE.Vector3 | null,
  alignToSharedOrigin: boolean,
  lang: Language = "en",
  onProgress?: (percent: number) => void,
  opened?: OpenedPdf,
): Promise<PdfModelResult[]> {
  const pdfjs = await loadPdfjs();
  const task = opened?.task ?? pdfjs.getDocument({ data: buffer.slice(), verbosity: 0 });
  try {
    const doc = await task.promise;
    const ocg = await doc.getOptionalContentConfig();
    const pages = Math.min(doc.numPages, coarse() ? 8 : MAX_PDF_PAGES);
    const results: PdfModelResult[] = [];
    // The page pictures stay in memory (and on the GPU once shown): one pixel budget for the whole file, so a 20-sheet
    // set does not take gigabytes. One sheet still gets the full size; more sheets share the budget.
    let picturePixelsLeft = coarse() ? PICTURE_BUDGET_COARSE : PICTURE_BUDGET;

    for (let p = 1; p <= pages; p++) {
      onProgress?.(10 + Math.round((80 * (p - 1)) / pages));
      const page = await doc.getPage(p);
      const view = page.getViewport({ scale: 1 });
      // read once: the lines come from the same operator list the picture below is painted from
      const content = opened?.pages.get(p);
      opened?.pages.delete(p);
      const { done, imageCount, scales } = await extractPdfPage(
        {
          getOperatorList: async () => content?.ops ?? (await readOperators(page)),
          getTextContent: async () => content?.text ?? (await page.getTextContent()),
        },
        pdfjs.OPS as never,
        ocg as never,
        (id) => ocg.isVisible({ type: "OCG", id } as never),
        ((page as unknown as { rotate?: number }).rotate ?? 0) as number,
      );
      const segs = done.layers.reduce((n, l) => n + l.positions.length / 6, 0);
      let image:
        | {
            canvas: HTMLCanvasElement;
            layer: string;
            width: number;
            height: number;
          }
        | undefined;
      if (segs < 30 && imageCount > 0) {
        // scanned page: render it as a picture and frame it with a border line
        const scale = coarse()
          ? Math.min(1.5, 1600 / Math.max(view.width, 1))
          : Math.min(3, 2600 / Math.max(view.width, 1));
        const vp = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);
        await page.render({
          canvas,
          canvasContext: canvas.getContext("2d")!,
          viewport: vp,
        } as never).promise;
        const w = view.width;
        const h = view.height;
        const border: CadLayerResult = {
          name: "Scan",
          positions: Float32Array.from([
            0,
            0,
            0,
            w,
            0,
            0,
            w,
            0,
            0,
            w,
            0,
            -h,
            w,
            0,
            -h,
            0,
            0,
            -h,
            0,
            0,
            -h,
            0,
            0,
            0,
          ]),
          colors: new Float32Array(24).fill(0.55),
          texts: [],
          ent: new Uint32Array(4).fill(done.entities.length),
        };
        done.layers.push(border);
        done.entities.push({ t: "IMAGE", l: "Scan", n: 4 });
        done.entityCount = done.entities.length;
        image = { canvas, layer: "Scan", width: w, height: h };
      } else if (segs === 0 && done.diag.textItems === 0 && imageCount === 0) {
        continue; // empty page
      }
      let picture: { layer: string; tiles: PicturePlacement[] } | undefined;
      let pictureFrame: [number, number][] | undefined;
      let pictureFailed = false;
      if (!image) {
        // The page as a PDF viewer draws it (fills, text, images, clipping, colours) goes under the vector lines, so
        // nothing the page shows can be missing; the lines stay for snapping and measuring.
        try {
          const pic = await renderPagePicture(
            page as never,
            ((page as unknown as { rotate?: number }).rotate ?? 0) as number,
            pictureMaxSide(coarse(), (navigator as unknown as { deviceMemory?: number }).deviceMemory),
            pdfjs.AnnotationMode.ENABLE,
            (f) => onProgress?.(10 + Math.round((80 * (p - 1 + f)) / pages)),
            Math.max(MIN_PICTURE_PIXELS, picturePixelsLeft / (pages - p + 1)),
          );
          if (pic) picturePixelsLeft = Math.max(0, picturePixelsLeft - pic.pixelWidth * pic.pixelHeight);
          if (pic) {
            const [a, b, c, d] = pic.frame;
            const seg = (u: [number, number], v: [number, number]) => [u[0], 0, u[1], v[0], 0, v[1]];
            const frame = Float32Array.from([...seg(a, b), ...seg(b, c), ...seg(c, d), ...seg(d, a)]);
            done.layers.unshift({
              name: PICTURE_LAYER,
              positions: frame,
              colors: new Float32Array(24).fill(0.55),
              texts: [],
              ent: new Uint32Array(4).fill(done.entities.length),
            });
            done.entities.push({ t: "IMAGE", l: PICTURE_LAYER, n: 4 });
            done.entityCount = done.entities.length;
            picture = { layer: PICTURE_LAYER, tiles: pic.tiles };
            pictureFrame = pic.frame;
          }
        } catch {
          pictureFailed = true; // very large page or no canvas: the vector view alone is shown
        }
        // without a picture the colours follow the viewport background (cadParser, autoContrast)
      }
      // the page's operator list is released after each use (hundreds of MB for a plan with outlined text)
      (page as unknown as { cleanup?: () => void }).cleanup?.();
      const name = doc.numPages > 1 ? `${fileName} · p.${p}` : fileName;
      const build = (ratio: number, modelId?: string) =>
        parseCadFile(
          buffer,
          name,
          modelIndex,
          sharedOffset,
          alignToSharedOrigin,
          lang,
          undefined,
          {
            prebuilt: done,
            scaleRatio: ratio,
            modelId,
            image,
            picture,
            autoContrast: !image,
            rescale: undefined,
          },
        );
      const remembered = recallPdfScale(name, buffer.byteLength);
      const first = await parseCadFile(
        buffer,
        name,
        modelIndex,
        sharedOffset,
        alignToSharedOrigin,
        lang,
        undefined,
        {
          prebuilt: done,
          scaleRatio: remembered ?? scales[0]?.ratio ?? DEFAULT_SCALE,
          image,
          picture,
          autoContrast: !image,
          rescale: async (ratio, remember = true) => {
            const id = (first as PdfModelResult).model.id;
            const r = await build(ratio, id);
            r.model.schema = "PDF";
            r.model.drawingScale = {
              ratio,
              rescale: first.model.drawingScale!.rescale,
            };
            // a detected scale is not a user decision: only a set or calibrated one is remembered
            if (remember) rememberPdfScale(name, buffer.byteLength, ratio);
            return r;
          },
        },
      );
      if (remembered && first.model.drawingScale) first.model.drawingScale.userSet = true; // calibrated before: no prompt
      else if (scales.length > 0 && first.model.drawingScale) {
        // the sheet's own scale is applied at once (the best one); the others stay as quick buttons
        first.model.drawingScale.detected = scales;
        first.model.drawingScale.autoApplied = true;
      }
      else if (picture && pictureFrame && first.model.drawingScale) {
        // no scale in the text (letters drawn as outlines?): the bottom strip of the picture can be read on demand
        const tiles = picture.tiles;
        const frame = pictureFrame;
        first.model.drawingScale.ocr = (shouldStop) => import("./scaleOcr").then((m) => m.ocrScales(tiles, frame, shouldStop));
      }
      first.model.schema = "PDF"; // the file name carries the page suffix, so the extension-based schema would be the page number
      if (p > 1) first.model.visible = false;
      const warn: string[] = [];
      if (done.truncated)
        warn.push(
          lang === "hu"
            ? `A(z) ${p}. oldal olyan nagy, hogy a vonalak egy része (pontfogás, mérés) nem érhető el; a kép réteg mindent megmutat.`
            : `Page ${p} is larger than the line reader can take: part of its lines (snapping, measuring) is unavailable; the picture layer shows everything.`,
        );
      if (pictureFailed)
        warn.push(
          lang === "hu"
            ? `A(z) ${p}. oldal képe nem készíthető el (túl nagy): csak a vonalak látszanak, kitöltés és képek nélkül.`
            : `The picture of page ${p} could not be made (too large): only the lines are shown, without fills and images.`,
        );
      if (warn.length) first.notice = warn.join(" ");
      results.push(first);
    }
    onProgress?.(95);
    if (results.length > 0 && doc.numPages > pages) {
      results[0].notice =
        lang === "hu"
          ? `A PDF ${doc.numPages} oldalas: az első ${pages} oldalt nyitottam meg rajzként. A teljes fájl olvasásához használd a „Megnyitás dokumentumként” gombot.`
          : `The PDF has ${doc.numPages} pages: the first ${pages} opened as drawings. Use "Open as document" to read the whole file.`;
    }
    // warnings of later pages are shown together with the first page's notice
    if (results.length > 1) {
      const all = results.map((r) => r.notice).filter(Boolean) as string[];
      if (all.length) results[0].notice = [...new Set(all)].join(" ");
    }
    if (results.length === 0)
      throw new Error(
        lang === "hu"
          ? "A PDF nem tartalmaz megjeleníthető tartalmat."
          : "The PDF has no displayable content.",
      );
    return results;
  } finally {
    await task.destroy(); // free the parsed document; the drawings are already built
  }
}
