// Windows shortcuts in dropped folders. A project folder often holds shortcuts (.lnk) or Internet shortcuts (.url
// with a file:/// address) to models that live elsewhere on the computer, instead of 1 GB of copies. A browser cannot
// follow them (it only gets the bytes of the shortcut file itself); the desktop app can. These helpers read where a
// shortcut points, so the desktop app can open the target and the browser can at least tell the user where it is.
// Format reference: [MS-SHLLINK] Shell Link (.LNK) Binary File Format.

export const SHORTCUT_NAME_RE = /\.(lnk|url)$/i;

export function isShortcutName(name: string): boolean {
  return SHORTCUT_NAME_RE.test(name);
}

export interface LnkInfo {
  /** Absolute target path (local "C:\…" or network "\\server\share\…"), when the shortcut records one. */
  target?: string;
  /** Target relative to the shortcut's own folder, when recorded. */
  relativePath?: string;
}

const HAS_ID_LIST = 0x1;
const HAS_LINK_INFO = 0x2;
const HAS_NAME = 0x4;
const HAS_RELATIVE_PATH = 0x8;
const IS_UNICODE = 0x80;

function cString(b: Uint8Array, at: number): string {
  let end = at;
  while (end < b.length && b[end] !== 0) end++;
  // ANSI strings use the system code page; Latin-1 keeps ASCII paths right and never throws
  return new TextDecoder('latin1').decode(b.subarray(at, end));
}

function wString(b: Uint8Array, at: number): string {
  let end = at;
  while (end + 1 < b.length && (b[end] !== 0 || b[end + 1] !== 0)) end += 2;
  return new TextDecoder('utf-16le').decode(b.subarray(at, end));
}

function joinWin(base: string, suffix: string): string {
  if (!suffix) return base;
  return base.endsWith('\\') ? base + suffix : `${base}\\${suffix}`;
}

/** Reads the target of a Windows .lnk file. Returns null when the bytes are not a shell link. */
export function parseLnk(bytes: Uint8Array): LnkInfo | null {
  if (bytes.length < 76) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0, true) !== 0x4c) return null;
  // LinkCLSID 00021401-0000-0000-C000-000000000046
  if (v.getUint32(4, true) !== 0x00021401) return null;
  const flags = v.getUint32(20, true);
  const out: LnkInfo = {};
  let at = 76;
  try {
    if (flags & HAS_ID_LIST) at += 2 + v.getUint16(at, true);
    if (flags & HAS_LINK_INFO) {
      const start = at;
      const size = v.getUint32(start, true);
      const headerSize = v.getUint32(start + 4, true);
      const infoFlags = v.getUint32(start + 8, true);
      const localOff = v.getUint32(start + 16, true);
      const netOff = v.getUint32(start + 20, true);
      const suffixOff = v.getUint32(start + 24, true);
      const unicode = headerSize >= 0x24;
      const localOffW = unicode ? v.getUint32(start + 28, true) : 0;
      const suffixOffW = unicode ? v.getUint32(start + 32, true) : 0;
      const suffix = suffixOffW ? wString(bytes, start + suffixOffW) : suffixOff ? cString(bytes, start + suffixOff) : '';
      if (infoFlags & 0x1) {
        const base = localOffW ? wString(bytes, start + localOffW) : cString(bytes, start + localOff);
        if (base) out.target = joinWin(base, suffix);
      } else if (infoFlags & 0x2 && netOff) {
        const n = start + netOff;
        const netNameOff = v.getUint32(n + 8, true);
        const netNameOffW = netNameOff > 0x14 ? v.getUint32(n + 20, true) : 0;
        const net = netNameOffW ? wString(bytes, n + netNameOffW) : cString(bytes, n + netNameOff);
        if (net) out.target = joinWin(net, suffix);
      }
      at = start + size;
    }
    const unicodeStrings = (flags & IS_UNICODE) !== 0;
    const readCounted = (): string => {
      const count = v.getUint16(at, true);
      at += 2;
      const len = unicodeStrings ? count * 2 : count;
      const s = new TextDecoder(unicodeStrings ? 'utf-16le' : 'latin1').decode(bytes.subarray(at, at + len));
      at += len;
      return s;
    };
    if (flags & HAS_NAME) readCounted();
    if (flags & HAS_RELATIVE_PATH) {
      const rel = readCounted();
      if (rel) out.relativePath = rel;
    }
  } catch {
    // a cut or odd file: keep what was read so far
  }
  return out;
}

