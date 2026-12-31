// Direct reader of the text of a STEP physical file (ISO 10303-21, what an .ifc file is).
//
// web-ifc reads property sets one line at a time through its JavaScript bridge: every `GetLine` builds a tree of
// objects, and a model of 100,000 elements needs about a million of them (most of the loading time and of the
// garbage). The values the viewer shows are plain text in the file, so this module indexes the instance lines once
// (`#12=IFCWALL(...)`) and reads the few arguments it needs straight from the bytes.
// The geometry still comes from web-ifc.

const QUOTE = 39; // '
const DQUOTE = 34; // "
const SEMI = 59; // ;
const HASH = 35; // #
const EQ = 61; // =
const LP = 40; // (
const RP = 41; // )
const COMMA = 44; // ,
const DOLLAR = 36; // $
const STAR = 42; // *
const SLASH = 47; // /
const DOT = 46; // .
const BACKSLASH = 92;

const utf8Strict = new TextDecoder('utf-8', { fatal: true });
const latin1Decoder = new TextDecoder('latin1');

/** Bytes as one character each. Short pieces are far cheaper through fromCharCode than through a TextDecoder call. */
function bytesToText(b: Uint8Array, start: number, end: number): string {
  if (end - start > 512) return latin1Decoder.decode(b.subarray(start, end));
  return String.fromCharCode.apply(null, b.subarray(start, end) as unknown as number[]);
}

/** UTF-8 text; plain ASCII (nearly every name and value) skips the decoder. */
function utf8Text(b: Uint8Array, start: number, end: number): string {
  if (end - start <= 512) {
    let ascii = true;
    for (let i = start; i < end; i++) {
      if (b[i] > 127) {
        ascii = false;
        break;
      }
    }
    if (ascii) return String.fromCharCode.apply(null, b.subarray(start, end) as unknown as number[]);
  }
  try {
    return utf8Strict.decode(b.subarray(start, end));
  } catch {
    // not UTF-8: older exports write the bytes of a Windows code page straight into the file; read them as Latin-1
    // (accented letters mostly survive) instead of a row of replacement characters
    return latin1Decoder.decode(b.subarray(start, end));
  }
}

export interface StepIndex {
  readonly buffer: Uint8Array;
  /** Number of instance lines found. */
  readonly count: number;
  /** Instance ids in file order. */
  readonly ids: Uint32Array;
  /** Byte offset of the type keyword of each instance (same order as `ids`). */
  readonly offsets: Uint32Array;
  /** Offset of the type keyword of instance `id`, or -1. */
  offsetOf(id: number): number;
}

/**
 * One pass over the file: where every instance line starts. Strings (which may contain `;` and `#`) and comments
 * are skipped properly. Complex instances (`#1=(A()B())`) are left out: nothing the viewer reads uses them.
 * The work can be done in pieces (`advance`) so a caller can keep the page responsive on files of hundreds of MB.
 */
export function createStepIndexer(buffer: Uint8Array): { advance(maxBytes: number): boolean; progress(): number; finish(): StepIndex } {
  const n = buffer.length;
  let cap = Math.max(1024, Math.floor(n / 48));
  let ids = new Uint32Array(cap);
  let offsets = new Uint32Array(cap);
  let count = 0;
  let maxId = 0;
  let i = 0;
  let atStart = true; // at the beginning of a statement (only whitespace and comments seen since the last `;`)

  const advance = (maxBytes: number): boolean => {
    const limit = Math.min(n, i + maxBytes);
    while (i < limit) {
      const c = buffer[i];
      if (atStart) {
        if (c <= 32) {
          i++;
          continue;
        }
        if (c === SLASH && buffer[i + 1] === STAR) {
          i = skipComment(buffer, i);
          continue;
        }
        atStart = false;
        if (c === HASH) {
          let j = i + 1;
          let id = 0;
          let digits = 0;
          for (; j < n; j++) {
            const d = buffer[j] - 48;
            if (d < 0 || d > 9) break;
            id = id * 10 + d;
            digits++;
          }
          while (j < n && buffer[j] <= 32) j++;
          if (digits > 0 && id <= 0xffffffff && buffer[j] === EQ) {
            j++;
            while (j < n && buffer[j] <= 32) j++;
            if (buffer[j] !== LP) {
              if (count === cap) {
                cap *= 2;
                const ni = new Uint32Array(cap);
                ni.set(ids);
                ids = ni;
                const no = new Uint32Array(cap);
                no.set(offsets);
                offsets = no;
              }
              ids[count] = id;
              offsets[count] = j;
              count++;
              if (id > maxId) maxId = id;
            }
            i = j;
            continue;
          }
        }
      }
      if (c === QUOTE) {
        // a string runs to the next quote; a doubled quote inside it closes and reopens at once, which comes to the same
        const close = buffer.indexOf(QUOTE, i + 1);
        i = close < 0 ? n : close + 1;
      } else if (c === SEMI) {
        atStart = true;
        i++;
      } else if (c === SLASH && buffer[i + 1] === STAR) {
        i = skipComment(buffer, i);
      } else {
        i++;
      }
    }
    return i >= n;
  };

  const finish = (): StepIndex => {
    const fIds = ids.subarray(0, count);
    const fOffsets = offsets.subarray(0, count);
    let offsetOf: (id: number) => number;
    if (maxId <= count * 8 + 4096) {
      const table = new Uint32Array(maxId + 1); // offset + 1; 0 = no such instance
      for (let k = 0; k < count; k++) table[fIds[k]] = fOffsets[k] + 1;
      offsetOf = (id) => (id >= 0 && id <= maxId ? table[id] - 1 : -1);
    } else {
      const map = new Map<number, number>();
      for (let k = 0; k < count; k++) map.set(fIds[k], fOffsets[k]);
      offsetOf = (id) => map.get(id) ?? -1;
    }
    return { buffer, count, ids: fIds, offsets: fOffsets, offsetOf };
  };

  return { advance, progress: () => (n === 0 ? 1 : i / n), finish };
}

