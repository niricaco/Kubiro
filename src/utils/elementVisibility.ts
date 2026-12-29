import type { IfcElementRecord, LoadedIfcModel } from '../types/bim';

/** What to show or hide; conditions given together must all hold. */
export interface VisibilityTarget {
  modelId?: string;
  /** Element type or layer (the entries of the layer list). */
  type?: string;
  /** Elements with one of these names, and everything below a node with one of these names. */
  names?: string[];
  /** One place in the model tree and everything below it: "Pump/Impeller" (see elementPath). */
  path?: string;
}

/**
 * Where an element is in its file, as "node/node/name". Files with a tree of named nodes or assemblies (glTF, STEP, FBX ...)
 * give their own nodes; for the others it is level (when the file has levels), then type or layer, then the element's name.
 */
export function elementPath(el: Pick<IfcElementRecord, 'parents' | 'sourceName' | 'name' | 'storeyId' | 'storeyName' | 'ifcType'>): string {
  const above = el.parents ?? (el.storeyId !== null ? [el.storeyName, el.ifcType] : [el.ifcType]);
  return [...above, el.sourceName ?? el.name].join('/');
}

export function matchElements(models: LoadedIfcModel[], t: VisibilityTarget): IfcElementRecord[] {
  const names = t.names ? new Set(t.names) : null;
  const path = t.path?.replace(/^\/+|\/+$/g, '');
  const out: IfcElementRecord[] = [];
  for (const m of models) {
    if (t.modelId !== undefined && m.id !== t.modelId) continue;
    for (const el of m.elements.values()) {
      if (t.type !== undefined && el.ifcType !== t.type) continue;
      if (names && !names.has(el.name) && !(el.sourceName !== undefined && names.has(el.sourceName)) && !el.parents?.some((p) => names.has(p))) continue;
      if (path !== undefined) {
        const own = elementPath(el);
        if (own !== path && !own.startsWith(`${path}/`)) continue;
      }
      out.push(el);
    }
  }
  return out;
}

export interface HiddenState {
  types: Set<string>;
  ids: Set<string>;
}

/**
 * The hidden types and elements after showing or hiding `matched`. A type that is hidden as a whole is given up when only
 * some of its elements are to be shown: the others are then hidden one by one, so nothing else appears.
 */
export function withElementsVisible(state: HiddenState, models: LoadedIfcModel[], matched: IfcElementRecord[], visible: boolean): HiddenState {
  const types = new Set(state.types);
  const ids = new Set(state.ids);
  if (!visible) {
    for (const el of matched) ids.add(el.id);
    return { types, ids };
  }
  const opened = new Set(matched.map((el) => el.ifcType).filter((ty) => types.has(ty)));
  if (opened.size > 0) {
    for (const m of models) for (const el of m.elements.values()) if (opened.has(el.ifcType)) ids.add(el.id);
    for (const ty of opened) types.delete(ty);
  }
  for (const el of matched) ids.delete(el.id);
  return { types, ids };
}
