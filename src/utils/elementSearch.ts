import type { IfcElementRecord, LoadedIfcModel } from '../types/bim';

/**
 * Property search that works the same for every format (IFC property sets, CAD entity data, mesh properties...).
 *
 * A query is a list of space-separated terms, all of which must match (AND):
 *   wall          plain text: matches name, category, level, GlobalId, or any property name / value
 *   fire=REI60    "property name contains fire" AND "its value contains REI60"  (":" works too)
 *   "load bearing"   quoted text keeps spaces
 *   =REI60        any property whose value contains REI60
 *   fire=         elements that have a property named like fire
 */
export interface SearchTerm {
  key: string | null;
  value: string;
}

export function parseSearchQuery(query: string): SearchTerm[] {
  const terms: SearchTerm[] = [];
  const re = /"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(query)) !== null) {
    const raw = (m[1] ?? m[2] ?? '').trim();
    if (!raw) continue;
    // quoted text is plain text, never split on = or :
    const sep = m[1] !== undefined ? -1 : raw.search(/[=:]/);
    if (sep >= 0) {
      terms.push({ key: raw.slice(0, sep).toLowerCase(), value: raw.slice(sep + 1).toLowerCase() });
    } else {
      terms.push({ key: null, value: raw.toLowerCase() });
    }
  }
  return terms;
}

function matchesTerm(el: IfcElementRecord, term: SearchTerm): boolean {
  if (term.key === null) {
    const v = term.value;
    if (
      el.name.toLowerCase().includes(v) ||
      el.ifcType.toLowerCase().includes(v) ||
      el.storeyName.toLowerCase().includes(v) ||
      el.globalId.toLowerCase().includes(v)
    ) {
      return true;
    }
    for (const ps of el.propertySets) {
      for (const p of ps.properties) {
        if (p.name.toLowerCase().includes(v) || String(p.value).toLowerCase().includes(v)) return true;
      }
    }
    return false;
  }
  const key = term.key;
  const wantsName = key === 'name';
  if (wantsName && el.name.toLowerCase().includes(term.value)) return true;
  if ((key === 'type' || key === 'category') && el.ifcType.toLowerCase().includes(term.value)) return true;
  if ((key === 'level' || key === 'storey') && el.storeyName.toLowerCase().includes(term.value)) return true;
  if ((key === 'guid' || key === 'globalid' || key === 'id') && el.globalId.toLowerCase().includes(term.value)) return true;
  for (const ps of el.propertySets) {
    for (const p of ps.properties) {
      const pn = p.name.toLowerCase();
      if ((key === '' || pn.includes(key)) && String(p.value).toLowerCase().includes(term.value)) return true;
    }
  }
  return false;
}

export interface SearchResult {
  element: IfcElementRecord;
  model: LoadedIfcModel;
}

/** Returns every matching element of the (visible and hidden) models; `limit` caps the returned list, `total` counts all. */
export function searchElements(
  models: LoadedIfcModel[],
  query: string,
  limit = 300,
): { results: SearchResult[]; total: number; ids: Set<string> } {
  const terms = parseSearchQuery(query);
  const results: SearchResult[] = [];
  const ids = new Set<string>();
  let total = 0;
  if (terms.length === 0) return { results, total, ids };
  for (const model of models) {
    for (const el of model.elements.values()) {
      if (terms.every((t) => matchesTerm(el, t))) {
        total++;
        ids.add(el.id);
        if (results.length < limit) results.push({ element: el, model });
      }
    }
  }
  return { results, total, ids };
}
