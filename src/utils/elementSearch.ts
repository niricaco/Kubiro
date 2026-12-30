import type { IfcElementRecord, IfcPropertySetInfo, LoadedIfcModel } from '../types/bim';
import { yieldNow } from './yieldNow';

/**
 * Property search that works the same for every format (IFC property sets, CAD entity data, mesh properties...).
 *
 * A query is a list of space-separated terms, all of which must match (AND):
 *   wall          plain text: matches name, category, level, GlobalId, type, material, or any property name / value (also those of the type)
 *   fire=REI60    "property name contains fire" AND "its value contains REI60"  (":" works too)
 *   "load bearing"   quoted text keeps spaces
 *   fire="REI 60"   the same for a value with spaces
 *   =REI60        any property whose value contains REI60
 *   fire=         elements that have a property named like fire
 */
export interface SearchTerm {
  key: string | null;
  value: string;
}

/** Text as it is compared: case and accents do not count, so "foldszint" finds "Földszint" (and the other way round). */
export function foldText(s: string): string {
  const lower = s.toLowerCase();
  // most names are plain ASCII: leave out the costly step
  return /[^\x00-\x7f]/.test(lower) ? lower.normalize('NFD').replace(/\p{M}/gu, '') : lower;
}

export function parseSearchQuery(query: string): SearchTerm[] {
  const terms: SearchTerm[] = [];
  const re = /([^\s"=:]*)[=:]"([^"]*)"|"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(query)) !== null) {
    if (m[2] !== undefined) {
      terms.push({ key: foldText(m[1]), value: foldText(m[2].trim()) });
      continue;
    }
    const raw = (m[3] ?? m[4] ?? '').trim();
    if (!raw) continue;
    // quoted text is plain text, never split on = or :
    const sep = m[3] !== undefined ? -1 : raw.search(/[=:]/);
    if (sep >= 0) {
      // the closing quote may not be typed yet
      terms.push({ key: foldText(raw.slice(0, sep)), value: foldText(raw.slice(sep + 1).replace(/^"/, '')) });
    } else {
      terms.push({ key: null, value: foldText(raw) });
    }
  }
  return terms;
}

/** The query that finds the elements with this type or material. A quote cannot stand in a quoted text, so the name is asked for in the parts around it. */
export function queryFor(key: 'type' | 'material', name: string): string {
  return name
    .split('"')
    .filter((part) => part.trim())
    .map((part) => `${key}="${part.trim()}"`)
    .join(' ');
}

/** Does a property set satisfy the term? Sets shared by many elements (type properties) are tested once per search. */
type SetCache = Map<IfcPropertySetInfo, boolean>;

function setMatches(ps: IfcPropertySetInfo, term: SearchTerm, cache: SetCache): boolean {
  const known = cache.get(ps);
  if (known !== undefined) return known;
  let hit = false;
  const v = term.value;
  if (term.key === null) {
    for (const p of ps.properties) {
      if (foldText(p.name).includes(v) || foldText(String(p.value)).includes(v)) {
        hit = true;
        break;
      }
    }
  } else {
    const key = term.key;
    for (const p of ps.properties) {
      if ((key === '' || foldText(p.name).includes(key)) && foldText(String(p.value)).includes(v)) {
        hit = true;
        break;
      }
    }
  }
  cache.set(ps, hit);
  return hit;
}

function matchesTerm(el: IfcElementRecord, term: SearchTerm, cache: SetCache): boolean {
  if (term.key === null) {
    const v = term.value;
    if (
      foldText(el.name).includes(v) ||
      foldText(el.ifcType).includes(v) ||
      foldText(el.storeyName).includes(v) ||
      foldText(el.globalId).includes(v) ||
      (el.typeInfo && foldText(el.typeInfo.name).includes(v)) ||
      el.materials?.some((m) => foldText(m).includes(v))
    ) {
      return true;
    }
  } else {
    const key = term.key;
    if (key === 'name' && foldText(el.name).includes(term.value)) return true;
    if ((key === 'type' || key === 'category') && foldText(el.ifcType).includes(term.value)) return true;
    if (key === 'type' && el.typeInfo && foldText(el.typeInfo.name).includes(term.value)) return true;
    if (key === 'material' && el.materials?.some((m) => foldText(m).includes(term.value))) return true;
    if ((key === 'level' || key === 'storey') && foldText(el.storeyName).includes(term.value)) return true;
    if ((key === 'guid' || key === 'globalid' || key === 'id') && foldText(el.globalId).includes(term.value)) return true;
  }
  for (const ps of el.propertySets) if (setMatches(ps, term, cache)) return true;
  if (el.typeInfo) for (const ps of el.typeInfo.propertySets) if (setMatches(ps, term, cache)) return true;
  return false;
}

export interface SearchResult {
  element: IfcElementRecord;
  model: LoadedIfcModel;
}

export interface SearchOutcome {
  results: SearchResult[];
  total: number;
  ids: Set<string>;
}

/** The search as a resumable job: it yields after every block of elements so a caller can keep the page responsive. */
export function* searchJob(models: LoadedIfcModel[], query: string, limit = 300): Generator<void, SearchOutcome, void> {
  const terms = parseSearchQuery(query);
  const results: SearchResult[] = [];
  const ids = new Set<string>();
  let total = 0;
  if (terms.length === 0) return { results, total, ids };
  const caches = terms.map(() => new Map<IfcPropertySetInfo, boolean>());
  let n = 0;
  for (const model of models) {
    for (const el of model.elements.values()) {
      let all = true;
      for (let i = 0; i < terms.length; i++) {
        if (!matchesTerm(el, terms[i], caches[i])) {
          all = false;
          break;
        }
      }
      if (all) {
        total++;
        ids.add(el.id);
        if (results.length < limit) results.push({ element: el, model });
      }
      if (++n % 512 === 0) yield;
    }
  }
  return { results, total, ids };
}

/** Returns every matching element of the (visible and hidden) models; `limit` caps the returned list, `total` counts all. */
export function searchElements(models: LoadedIfcModel[], query: string, limit = 300): SearchOutcome {
  const job = searchJob(models, query, limit);
  for (;;) {
    const r = job.next();
    if (r.done) return r.value;
  }
}

/**
 * The same search in time slices: the page is never held for longer than `sliceMs`, however many elements there are.
 * Resolves with null when `signal.cancelled` is set meanwhile (a newer query took over).
 */
export async function searchElementsAsync(
  models: LoadedIfcModel[],
  query: string,
  opts: { limit?: number; signal?: { cancelled: boolean }; sliceMs?: number; pause?: () => Promise<void> } = {},
): Promise<SearchOutcome | null> {
  const job = searchJob(models, query, opts.limit ?? 300);
  const pause = opts.pause ?? yieldNow;
  const sliceMs = opts.sliceMs ?? 12;
  let sliceStart = performance.now();
  for (;;) {
    const r = job.next();
    if (r.done) return r.value;
    if (performance.now() - sliceStart > sliceMs) {
      await pause();
      if (opts.signal?.cancelled) return null;
      sliceStart = performance.now();
    }
  }
}
