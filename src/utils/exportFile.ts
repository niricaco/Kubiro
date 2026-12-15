// Everything the user creates (markup exports, BCF, PNG, PDF) leaves the app through here, so nothing gets lost:
//  1. a copy is kept in this browser (IndexedDB, the most recent files) until it is surely saved elsewhere,
//  2. a hook lets the Google Drive backup queue it,
//  3. on a touch device the system share sheet opens (iPad: "Save to Files", Google Drive app, ...), elsewhere it downloads.
import { kvStore } from './kvStore';

export interface ExportedFile {
  id: string;
  name: string;
  mime: string;
  blob: Blob;
  t: number;
  /** The drawing/model the file belongs to (Drive: one sub-folder per source). */
  source?: string;
}

export type DeliverResult = 'shared' | 'downloaded' | 'cancelled';

const store = kvStore('kubiro_exports', 'files');
const MAX_KEEP = 40;
const MAX_BYTES = 200 * 1024 * 1024;

type Listener = (f: ExportedFile) => void;
const listeners = new Set<Listener>();
/** Called for every exported file (the Drive backup queues it here). */
export const onExported = (fn: Listener): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export async function listExports(): Promise<ExportedFile[]> {
  try {
    return (await store.all<ExportedFile>()).map((e) => e.value).sort((a, b) => b.t - a.t);
  } catch {
    return [];
  }
}

export async function removeExport(id: string): Promise<void> {
  try {
    await store.del(id);
  } catch {
    // nothing to remove
  }
}

async function keepCopy(f: ExportedFile): Promise<void> {
  try {
    await store.put(f.id, f);
    const all = await listExports();
    let bytes = 0;
    for (const [i, e] of all.entries()) {
      bytes += e.blob.size;
      if (i >= MAX_KEEP || (i > 0 && bytes > MAX_BYTES)) await store.del(e.id);
    }
  } catch {
    // storage full or blocked: the share/download below still happens
  }
}

/** True where the share sheet is the natural way to save a file (a touch device that can share files). */
export function canShareFiles(file: File, nav: Pick<Navigator, 'canShare' | 'share'> & { maxTouchPoints?: number } = navigator, coarse?: boolean): boolean {
  if (typeof nav.share !== 'function' || typeof nav.canShare !== 'function') return false;
  // (the flag lets a test stand in for a tablet without switching the whole interface to touch mode)
  const touch = coarse ?? ((globalThis as { __kubiroShareSheet?: boolean }).__kubiroShareSheet === true || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches));
  if (!touch) return false; // desktop browsers: a plain download is what people expect
  try {
    return nav.canShare({ files: [file] });
  } catch {
    return false;
  }
}

const download = (blob: Blob, name: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};

/** A kept copy, handed out again (share sheet or download); it is not copied or queued a second time. Call from a click. */
export async function deliverAgain(f: ExportedFile): Promise<DeliverResult> {
  const file = new File([f.blob], f.name, { type: f.mime });
  if (!canShareFiles(file)) {
    download(f.blob, f.name);
    return 'downloaded';
  }
  try {
    await navigator.share({ files: [file], title: f.name });
    return 'shared';
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') return 'cancelled';
    download(f.blob, f.name);
    return 'downloaded';
  }
}

/** Keep a copy, queue it for backup, and hand the file to the user (share sheet or download). Call from a click. */
export async function deliverFile(blob: Blob, name: string, source?: string): Promise<DeliverResult> {
  const f: ExportedFile = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, mime: blob.type || 'application/octet-stream', blob, t: Date.now(), source };
  // the share sheet needs the click's permission: start it before awaiting anything else
  const file = new File([blob], name, { type: f.mime });
  let result: DeliverResult = 'downloaded';
  const sharing = canShareFiles(file) ? navigator.share({ files: [file], title: name }) : null;
  void keepCopy(f).then(() => listeners.forEach((l) => l(f)));
  if (sharing) {
    try {
      await sharing;
      result = 'shared';
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') result = 'cancelled'; // the user closed the sheet: the copy stays in the app
      else download(blob, name);
    }
  } else download(blob, name);
  return result;
}
