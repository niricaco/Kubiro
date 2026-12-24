/// <reference lib="webworker" />
// Web Worker: runs the web-ifc engine off the main thread, so opening a big IFC file never freezes the page.
// One worker reads one file and is then closed, which also gives the engine's memory back. All data stays in the browser.
import { createIfcApi, extractIfc, type IfcExtractMessage, type IfcExtractRequest } from './ifcExtract';

/** First message: the request. Second message, after 'geometryDone': the answer to "names and property sets too?". */
export type IfcWorkerInput = { type: 'start'; request: IfcExtractRequest } | { type: 'engineProperties'; ids: number[] | null };

const scope = self as unknown as DedicatedWorkerGlobalScope;
let answer: ((ids: number[] | null) => void) | null = null;
let pendingAnswer: { ids: number[] | null } | null = null;
let started = false;

scope.onmessage = async (ev: MessageEvent<IfcWorkerInput>) => {
  const msg = ev.data;
  if (msg.type === 'engineProperties') {
    if (answer) answer(msg.ids);
    else pendingAnswer = { ids: msg.ids };
    return;
  }
  if (started) return;
  started = true;
  const post = (message: IfcExtractMessage, transfer?: ArrayBuffer[]) => scope.postMessage(message, transfer ?? []);
  try {
    const api = await createIfcApi(msg.request.wasmPath);
    await extractIfc(api, msg.request, {
      post,
      enginePropertiesFor: () =>
        new Promise<number[] | null>((resolve) => {
          if (pendingAnswer) resolve(pendingAnswer.ids);
          else answer = resolve;
        }),
    });
  } catch (err) {
    post({ type: 'error', reason: 'other', message: err instanceof Error ? err.message : String(err) });
  }
};
