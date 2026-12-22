// Read-only questions and reports over loaded models, as plain JSON-ready data.
// Shared by the command line tools (src/cli/kubiro.ts) and the MCP server (src/cli/mcp.ts); format-agnostic.
import * as THREE from 'three';
import type { ClashRecord, IfcElementRecord, LoadedIfcModel } from '../types/bim';
import { runClashDetectionAsync, MAX_CLASH_RESULTS } from '../engine/clashDetection';
import { groupsPerModel, parseGroupConfig, type ClashGroupConfig } from '../utils/clashGroups';
import { buildQuantityRows, quantityCsv, CSV_FORMAT_EN, CSV_FORMAT_HU, type QuantityRow } from '../utils/quantityExport';
import { searchElements } from '../utils/elementSearch';
import { getIfcCategoryLabel } from '../utils/ifcCategories';
import { buildBcfZip, toBcf, type BcfComponent, type BcfTopic, type V3 } from '../engine/bcf';
import { en } from '../i18n/en';
import { hu } from '../i18n/hu';
import type { Language } from '../i18n/LanguageContext';

const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

/** Viewer space (Y-up, shifted near the origin) back to the model's own coordinates (Z-up, as in the file and in BCF). */
export function toModelCoords(model: LoadedIfcModel | undefined, v: THREE.Vector3 | V3): V3 {
  const a: V3 = Array.isArray(v) ? v : [v.x, v.y, v.z];
  const o = model?.originOffset ?? [0, 0, 0];
  return toBcf([a[0] - o[0], a[1] - o[1], a[2] - o[2]]).map((x) => round(x)) as V3;
}

/** Stable reference of an element in text: `file#id` (the id is the IFC express id or the loader's own id). */
export const elementRef = (model: LoadedIfcModel, el: IfcElementRecord) => `${model.fileName}#${el.expressID}`;

function formatOf(model: LoadedIfcModel): string {
  if (/^IFC/i.test(model.schema)) return model.schema;
  const ext = model.fileName.split('.').pop()?.toUpperCase() ?? '';
  return model.schema && model.schema !== ext ? `${ext} (${model.schema})` : ext;
}

function boxInfo(model: LoadedIfcModel, box: THREE.Box3) {
  if (box.isEmpty()) return null;
  const a = toModelCoords(model, box.min);
  const b = toModelCoords(model, box.max);
  const min: V3 = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])];
  const max: V3 = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])];
  return { min, max, size: [round(max[0] - min[0]), round(max[1] - min[1]), round(max[2] - min[2])] as V3 };
}

export interface ModelSummary {
  file: string;
  format: string;
  fileSizeBytes: number;
  elements: number;
  triangles: number;
  /** Model coordinates (metres, Z-up). */
  bounds: ReturnType<typeof boxInfo>;
  levels: { name: string; elevation: number; elements: number }[];
  categories: { category: string; label: string; elements: number }[];
  georef?: LoadedIfcModel['georef'];
}

export function summarize(models: LoadedIfcModel[], lang: Language = 'en'): ModelSummary[] {
  return models.map((m) => {
    const counts = new Map<string, number>();
    for (const el of m.elements.values()) counts.set(el.ifcType, (counts.get(el.ifcType) ?? 0) + 1);
    return {
      file: m.fileName,
      format: formatOf(m),
      fileSizeBytes: m.fileSize,
      elements: m.elements.size,
      triangles: m.triangleCount,
      bounds: boxInfo(m, m.worldBox),
      levels: m.storeys.map((s) => ({ name: s.name, elevation: round(s.elevation), elements: s.count })),
      categories: [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([category, n]) => ({ category, label: getIfcCategoryLabel(category, lang), elements: n })),
      ...(m.georef ? { georef: m.georef } : {}),
    };
  });
}

export interface ElementFilter {
  /** Category / IFC type / layer, case-insensitive substring (e.g. "wall" matches IfcWall and IfcWallStandardCase). */
  category?: string;
  /** Level / storey name, case-insensitive substring. */
  level?: string;
  /** File name, case-insensitive substring. */
  file?: string;
  /** Property search, same syntax as the app's search tab (e.g. `FireRating=REI60 "load bearing"`). */
  query?: string;
}