/** Path of a file:/// address in an Internet shortcut (.url); null for web addresses. */
export function parseUrlShortcut(text: string): string | null {
  const url = text.match(/^[ \t]*URL[ \t]*=(.*)$/im)?.[1].trim();
  if (!url || !/^file:/i.test(url)) return null;
  return fileUrlToPath(url);
}

/** file:///D:/a%20b/x.ifc -> D:\a b\x.ifc; file://server/share/x -> \\server\share\x; file:///home/x -> /home/x */
export function fileUrlToPath(url: string): string {
  let rest = url.replace(/^file:/i, '');
  let host = '';
  if (rest.startsWith('//')) {
    rest = rest.slice(2);
    const slash = rest.indexOf('/');
    host = slash < 0 ? rest : rest.slice(0, slash);
    rest = slash < 0 ? '' : rest.slice(slash);
  }
  let p: string;
  try {
    p = decodeURIComponent(rest);
  } catch {
    p = rest;
  }
  if (host && host.toLowerCase() !== 'localhost') return `\\\\${host}${p.replace(/\//g, '\\')}`;
  if (/^\/[a-zA-Z]:/.test(p)) return p.slice(1).replace(/\//g, '\\');
  return p;
}

/** Where a shortcut file points (absolute target first, then the relative one), or null when it is unreadable. */
export function shortcutTarget(name: string, bytes: Uint8Array): string | null {
  if (/\.url$/i.test(name)) return parseUrlShortcut(new TextDecoder('utf-8').decode(bytes));
  const info = parseLnk(bytes);
  return info?.target ?? info?.relativePath ?? null;
}

/** The file name part of a Windows or POSIX path. */
export function baseName(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

/**
 * Desktop app: the disk path of each shortcut found in a drop. pathOf(file) gives a dropped File's disk path or ''.
 * A shortcut read from inside a dropped folder may have no path of its own; it is then placed under the path of the
 * dropped item its relPath starts with.
 */
export function shortcutPathsFromDrop(
  items: { file: File; relPath: string }[],
  roots: File[],
  pathOf: (f: File) => string,
  sep: string,
): string[] {
  const safe = (f: File) => {
    try {
      return pathOf(f) || '';
    } catch {
      return '';
    }
  };
  const rootPaths = new Map<string, string>();
  for (const r of roots) {
    const p = safe(r);
    if (p && !rootPaths.has(r.name)) rootPaths.set(r.name, p);
  }
  const out: string[] = [];
  for (const it of items) {
    let p = safe(it.file);
    if (!p) {
      const [first, ...rest] = it.relPath.split('/');
      const root = rootPaths.get(first);
      if (root) p = [root.replace(/[\\/]+$/, ''), ...rest].join(sep);
    }
    if (p && !out.includes(p)) out.push(p);
  }
  return out;
}

export interface ShortcutBridge {
  platform?: string;
  pathForFile?: (f: File) => string;
  resolveShortcuts?: (paths: string[]) => Promise<{
    files: { name: string; data: Uint8Array }[];
    unresolved: { shortcut: string; target: string | null; reason: 'unreadable' | 'missing' | 'unsupported' | 'network' }[];
  }>;
}

export function shortcutBridge(): ShortcutBridge | null {
  const b = (typeof window !== 'undefined' ? (window as unknown as { kubiroDesktop?: ShortcutBridge }).kubiroDesktop : undefined) ?? null;
  return b && typeof b.resolveShortcuts === 'function' && typeof b.pathForFile === 'function' ? b : null;
}
