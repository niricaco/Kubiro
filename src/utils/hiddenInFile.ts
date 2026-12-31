import type { BcfComponent, BcfViewpointData } from '../engine/bcf';
import type { IfcElementRecord, LoadedIfcModel } from '../types/bim';
import { resolveHiddenKeys } from './hiddenElements';

/** The elements of a model that its file keeps hidden; looked up once per model. */
const flagged = new WeakMap<Map<number, IfcElementRecord>, readonly IfcElementRecord[]>();
function hiddenOnes(model: LoadedIfcModel): readonly IfcElementRecord[] {
  let list = flagged.get(model.elements);
  if (!list) flagged.set(model.elements, (list = [...model.elements.values()].filter((el) => el.hiddenInFile)));
  return list;
}

/** Ids of the elements that the files of these models keep hidden: what is hidden when a model is opened. */
export function idsHiddenInFile(models: LoadedIfcModel[]): Set<string> {
  const ids = new Set<string>();
  for (const m of models) for (const el of hiddenOnes(m)) ids.add(el.id);
  return ids;
}

/** Is something hidden that the files themselves do not hide? */
export function hidesMoreThanFiles(models: LoadedIfcModel[], hiddenIds: ReadonlySet<string>): boolean {
  if (hiddenIds.size === 0) return false;
  const own = idsHiddenInFile(models);
  for (const id of hiddenIds) if (!own.has(id)) return true;
  return false;
}

const componentKeys = (list: BcfComponent[]): string[] =>
  list.map((c) => (c.ifcGuid ? `g:${c.ifcGuid}` : c.authoringToolId ? `f:${c.authoringToolId}` : '')).filter(Boolean);

/**
 * What an issue's view hides. A BCF file that lists nothing hidden cannot say whether parts that a model file hides
 * were switched on, so those stay as in their file, except the ones the issue is about: they are shown.
 */
export function hiddenInViewpoint(models: LoadedIfcModel[], vp: Pick<BcfViewpointData, 'hidden' | 'components'>): Set<string> {
  if (vp.hidden) return resolveHiddenKeys(models, componentKeys(vp.hidden));
  const ids = idsHiddenInFile(models);
  if (ids.size > 0) for (const id of resolveHiddenKeys(models, componentKeys(vp.components))) ids.delete(id);
  return ids;
}

/**
 * The elements that are left, by the elements of the model they come from: the same map as long as the same ones are left
 * out. Modules ask for the models with every call, and what is kept per map (the lists of models.objects) lasts between them.
 */
const reduced = new WeakMap<Map<number, IfcElementRecord>, { left: readonly IfcElementRecord[]; size: number; elements: Map<number, IfcElementRecord> }>();
function elementsWithout(all: Map<number, IfcElementRecord>, left: readonly IfcElementRecord[]): Map<number, IfcElementRecord> {
  const known = reduced.get(all);
  if (known && known.size === all.size && known.left.length === left.length && left.every((el, i) => el === known.left[i])) return known.elements;
  const elements = new Map(all);
  for (const el of left) elements.delete(el.expressID);
  reduced.set(all, { left, size: all.size, elements });
  return elements;
}

/**
 * The models as clash detection, quantities, search and modules see them: without the elements that their file keeps
 * hidden, unless the user has switched them on (`hiddenIds` no longer has them). Without `hiddenIds` (command line)
 * all of them are left out. A model with nothing to leave out is passed on as it is.
 */
export function withoutHiddenInFile(models: LoadedIfcModel[], hiddenIds?: ReadonlySet<string>): LoadedIfcModel[] {
  let changed = false;
  const out = models.map((m) => {
    const left = hiddenOnes(m).filter((el) => !hiddenIds || hiddenIds.has(el.id));
    if (left.length === 0) return m;
    changed = true;
    const elements = elementsWithout(m.elements, left);
    const perStorey = new Map<string, number>();
    for (const el of left) perStorey.set(el.storeyName, (perStorey.get(el.storeyName) ?? 0) + 1);
    const storeys = m.storeys.map((s) => (perStorey.has(s.name) ? { ...s, count: Math.max(0, s.count - perStorey.get(s.name)!) } : s));
    return { ...m, elements, elementCount: Math.max(0, m.elementCount - left.length), storeys };
  });
  return changed ? out : models;
}