export function filterElements(models: LoadedIfcModel[], f: ElementFilter): { model: LoadedIfcModel; el: IfcElementRecord }[] {
  const lc = (s?: string) => s?.trim().toLowerCase() || undefined;
  const cat = lc(f.category);
  const lvl = lc(f.level);
  const file = lc(f.file);
  const queryIds = f.query?.trim() ? searchElements(models, f.query, 0).ids : null;
  const out: { model: LoadedIfcModel; el: IfcElementRecord }[] = [];
  for (const model of models) {
    if (file && !model.fileName.toLowerCase().includes(file)) continue;
    for (const el of model.elements.values()) {
      if (cat && !el.ifcType.toLowerCase().includes(cat) && !getIfcCategoryLabel(el.ifcType, 'en').toLowerCase().includes(cat)) continue;
      if (lvl && !el.storeyName.toLowerCase().includes(lvl)) continue;
      if (queryIds && !queryIds.has(el.id)) continue;
      out.push({ model, el });
    }
  }
  return out;
}

export interface ElementRow {
  ref: string;
  file: string;
  id: number;
  category: string;
  name: string;
  level: string;
  globalId: string;
}

const rowOf = (model: LoadedIfcModel, el: IfcElementRecord): ElementRow => ({
  ref: elementRef(model, el),
  file: model.fileName,
  id: el.expressID,
  category: el.ifcType,
  name: el.name,
  level: el.storeyName,
  globalId: el.globalId,
});

/** bounds: add each element's box (model coordinates, metres, Z-up), e.g. for scripts that read a building's layout. */
export function listElements(models: LoadedIfcModel[], f: ElementFilter, limit = 200, bounds = false): { total: number; elements: (ElementRow & { bounds?: ReturnType<typeof boxInfo> })[] } {
  const all = filterElements(models, f);
  return {
    total: all.length,
    elements: all.slice(0, Math.max(0, limit)).map(({ model, el }) => (bounds ? { ...rowOf(model, el), bounds: boxInfo(model, el.worldBox) } : rowOf(model, el))),
  };
}

export type CountBy = 'category' | 'level' | 'file' | 'category+level';

