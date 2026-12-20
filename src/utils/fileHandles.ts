import { isShortcutName } from './shortcuts';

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

// ---- dropping files and folders ----


interface DirHandleLike {
  kind: 'directory';
  name: string;
  entries: () => AsyncIterable<[string, DiskHandle | DirHandleLike]>;
}
interface EntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (ok: (f: File) => void, err: (e: unknown) => void) => void;
  createReader?: () => { readEntries: (ok: (e: EntryLike[]) => void, err: (e: unknown) => void) => void };
}

export interface DroppedFiles {
  /** Files dropped directly, plus the supported files found inside dropped folders. */
  files: File[];
  /** At least one folder was dropped. */
  hadFolder: boolean;
  /** A folder had more supported files than are read (MAX_FOLDER_FILES); the rest were left out. */
  capped: boolean;
  /** Windows shortcuts (.lnk, .url) found among the dropped files and in dropped folders. */
  shortcuts: DroppedShortcut[];
  /** The top-level dropped files and folders as the browser lists them (the desktop app reads their paths). */
  roots: File[];
}

export interface DroppedShortcut {
  file: File;
  /** Path from the dropped item down to the shortcut, '/'-separated, starting with the dropped item's name. */
  relPath: string;
}

export const MAX_FOLDER_FILES = 300;
const MAX_FOLDER_DEPTH = 8;

interface Walk {
  accept: (name: string) => boolean;
  out: File[];
  shortcuts: DroppedShortcut[];
}

async function walkHandle(dir: DirHandleLike, w: Walk, depth: number, prefix: string): Promise<void> {
  const { accept, out } = w;
  if (depth > MAX_FOLDER_DEPTH) return;
  for await (const [name, h] of dir.entries()) {
    if (out.length >= MAX_FOLDER_FILES) return;
    if (name.startsWith('.')) continue;
    if (h.kind === 'directory') await walkHandle(h as unknown as DirHandleLike, w, depth + 1, `${prefix}/${name}`);
    else if (isShortcutName(name) && !accept(name)) {
      // browsers may refuse to read shortcut files: the name alone is enough to tell the user
      const f = await (h as DiskHandle).getFile().catch(() => new File([], name));
      if (w.shortcuts.length < MAX_FOLDER_FILES) w.shortcuts.push({ file: f, relPath: `${prefix}/${name}` });
    } else if (accept(name)) {
      registerFileHandle(name, h as DiskHandle);
      out.push(await (h as DiskHandle).getFile());
    }
  }
}

function readAllEntries(reader: NonNullable<ReturnType<NonNullable<EntryLike['createReader']>>>): Promise<EntryLike[]> {
  // readEntries returns the entries in batches until an empty one comes back
  return new Promise((resolve, reject) => {
    const all: EntryLike[] = [];
    const next = () =>
      reader.readEntries((batch) => {
        if (batch.length === 0) resolve(all);
        else {
          all.push(...batch);
          next();
        }
      }, reject);
    next();
  });
}

async function walkEntry(entry: EntryLike, w: Walk, depth: number, prefix: string): Promise<void> {
  const { accept, out } = w;
  if (out.length >= MAX_FOLDER_FILES || depth > MAX_FOLDER_DEPTH || entry.name.startsWith('.')) return;
  const here = prefix ? `${prefix}/${entry.name}` : entry.name;
  if (entry.isFile) {
    const shortcut = isShortcutName(entry.name) && !accept(entry.name);
    if ((!shortcut && !accept(entry.name)) || !entry.file) return;
    if (shortcut && w.shortcuts.length >= MAX_FOLDER_FILES) return;
    const f = await new Promise<File>((ok, err) => entry.file?.(ok, err)).catch((e: unknown) => {
      if (shortcut) return new File([], entry.name);
      throw e;
    });
    if (shortcut) w.shortcuts.push({ file: f, relPath: here });
    else out.push(f);
  } else if (entry.isDirectory && entry.createReader) {
    for (const child of await readAllEntries(entry.createReader())) await walkEntry(child, w, depth + 1, here);
  }
}

/**
 * Reads everything dropped on the page: files and whole folders (recursively; unsupported files inside folders are
 * skipped quietly). Chromium gives file handles, other browsers the older entry API. Call synchronously in the drop
 * event: the items are only valid until the first await.
 */
export function collectDropped(dt: DataTransfer, accept: (name: string) => boolean): Promise<DroppedFiles> {
  const jobs: Promise<File[]>[] = [];
  const shortcuts: DroppedShortcut[] = [];
  let hadFolder = false;
  const plain = Array.from(dt.files ?? []);
  for (const item of Array.from(dt.items ?? [])) {
    if (item.kind !== 'file') continue;
    const getHandle = (item as unknown as { getAsFileSystemHandle?: () => Promise<DiskHandle | DirHandleLike | null> }).getAsFileSystemHandle;
    const getEntry = (item as unknown as { webkitGetAsEntry?: () => EntryLike | null }).webkitGetAsEntry;
    const entry = typeof getEntry === 'function' ? getEntry.call(item) : null;
    const handlePromise = typeof getHandle === 'function' ? getHandle.call(item).catch(() => null) : null;
    const isDir = entry?.isDirectory === true;
    if (isDir) hadFolder = true;
    jobs.push(
      (async () => {
        const out: File[] = [];
        const w: Walk = { accept, out, shortcuts };
        const h = handlePromise ? await handlePromise : null;
        if (h && h.kind === 'directory') {
          await walkHandle(h as DirHandleLike, w, 0, h.name);
        } else if (isDir && entry) {
          await walkEntry(entry, w, 0, '');
        } else if (h && h.kind === 'file') {
          if (isShortcutName(h.name) && !accept(h.name)) {
            const f = await (h as DiskHandle).getFile().catch(() => plain.find((p) => p.name === h.name) ?? new File([], h.name));
            shortcuts.push({ file: f, relPath: h.name });
          } else {
            registerFileHandle(h.name, h as DiskHandle);
            out.push(await (h as DiskHandle).getFile());
          }
        } else if (entry?.isFile && entry.file) {
          await walkEntry(entry, { accept: (n) => accept(n) || !isShortcutName(n), out, shortcuts }, 0, '');
        }
        return out;
      })().catch(() => [] as File[]),
    );
  }
  return Promise.all(jobs).then((lists) => {
    const files = lists.flat();
    // browsers without the item APIs: fall back to the plain file list
    const capped = lists.some((l) => l.length >= MAX_FOLDER_FILES);
    if (files.length === 0 && !hadFolder && shortcuts.length === 0) {
      for (const f of plain) {
        if (isShortcutName(f.name) && !accept(f.name)) shortcuts.push({ file: f, relPath: f.name });
      }
      return { files: plain.filter((f) => !(isShortcutName(f.name) && !accept(f.name))), hadFolder, capped, shortcuts, roots: plain };
    }
    return { files, hadFolder, capped, shortcuts, roots: plain };
  });
}
