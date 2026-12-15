import { recallPdfScale, rememberPdfScale } from "../utils/pdfScaleMemory";
import * as THREE from "three";
import type { LoadedIfcModel } from "../types/bim";
import type { Language } from "../i18n/LanguageContext";
import { parseCadFile } from "./cadParser";
import { extractPdfPage } from "./pdfExtract";
import { pictureMaxSide, renderPagePicture, type PicturePlacement } from "./pdfPicture";
import type { CadLayerResult } from "./cadWorker";
// pdf.js (Apache-2.0) is loaded on first use; its worker is a separate hashed file.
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
  return pdfjs;
}

/**
 * Decides whether a PDF is a text document (specification, report ...) or a drawing: a document has plenty of text
 * and few vector paths compared with it. Looks at the first two pages only. Drawings, scans and anything unclear
 * count as drawings (the old behaviour).
 */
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

export async function classifyPdf(buffer: Uint8Array): Promise<"document" | "drawing"> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: buffer.slice(), verbosity: 0 });
  try {
    const doc = await task.promise;
    let paths = 0;
    let texts = 0;
    for (let p = 1; p <= Math.min(2, doc.numPages); p++) {
      const page = await doc.getPage(p);
      const ops = await page.getOperatorList();
      for (const fn of ops.fnArray) if (fn === pdfjs.OPS.constructPath) paths++;
      const tc = await page.getTextContent();
      texts += tc.items.length;
    }
    return texts >= 30 && paths <= texts * 1.5 ? "document" : "drawing";
  } catch {
    return "drawing";
  } finally {
    await task.destroy();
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
): Promise<PdfModelResult[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const data = buffer.slice();
  const task = pdfjs.getDocument({ data, verbosity: 0 });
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
      const { done, imageCount, scales } = await extractPdfPage(
        page as never,
        pdfjs.OPS as never,
        ocg as never,
        (id) => ocg.isVisible({ type: "OCG", id } as never),
        ((page as unknown as { rotate?: number }).rotate ?? 0) as number,
      );
      // the extraction's operator list is freed before the picture is rendered (which parses the page again), so the
      // two never sit in memory together
      (page as unknown as { cleanup?: () => void }).cleanup?.();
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
