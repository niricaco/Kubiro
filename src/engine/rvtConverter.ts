import type { RvtInfo, RvtWorkerRequest, RvtWorkerResponse } from './rvtWorker';

export type { RvtInfo };

/** Thrown when the file could be read but yields nothing to draw (metadata only). */
export class RvtNoGeometryError extends Error {
  constructor(public info: RvtInfo) {
    super('RVT: no geometry could be decoded');
  }
}

/** Thrown when the file is not a readable Revit project file. */
export class RvtUnreadableError extends Error {
  constructor(
    message: string,
    public notRevit: boolean,
  ) {
    super(message);
  }
}

/**
 * Revit (.rvt) beta import: rvt-rs (Apache-2.0, WebAssembly, loaded on first use, runs in a Web Worker)
 * decodes what it can and writes an IFC4 document, which the regular IFC pipeline then loads.
 */
export function rvtToIfc(buffer: Uint8Array): Promise<{ ifc: Uint8Array; info: RvtInfo }> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./rvtWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<RvtWorkerResponse>) => {
      worker.terminate();
      const m = ev.data;
      if (m.type === 'done') resolve({ ifc: m.ifc, info: m.info });
      else if (m.type === 'nogeometry') reject(new RvtNoGeometryError(m.info));
      else reject(new RvtUnreadableError(m.message, m.notRevit));
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new RvtUnreadableError(e.message || 'RVT worker failed', false));
    };
    const copy = buffer.slice().buffer;
    const req: RvtWorkerRequest = { buffer: copy };
    worker.postMessage(req, [copy]);
  });
}
