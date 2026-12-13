import type { SectionBoxState, SectionPlanesState } from '../types/bim';

/** A view that can travel in a URL: camera, section and visibility. Files are never part of it (they stay local). */
export interface SharedView {
  v: 1;
  cam: { p: [number, number, number]; t: [number, number, number] };
  sec: { on: boolean; planes: SectionPlanesState; box?: SectionBoxState };
  ht: string[];
  hs: string[];
  /** File names of hidden models. */
  hm: string[];
  /** Individually hidden elements (keys from utils/hiddenElements, index style: no file names). */
  he?: string[];
  /** File names loaded when the link was made (to tell the receiver which files to open). */
  files: string[];
  xray?: boolean;
}

const KEY = 'v=';

function toB64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64Url(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

export function encodeSharedView(view: SharedView): string {
  const rounded: SharedView = {
    ...view,
    cam: { p: view.cam.p.map(r3) as [number, number, number], t: view.cam.t.map(r3) as [number, number, number] },
  };
  return KEY + toB64Url(JSON.stringify(rounded));
}

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const isVec3 = (a: unknown): a is [number, number, number] => Array.isArray(a) && a.length === 3 && a.every(isNum);
const isStrList = (a: unknown, max = 5000): a is string[] =>
  Array.isArray(a) && a.length <= max && a.every((x) => typeof x === 'string' && x.length < 400);

/** Accepts "#v=...", "v=..." or the whole URL; returns null for anything that is not a valid shared view. */
export function decodeSharedView(input: string): SharedView | null {
  try {
    const i = input.indexOf(KEY);
    if (i < 0) return null;
    const raw = input.slice(i + KEY.length).split(/[&#]/)[0];
    const d = JSON.parse(fromB64Url(raw)) as SharedView;
    if (d?.v !== 1 || !isVec3(d.cam?.p) || !isVec3(d.cam?.t)) return null;
    if (!isStrList(d.ht) || !isStrList(d.hs) || !isStrList(d.hm) || !isStrList(d.files, 200)) return null;
    if (d.he !== undefined && !isStrList(d.he, 3000)) return null;
    const planes = d.sec?.planes;
    for (const a of ['x', 'y', 'z'] as const) {
      const p = planes?.[a];
      if (!p || typeof p.enabled !== 'boolean' || !isNum(p.position) || typeof p.flip !== 'boolean') return null;
    }
    if (typeof d.sec.on !== 'boolean') return null;
    const b = d.sec.box;
    if (b && !(typeof b.enabled === 'boolean' && isVec3(b.min) && isVec3(b.max))) return null;
    return d;
  } catch {
    return null;
  }
}
