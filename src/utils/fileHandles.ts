// Files that live on the user's computer are referenced, not copied: where the browser supports the File System
// Access API (Chromium) the app keeps a handle to the file instead of the bytes. Elsewhere nothing is cached unless
// the user switches "Keep models in this browser" on.

/** The part of FileSystemFileHandle that is used here (the DOM typings do not ship the permission methods). */
export interface DiskHandle {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
  queryPermission?: (d: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (d: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  createWritable?: () => Promise<{ write: (data: BufferSource | Blob) => Promise<void>; close: () => Promise<void> }>;
}

interface PickerWindow {
  showOpenFilePicker?: (o: unknown) => Promise<DiskHandle[]>;
  showSaveFilePicker?: (o: unknown) => Promise<DiskHandle>;
}

const KEEP_KEY = 'kubiro_keep_models';

/** Opt-in: also keep a copy of local models in the browser, so they come back after a reload even without file access. */
export function keepModelsInBrowser(): boolean {
  try {
    return localStorage.getItem(KEEP_KEY) === '1';
  } catch {
    return false;
  }
}

export function setKeepModelsInBrowser(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEEP_KEY, '1');
    else localStorage.removeItem(KEEP_KEY);
  } catch {
    // ignore
  }
}

export function canPickFiles(): boolean {
  return typeof window !== 'undefined' && typeof (window as PickerWindow).showOpenFilePicker === 'function';
}

export function canSaveToDisk(): boolean {
  return typeof window !== 'undefined' && typeof (window as PickerWindow).showSaveFilePicker === 'function';
}

const handles = new Map<string, DiskHandle>();

export function registerFileHandle(fileName: string, handle: DiskHandle): void {
  handles.set(fileName, handle);
}

export function fileHandleOf(fileName: string): DiskHandle | undefined {
  return handles.get(fileName);
}

export function forgetFileHandle(fileName: string): void {
  handles.delete(fileName);
}

/** Opens the system file picker and remembers a handle of each chosen file. Returns [] when cancelled. */
export async function pickFilesWithHandles(extensions: string[]): Promise<File[]> {
  const w = window as PickerWindow;
  if (!w.showOpenFilePicker) return [];
  try {
    const picked = await w.showOpenFilePicker({
      multiple: true,
      types: [{ description: 'CAD / BIM files', accept: { 'application/octet-stream': extensions } }],
    });
    const files: File[] = [];
    for (const h of picked) {
      registerFileHandle(h.name, h);
      files.push(await h.getFile());
    }
    return files;
  } catch {
    return []; // cancelled
  }
}

/** Remembers the handles of files dropped on the page (call synchronously in the drop event, then await). */
export function collectDroppedHandles(items: DataTransferItemList | undefined): Promise<void> {
  const jobs: Promise<void>[] = [];
  if (items) {
    for (const item of Array.from(items)) {
      const getter = (item as unknown as { getAsFileSystemHandle?: () => Promise<DiskHandle | null> }).getAsFileSystemHandle;
      if (item.kind !== 'file' || typeof getter !== 'function') continue;
      jobs.push(
        getter
          .call(item)
          .then((h) => {
            if (h && h.kind === 'file') registerFileHandle(h.name, h);
          })
          .catch(() => undefined),
      );
    }
  }
  return Promise.all(jobs).then(() => undefined);
}

/** Saves bytes with the system "save as" dialog; resolves the handle of the new file, or null when cancelled/unsupported. */
export async function saveBytesWithPicker(suggestedName: string, bytes: Uint8Array): Promise<DiskHandle | null> {
  const w = window as PickerWindow;
  if (!w.showSaveFilePicker) return null;
  try {
    const h = await w.showSaveFilePicker({ suggestedName });
    const wr = await h.createWritable?.();
    if (!wr) return null;
    await wr.write(new Uint8Array(bytes));
    await wr.close();
    return h;
  } catch {
    return null;
  }
}