/** Element counts grouped by category, level, file or category per level (after the filter). */
export function countElements(models: LoadedIfcModel[], by: CountBy, f: ElementFilter = {}): { total: number; groups: { key: string; count: number }[] } {
  const all = filterElements(models, f);
  const counts = new Map<string, number>();
  for (const { model, el } of all) {
    const key =
      by === 'level' ? el.storeyName || '(no level)'
        : by === 'file' ? model.fileName
          : by === 'category+level' ? `${el.storeyName || '(no level)'} / ${el.ifcType}`
            : el.ifcType;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return {
    total: all.length,
    groups: [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([key, count]) => ({ key, count })),
  };
}

/** Finds an element by `file#id`, by IFC GlobalId, or by a bare id when only one model is loaded. */
export function findElement(models: LoadedIfcModel[], ref: string): { model: LoadedIfcModel; el: IfcElementRecord } | null {
  const r = ref.trim();
  const hash = r.lastIndexOf('#');
  if (hash > 0) {
    const file = r.slice(0, hash).toLowerCase();
    const id = Number(r.slice(hash + 1));
    for (const model of models) {
      if (model.fileName.toLowerCase() !== file) continue;
      const el = model.elements.get(id) ?? (id >= 1_000_000 ? model.pickEntity?.(id - 1_000_000) : null);
      if (el) return { model, el };
    }
    return null;
  }
  for (const model of models) for (const el of model.elements.values()) if (el.globalId && el.globalId === r) return { model, el };
  const id = Number(r);
  if (Number.isInteger(id) && models.length === 1) {
    const el = models[0].elements.get(id);
    if (el) return { model: models[0], el };
  }
  return null;
}

export function elementDetails(model: LoadedIfcModel, el: IfcElementRecord) {
  return {
    ...rowOf(model, el),
    bounds: boxInfo(model, el.worldBox),
    propertySets: el.propertySets.map((ps) => ({
      name: ps.name,
      properties: Object.fromEntries(ps.properties.map((p) => [p.name, p.value])),
    })),
  };
}

// ---------- quantities ----------

export function quantityRows(models: LoadedIfcModel[], f: ElementFilter = {}): QuantityRow[] {
  const shown = models.map((m) => ({ ...m, visible: true }) as LoadedIfcModel);
  const rows = buildQuantityRows(shown);
  if (!f.category && !f.level && !f.file && !f.query) return rows;
  // buildQuantityRows walks the models and their elements in order: the same walk tells which element each row is
  const keep = new Set(filterElements(models, f).map((x) => x.el.id));
  const flags: boolean[] = [];
  for (const m of models) for (const el of m.elements.values()) flags.push(keep.has(el.id));
  return rows.filter((_, i) => flags[i]);
}

export function quantitiesCsv(rows: QuantityRow[], lang: Language = 'en'): string {
  const t = lang === 'hu' ? hu : en;
  return quantityCsv(rows, [...t.viewport.quantitiesHeaders], lang === 'hu' ? CSV_FORMAT_HU : CSV_FORMAT_EN);
}

// ---------- clash detection ----------

export interface ClashOptions {
  toleranceMm?: number;
  clearanceMm?: number;
  /** Clash rules file exported from the app (groups / disciplines); without it every model is tested against every other. */
  rules?: ClashGroupConfig | string;
  /** Also test the elements of one model against each other (without rules: the only mode for a single model). */
  withinModel?: boolean;
}

export async function runClash(models: LoadedIfcModel[], opts: ClashOptions = {}) {
  let groups: ClashGroupConfig;
  if (typeof opts.rules === 'string') groups = parseGroupConfig(opts.rules);
  else if (opts.rules) groups = opts.rules;
  else groups = models.length > 1 && !opts.withinModel ? groupsPerModel(models.map((m) => m.fileName)) : { groups: [], disabledPairs: [] };
  if (opts.withinModel || models.length === 1) groups = { ...groups, checkWithinModel: true };
  const res = await runClashDetectionAsync({
    models,
    targetA: { kind: 'all' },
    targetB: { kind: 'all' },
    toleranceMm: opts.toleranceMm ?? 0,
    clearanceMm: opts.clearanceMm ?? 0,
    hiddenTypes: new Set(),
    hiddenStoreys: new Set(),
    visibleOnly: false,
    groups,
  });
  return { clashes: res?.clashes ?? [], truncated: res?.truncated ?? false, limit: MAX_CLASH_RESULTS };
}

export function clashJson(models: LoadedIfcModel[], c: ClashRecord) {
  const ma = models.find((m) => m.id === c.modelAId);
  const mb = models.find((m) => m.id === c.modelBId);
  const ea = ma?.elements.get(c.elementAExpressID);
  const eb = mb?.elements.get(c.elementBExpressID);
  return {
    index: c.index,
    severity: c.severity,
    penetrationMm: round(c.penetrationMm, 1),
    level: c.storeyName,
    center: toModelCoords(ma, c.intersectionCenter),
    a: { ref: `${c.modelAName}#${c.elementAExpressID}`, file: c.modelAName, name: c.elementAName, category: c.elementAType, globalId: ea?.globalId ?? '', group: c.groupAName },
    b: { ref: `${c.modelBName}#${c.elementBExpressID}`, file: c.modelBName, name: c.elementBName, category: c.elementBType, globalId: eb?.globalId ?? '', group: c.groupBName },
  };
}

/** Same columns as the app's clash CSV export. */
export function clashCsv(clashes: ClashRecord[], lang: Language = 'en'): string {
  const t = lang === 'hu' ? hu : en;
  const header = [
    'Index', t.clashCsv.headerType, t.clashCsv.headerPenetration, t.clashCsv.headerStatus,
    t.clashCsv.headerModelA, t.clashCsv.headerElementA, t.clashCsv.headerCategoryA,
    t.clashCsv.headerModelB, t.clashCsv.headerElementB, t.clashCsv.headerCategoryB,
    t.clashCsv.headerGroupA, t.clashCsv.headerGroupB, t.clashCsv.headerStorey,
  ];
  const safe = (v: string) => (/^[=@\t\r]/.test(v) || /^[+-].*[(!|=]/.test(v) ? `'${v}` : v);
  const rows = clashes.map((c) => [
    c.index, c.severity === 'hard' ? t.clashSeverity.hard : t.clashSeverity.clearance, round(c.penetrationMm, 1), c.status,
    c.modelAName, c.elementAName, c.elementAType, c.modelBName, c.elementBName, c.elementBType,
    c.groupAName ?? '', c.groupBName ?? '', c.storeyName,
  ]);
  return '\ufeff' + [header, ...rows].map((r) => r.map((v) => `"${safe(String(v)).replace(/"/g, '""')}"`).join(',')).join('\r\n');
}

function componentOf(model: LoadedIfcModel | undefined, expressID: number): BcfComponent {
  const el = model?.elements.get(expressID);
  if (model && /^IFC/i.test(model.schema) && el?.globalId) return { ifcGuid: el.globalId, originatingSystem: 'Kubiro' };
  return { authoringToolId: `${model?.fileName ?? ''}|${expressID}`, originatingSystem: 'Kubiro' };
}

/** A UUID made from text: the same clash gets the same topic id on every export, so another BCF tool updates it, not duplicates it. */
function uuidFrom(text: string): string {
  // four 32-bit hashes (cyrb128) laid out as a version-4 style UUID
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  const hex = [h1, h2, h3, h4].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** One BCF topic per clash: a viewpoint looking at the clash, with both elements selected (opens in Kubiro, Revit, Navisworks ...). */
export function clashTopics(models: LoadedIfcModel[], clashes: ClashRecord[], author = 'Kubiro CLI', lang: Language = 'en'): BcfTopic[] {
  const t = lang === 'hu' ? hu : en;
  const now = new Date().toISOString();
  const offset = models[0]?.originOffset ?? [0, 0, 0];
  return clashes.map((c) => {
    const ma = models.find((m) => m.id === c.modelAId);
    const mb = models.find((m) => m.id === c.modelBId);
    // viewer space minus the shared shift: what the app's own BCF export stores (buildBcfZip turns it Z-up)
    const centre: V3 = [c.intersectionCenter[0] - offset[0], c.intersectionCenter[1] - offset[1], c.intersectionCenter[2] - offset[2]];
    const size = Math.max(1, ...c.intersectionMax.map((v, i) => v - c.intersectionMin[i]));
    const d = Math.min(30, 3 + size * 2);
    const sev = c.severity === 'hard' ? t.clashSeverity.hard : t.clashSeverity.clearance;
    const id = [`${c.modelAName}#${c.elementAExpressID}`, `${c.modelBName}#${c.elementBExpressID}`].sort().join('~');
    return {
      guid: uuidFrom(`clash:${id}`),
      title: `Clash ${c.index}: ${c.elementAName} × ${c.elementBName}`,
      description: `${sev}, ${round(c.penetrationMm, 1)} mm. ${c.modelAName} / ${c.elementAType} × ${c.modelBName} / ${c.elementBType}${c.storeyName ? ` (${c.storeyName})` : ''}`,
      status: 'Open',
      priority: 'Normal',
      author,
      createdAt: now,
      modifiedAt: now,
      comments: [],
      viewpoints: [
        {
          guid: uuidFrom(`clash-view:${id}`),
          camera: { position: [centre[0] + d, centre[1] + d * 0.8, centre[2] + d], target: centre },
          fov: 50,
          clips: [],
          components: [componentOf(ma, c.elementAExpressID), componentOf(mb, c.elementBExpressID)],
        },
      ],
    };
  });
}

export function clashBcf(models: LoadedIfcModel[], clashes: ClashRecord[], version: '2.1' | '3.0' = '2.1', author?: string, lang?: Language): Uint8Array {
  return buildBcfZip(clashTopics(models, clashes, author, lang), version);
}

/** Totals of the quantity rows per category (or level): element count, surface area and volume. */
export function quantityTotals(rows: QuantityRow[], by: 'category' | 'level' = 'category') {
  const acc = new Map<string, { count: number; surfaceM2: number; volumeM3: number; lengthM: number }>();
  for (const r of rows) {
    const key = (by === 'level' ? r.level : r.category) || '(none)';
    const a = acc.get(key) ?? { count: 0, surfaceM2: 0, volumeM3: 0, lengthM: 0 };
    a.count++;
    a.surfaceM2 += r.surfaceM2 ?? 0;
    a.volumeM3 += r.volumeM3 ?? 0;
    a.lengthM += r.lengthM ?? 0;
    acc.set(key, a);
  }
  return [...acc.entries()]
    .sort((x, y) => y[1].count - x[1].count || x[0].localeCompare(y[0]))
    .map(([key, a]) => ({ key, count: a.count, surfaceM2: round(a.surfaceM2, 2), volumeM3: round(a.volumeM3, 3), lengthM: round(a.lengthM, 2) }));
}

// ---------- BCF ----------

/** BCF topics as plain data; with models loaded, the referenced elements are resolved to `file#id` references. */
export function bcfSummary(topics: BcfTopic[], models: LoadedIfcModel[] = []) {
  const resolve = (c: BcfComponent): { ifcGuid?: string; authoringToolId?: string; ref?: string; name?: string; category?: string } => {
    if (c.ifcGuid) {
      const hit = findElement(models, c.ifcGuid);
      return { ifcGuid: c.ifcGuid, ...(hit ? { ref: elementRef(hit.model, hit.el), name: hit.el.name, category: hit.el.ifcType } : {}) };
    }
    const id = c.authoringToolId ?? '';
    const bar = id.lastIndexOf('|');
    const hit = bar > 0 ? findElement(models, `${id.slice(0, bar)}#${id.slice(bar + 1)}`) : null;
    return { authoringToolId: id, ...(hit ? { ref: elementRef(hit.model, hit.el), name: hit.el.name, category: hit.el.ifcType } : {}) };
  };
  return topics.map((t) => ({
    guid: t.guid,
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    author: t.author,
    createdAt: t.createdAt,
    assignedTo: t.assignedTo,
    comments: t.comments.map((c) => ({ author: c.author, date: c.date, text: c.text })),
    components: t.viewpoints.flatMap((v) => v.components.map(resolve)),
    viewpoints: t.viewpoints.length,
  }));
}
