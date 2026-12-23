import * as THREE from 'three';

const KNOWN_ORDER = [
  'IFCWALL', 'IFCWALLSTANDARDCASE', 'IFCSLAB', 'IFCROOF', 'IFCCOLUMN', 'IFCBEAM', 'IFCFOOTING',
  'IFCMEMBER', 'IFCPLATE', 'IFCDOOR', 'IFCWINDOW', 'IFCCURTAINWALL', 'IFCSTAIR', 'IFCSTAIRFLIGHT',
  'IFCRAILING', 'IFCCOVERING', 'IFCFURNISHINGELEMENT', 'IFCSPACE', 'IFCPIPESEGMENT', 'IFCPIPEFITTING',
  'IFCDUCTSEGMENT', 'IFCDUCTFITTING', 'IFCCABLECARRIERSEGMENT', 'IFCFLOWSEGMENT', 'IFCFLOWFITTING',
  'IFCFLOWTERMINAL', 'IFCBUILDINGELEMENTPROXY',
];

/** Distinct, stable default colour for an IFC class. */
export function defaultCategoryHex(ifcType: string): string {
  const s = ifcType.toUpperCase();
  let idx = KNOWN_ORDER.indexOf(s);
  if (idx < 0) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    idx = KNOWN_ORDER.length + ((h >>> 0) % 64);
  }
  // Known classes: evenly spaced hues (8 is coprime with 27); unknown ones: golden-ratio steps.
  const n = KNOWN_ORDER.length;
  const hue = idx < n ? ((idx * 8) % n) / n : (idx * 0.618034) % 1;
  const sat = 0.62 + (idx % 3) * 0.1;
  const light = 0.42 + (idx % 2) * 0.1;
  return '#' + new THREE.Color().setHSL(hue, sat, light).getHexString();
}

export type CategoryColorMap = Record<string, string>;

const STORAGE_KEY = 'kubiro_category_colors';

type StoredColors = Record<string, CategoryColorMap>; // keyed by model file name

function readAll(): StoredColors {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    // valid JSON of another shape ("null", a list, a number) must not stop the app from starting
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: StoredColors = Object.create(null);
    for (const [file, map] of Object.entries(v)) {
      if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
      const colors: CategoryColorMap = {};
      for (const [type, hex] of Object.entries(map)) if (typeof hex === 'string') colors[type] = hex;
      out[file] = colors;
    }
    return out;
  } catch {
    return {};
  }
}

export function loadCategoryColors(fileNames: string[]): CategoryColorMap {
  const all = readAll();
  const out: CategoryColorMap = {};
  for (const f of fileNames) Object.assign(out, all[f] ?? {});
  return out;
}

export function saveCategoryColors(fileNames: string[], colors: CategoryColorMap): void {
  try {
    const all = readAll();
    for (const f of fileNames) {
      if (Object.keys(colors).length === 0) delete all[f];
      else all[f] = colors;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore storage restrictions
  }
}
