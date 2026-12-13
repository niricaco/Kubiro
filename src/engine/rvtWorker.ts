/// <reference lib="webworker" />
// Web Worker: reads a Revit project file (.rvt) with rvt-rs (WASM, Apache-2.0) and converts what it can
// decode into an IFC4 document, which then goes through the regular IFC pipeline (selection, properties,
// layers, measure, BCF ...). Runs off the main thread; all data stays in the browser.
import init, { fileMetadata, modelToIfcStep, openRvtBytesWithDiagnosticsMode } from '../vendor/rvt/rvt_wasm.js';
import wasmUrl from '../vendor/rvt/rvt_wasm_bg.wasm?url';

export interface RvtWorkerRequest {
  buffer: ArrayBuffer;
}

export interface RvtInfo {
  release?: number;
  build?: string;
  title?: string;
  /** Building elements the export wrote, and how many of them have real geometry. */
  elements: number;
  withGeometry: number;
  /** rvt-rs confidence level: scaffold | metadata | typed | geometry ... (as reported). */
  confidence?: string;
  /** Support level rvt-rs reports for this Revit release. */
  releaseStatus?: string;
  warnings: string[];
}

export type RvtWorkerResponse =
  | { type: 'done'; ifc: Uint8Array; info: RvtInfo }
  | { type: 'nogeometry'; info: RvtInfo }
  | { type: 'error'; message: string; notRevit: boolean };

type Diag = {
  input?: { revit_version?: number; build?: string; project_name?: string; release_support?: { status?: string } };
  exported?: { building_elements?: number; building_elements_with_geometry?: number };
  confidence?: { level?: string };
  warnings?: string[];
};

const post = (m: RvtWorkerResponse, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(m, transfer);

self.onmessage = async (ev: MessageEvent<RvtWorkerRequest>) => {
  try {
    await init({ module_or_path: wasmUrl });
    const bytes = new Uint8Array(ev.data.buffer);
    let meta: { revit_version?: number; build?: string; title?: string } = {};
    try {
      meta = fileMetadata(bytes) ?? {};
    } catch {
      /* not a readable Revit file; the open call below reports it */
    }
    const opened = openRvtBytesWithDiagnosticsMode(bytes, 'geometry') as { model: unknown; diagnostics: Diag };
    const d = opened.diagnostics ?? {};
    const info: RvtInfo = {
      release: d.input?.revit_version ?? meta.revit_version,
      build: d.input?.build ?? meta.build,
      title: d.input?.project_name ?? meta.title,
      elements: d.exported?.building_elements ?? 0,
      withGeometry: d.exported?.building_elements_with_geometry ?? 0,
      confidence: d.confidence?.level,
      releaseStatus: d.input?.release_support?.status,
      warnings: (d.warnings ?? []).slice(0, 8),
    };
    if (info.withGeometry === 0) {
      post({ type: 'nogeometry', info });
      return;
    }
    const ifc = new TextEncoder().encode(modelToIfcStep(opened.model));
    post({ type: 'done', ifc, info }, [ifc.buffer]);
  } catch (e) {
    const message = typeof e === 'string' ? e : e instanceof Error ? e.message : String(e);
    post({ type: 'error', message, notRevit: /not a revit file|magic bytes/i.test(message) });
  }
};