export function indexStepFile(buffer: Uint8Array): StepIndex {
  const ix = createStepIndexer(buffer);
  ix.advance(Infinity);
  return ix.finish();
}

function skipComment(buffer: Uint8Array, i: number): number {
  let j = buffer.indexOf(STAR, i + 2);
  while (j >= 0 && buffer[j + 1] !== SLASH) j = buffer.indexOf(STAR, j + 1);
  return j < 0 ? buffer.length : j + 2;
}

function skipWs(b: Uint8Array, p: number): number {
  for (;;) {
    while (b[p] <= 32) p++;
    if (b[p] === SLASH && b[p + 1] === STAR) p = skipComment(b, p);
    else return p;
  }
}

/** End of the keyword that starts at `p` (letters, digits, underscore). */
function keywordEnd(b: Uint8Array, p: number): number {
  for (;;) {
    const c = b[p];
    if ((c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 95 || (c >= 97 && c <= 122)) p++;
    else return p;
  }
}

/** End of the number that starts at `p`: a sign, digits with at most one point, and an exponent (`-1.5E+03`). */
function numberEnd(b: Uint8Array, p: number): number {
  const digits = () => {
    while (b[p] >= 48 && b[p] <= 57) p++;
  };
  if (b[p] === 43 || b[p] === 45) p++;
  digits();
  if (b[p] === DOT) p++;
  digits();
  if (b[p] === 69 || b[p] === 101) {
    const sign = b[p + 1] === 43 || b[p + 1] === 45 ? 2 : 1;
    if (b[p + sign] >= 48 && b[p + sign] <= 57) {
      p += sign;
      digits();
    }
  }
  return p;
}

/** Type keyword of the instance whose keyword starts at `off`, in upper case (`IFCWALL`). */
export function typeAt(b: Uint8Array, off: number): string {
  const e = keywordEnd(b, off);
  const s = bytesToText(b, off, e);
  return /[a-z]/.test(s) ? s.toUpperCase() : s;
}

/** Position just after the closing quote of the string that opens at `p`. */
function stringEnd(b: Uint8Array, p: number): number {
  for (;;) {
    const close = b.indexOf(QUOTE, p + 1);
    if (close < 0) return b.length;
    if (b[close + 1] !== QUOTE) return close + 1;
    p = close + 1; // doubled quote: still inside
  }
}

/**
 * Position of the `,` or `)` that ends the argument starting at `p` (nested lists, typed values and strings skipped).
 * A `;` outside a string ends the instance: a bracket that is never closed must not make every line of a broken file
 * be read to the end of the file.
 */
function argEnd(b: Uint8Array, p: number): number {
  let depth = 0;
  const n = b.length;
  while (p < n) {
    const c = b[p];
    if (c === QUOTE) {
      p = stringEnd(b, p);
      continue;
    }
    if (c === LP) depth++;
    else if (c === RP) {
      if (depth === 0) return p;
      depth--;
    } else if (c === SEMI || (c === COMMA && depth === 0)) return p;
    else if (c === SLASH && b[p + 1] === STAR) {
      p = skipComment(b, p);
      continue;
    }
    p++;
  }
  return n;
}

/**
 * Position of argument number `index` (0-based) of the instance whose type keyword starts at `off`,
 * or -1 when the instance has fewer arguments.
 */
export function argAt(b: Uint8Array, off: number, index: number): number {
  let p = skipWs(b, keywordEnd(b, off));
  if (b[p] !== LP) return -1;
  p = skipWs(b, p + 1);
  for (let k = 0; k < index; k++) {
    p = argEnd(b, p);
    if (b[p] !== COMMA) return -1;
    p = skipWs(b, p + 1);
  }
  return b[p] === RP ? -1 : p;
}

/** The number written as exactly `width` hex digits at `p`, or -1 (parseInt would also take a sign, spaces or fewer digits). */
function hexAt(s: string, p: number, width: number): number {
  if (p + width > s.length) return -1;
  let v = 0;
  for (let i = 0; i < width; i++) {
    const c = s.charCodeAt(p + i);
    const d = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1;
    if (d < 0) return -1;
    v = v * 16 + d;
  }
  return v;
}

/** Upper half of the ISO 8859 part that `\P?\` names (A = part 1 ... I = part 9), for the characters written as `\S\c`. */
const codePages = new Map<string, TextDecoder | null>();
function codePageChar(page: string, code: number): string {
  if (page === 'A') return String.fromCharCode(code);
  let decoder = codePages.get(page);
  if (decoder === undefined) {
    try {
      decoder = new TextDecoder(`iso-8859-${page.charCodeAt(0) - 64}`);
    } catch {
      decoder = null; // a runtime without the national code pages: the character is read as Latin-1
    }
    codePages.set(page, decoder);
  }
  return decoder ? decoder.decode(Uint8Array.of(code)) : String.fromCharCode(code);
}

/** Decodes the control directives of a STEP string that has already been read as UTF-8 text. */
export function decodeStepString(s: string): string {
  if (s.indexOf('\\') < 0 && s.indexOf("''") < 0) return s;
  let out = '';
  let page = 'A';
  const n = s.length;
  for (let i = 0; i < n; i++) {
    const ch = s[i];
    if (ch === "'" && s[i + 1] === "'") {
      out += "'";
      i++;
      continue;
    }
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const d = s[i + 1];
    if (d === '\\') {
      out += '\\';
      i++;
    } else if (d === 'S' && s[i + 2] === '\\' && i + 3 < n) {
      const code = s.charCodeAt(i + 3) + 128;
      out += code > 255 ? s[i + 3] : codePageChar(page, code);
      i += 3;
    } else if (d === 'X' && s[i + 2] === '\\') {
      const v = hexAt(s, i + 3, 2);
      if (v < 0) out += ch;
      else {
        out += String.fromCharCode(v);
        i += 4;
      }
    } else if (d === 'X' && (s[i + 2] === '2' || s[i + 2] === '4') && s[i + 3] === '\\') {
      const width = s[i + 2] === '2' ? 4 : 8;
      let j = i + 4;
      while (j + width <= n && s[j] !== '\\') {
        const v = hexAt(s, j, width);
        if (v < 0) break;
        // a value that is no character (beyond Unicode, or half of a surrogate pair given on its own in \X4\)
        // becomes the replacement character instead of stopping the load
        if (width === 4) out += String.fromCharCode(v);
        else out += v > 0x10ffff || (v >= 0xd800 && v <= 0xdfff) ? '\ufffd' : String.fromCodePoint(v);
        j += width;
      }
      if (j === i + 4) {
        // not one valid code after the directive: the text is kept as it is written
        out += ch;
        continue;
      }
      // closing \X0\
      if (s[j] === '\\' && s[j + 1] === 'X' && s[j + 2] === '0' && s[j + 3] === '\\') j += 4;
      i = j - 1;
    } else if (d === 'P' && s[i + 3] === '\\') {
      // code page directive \PA\ ... \PI\: no text of its own, but it says what \S\ means from here on
      if (s[i + 2] >= 'A' && s[i + 2] <= 'I') page = s[i + 2];
      i += 3;
    } else {
      out += ch;
    }
  }
  return out;
}

/** The string argument at `p`, or null when the argument is not a string (`$`, a reference, a number...). */
export function stringAt(b: Uint8Array, p: number): string | null {
  if (p < 0 || b[p] !== QUOTE) return null;
  const end = stringEnd(b, p);
  return decodeStepString(utf8Text(b, p + 1, end - 1));
}

/** The instance reference (`#12`) at `p`, or -1. */
export function refAt(b: Uint8Array, p: number): number {
  if (p < 0 || b[p] !== HASH) return -1;
  let id = 0;
  let digits = 0;
  for (let j = p + 1; ; j++) {
    const d = b[j] - 48;
    if (d < 0 || d > 9) break;
    id = id * 10 + d;
    digits++;
  }
  return digits > 0 ? id : -1;
}

/** The references of the list `(#1,#2,...)` at `p` are appended to `out`; false when the argument is not a list. */
export function refListAt(b: Uint8Array, p: number, out: number[]): boolean {
  if (p < 0 || b[p] !== LP) return false;
  p = skipWs(b, p + 1);
  while (b[p] !== RP && p < b.length) {
    const id = refAt(b, p);
    if (id >= 0) out.push(id);
    p = argEnd(b, p);
    if (b[p] !== COMMA) break; // the end of the list, or of an instance whose list is not closed
    p = skipWs(b, p + 1);
  }
  return true;
}

/** How many items the list at `p` has, counted no further than `max` + 1; -1 when it is not a list. */
export function listLengthAt(b: Uint8Array, p: number, max: number): number {
  if (p < 0 || b[p] !== LP) return -1;
  p = skipWs(b, p + 1);
  let n = 0;
  while (b[p] !== RP && p < b.length) {
    if (++n > max) break;
    p = argEnd(b, p);
    if (b[p] !== COMMA) break;
    p = skipWs(b, p + 1);
  }
  return n;
}

/** Raw text of the instance arguments from `off` to the end of its argument list: a cheap key for identical lines. */
export function rawLineAt(b: Uint8Array, off: number): string {
  let p = skipWs(b, keywordEnd(b, off));
  if (b[p] !== LP) return '';
  const start = off;
  p++;
  for (;;) {
    p = argEnd(b, p);
    if (b[p] !== COMMA) break;
    p++;
  }
  return bytesToText(b, start, p);
}

export type StepValue =
  | { kind: 'null' }
  | { kind: 'string'; value: string }
  | { kind: 'number'; value: number; raw: string }
  | { kind: 'enum'; value: string }
  | { kind: 'ref'; value: number }
  | { kind: 'typed'; type: string; inner: StepValue }
  | { kind: 'list'; items: StepValue[] };

/** The value at `p`: string, number, `.ENUM.`, `#ref`, `$`, a typed value `IFCLABEL('x')` or a list. */
export function valueAt(b: Uint8Array, p: number, depth = 0): StepValue {
  if (p < 0 || depth > 6) return { kind: 'null' };
  const c = b[p];
  if (c === DOLLAR || c === STAR) return { kind: 'null' };
  if (c === QUOTE) return { kind: 'string', value: stringAt(b, p) ?? '' };
  if (c === HASH) return { kind: 'ref', value: refAt(b, p) };
  if (c === DOT) {
    const end = keywordEnd(b, p + 1);
    return { kind: 'enum', value: b[end] === DOT ? bytesToText(b, p + 1, end) : '' };
  }
  if (c === LP) {
    const items: StepValue[] = [];
    let q = skipWs(b, p + 1);
    while (b[q] !== RP && q < b.length) {
      items.push(valueAt(b, q, depth + 1));
      q = argEnd(b, q);
      if (b[q] !== COMMA) break;
      q = skipWs(b, q + 1);
    }
    return { kind: 'list', items };
  }
  if (c === DQUOTE) {
    const arg = b.subarray(p + 1, argEnd(b, p));
    return { kind: 'string', value: bytesToText(arg, 0, Math.max(0, arg.indexOf(DQUOTE))) }; // IFCBINARY("0AF")
  }
  if ((c >= 48 && c <= 57) || c === 45 || c === 43) {
    const end = numberEnd(b, p); // not the end of the argument: a comment may follow the number
    const raw = bytesToText(b, p, end);
    return { kind: 'number', value: Number(raw), raw };
  }
  const e = keywordEnd(b, p);
  if (e > p) {
    const q = skipWs(b, e);
    if (b[q] === LP) return { kind: 'typed', type: bytesToText(b, p, e).toUpperCase(), inner: valueAt(b, skipWs(b, q + 1), depth + 1) };
  }
  return { kind: 'null' };
}
