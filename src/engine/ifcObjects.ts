// What an IFC file says of its objects besides shape and properties: the plain attributes, the classification references and
// what each object is a part of. Also covers objects without a shape (storeys, spaces, groups, assemblies ...).
import type { IfcClassificationInfo, IfcElementRecord, IfcFileObjects, IfcObjectData, IfcPartOf, IfcPartRelation } from '../types/bim';
import { argAt, refAt, refListAt, stringAt, typeAt, type StepIndex } from './stepText';

/** Relations that make one object a part of another: the argument with the whole, the argument with the part or parts. */
const PART_OF: Record<string, [IfcPartRelation, number, number]> = {
  IFCRELAGGREGATES: ['aggregates', 4, 5],
  IFCRELNESTS: ['nests', 4, 5],
  IFCRELASSIGNSTOGROUP: ['group', 6, 4],
  IFCRELASSIGNSTOGROUPBYFACTOR: ['group', 6, 4],
  IFCRELCONTAINEDINSPATIALSTRUCTURE: ['container', 5, 4],
  IFCRELVOIDSELEMENT: ['voids', 4, 5],
  IFCRELFILLSELEMENT: ['fills', 4, 5],
};
/** An object has at most this many of each: no real one comes near, a file made to be slow would. */
const MAX_LINKS = 256;
/** Steps from a classification reference up to its classification. */
const MAX_LEVELS = 32;

/** Lines with a GlobalId that are not objects: relations, types, property sets and their templates. */
const NOT_OBJECT = /^IFC(REL[A-Z]|PROPERTY|ELEMENTQUANTITY|PREDEFINEDPROPERTY|PHYSICAL)|(TYPE|STYLE|PROPERTIES|TEMPLATE)$/;
const SPATIAL = /^IFC(SITE|BUILDING|BUILDINGSTOREY|SPACE|FACILITY|BRIDGE|ROAD|RAILWAY|MARINEFACILITY|FACILITYPART(COMMON)?|(BRIDGE|ROAD|RAILWAY|MARINE)PART|SPATIALZONE|EXTERNALSPATIALELEMENT)$/;
/** Objects without a Tag that have another text in its place (the status of a task ...). */
const OTHER_TEXT = /^IFC(TASK|MOVE|ORDERACTION|PROCEDURE|PROJECTORDER|COSTSCHEDULE|PERMIT|ACTIONREQUEST)$/;

/** Arguments with the Tag and the LongName of an object of this class; -1 = it has none. */
export function textArgs(type: string): { tag: number; longName: number } {
  if (SPATIAL.test(type)) return { tag: -1, longName: 7 };
  if (/^IFC(PROJECT|PROJECTLIBRARY|ZONE|DISTRIBUTIONSYSTEM|DISTRIBUTIONCIRCUIT)$/.test(type)) return { tag: -1, longName: 5 };
  if (/^IFC(BUILDINGSYSTEM|BUILTSYSTEM)$/.test(type)) return { tag: -1, longName: 6 };
  return { tag: type === 'IFCPROXY' ? 8 : OTHER_TEXT.test(type) ? -1 : 7, longName: -1 };
}
/** Longer than any real attribute; a file with more would fill the memory of a list that is read whole. */
const MAX_TEXT = 4000;

export interface IfcObjects {
  /** Every object of the file by express id, with a shape or without. */
  objects: Map<number, IfcObjectData>;
  /** Classifications of type objects. */
  ofTypes: Map<number, readonly IfcClassificationInfo[]>;
  hasClassifications: boolean;
  hasParts: boolean;
}

function createClassificationReader(index: StepIndex): (id: number) => IfcClassificationInfo | null {
  const b = index.buffer;
  interface Line {
    /** Name of the classification itself; a reference has none. */
    system?: string;
    code: string;
    name: string;
    /** The line above a reference; -1 = none. */
    above: number;
  }
  const lines = new Map<number, Line | null>();
  const memo = new Map<number, IfcClassificationInfo | null>();
  /** The text of a line is read once, however many references lead through it. */
  const lineOf = (id: number): Line | null => {
    let line = lines.get(id);
    if (line !== undefined) return line;
    const off = index.offsetOf(id);
    const type = off < 0 ? '' : typeAt(b, off);
    const text = (n: number) => (stringAt(b, argAt(b, off, n)) ?? '').slice(0, MAX_TEXT);
    line =
      type === 'IFCCLASSIFICATION'
        ? { system: text(3), code: '', name: '', above: -1 }
        : type === 'IFCCLASSIFICATIONREFERENCE'
          ? { code: text(1), name: text(2), above: refAt(b, argAt(b, off, 3)) }
          : null;
    lines.set(id, line);
    return line;
  };
  const read = (id: number): IfcClassificationInfo | null => {
    const first = lineOf(id);
    if (!first) return null;
    if (first.system !== undefined) return { system: first.system };
    const above: string[] = [];
    let system = '';
    let line: Line | null = first;
    for (let level = 0; level < MAX_LEVELS; level++) {
      line = line.above < 0 ? null : lineOf(line.above);
      if (!line) break;
      if (line.system !== undefined) {
        system = line.system;
        break;
      }
      if (line.code) above.push(line.code);
    }
    return { system, ...(first.code ? { code: first.code } : {}), ...(first.name ? { name: first.name } : {}), ...(above.length > 0 ? { parentCodes: above } : {}) };
  };
  return (id) => {
    let info = memo.get(id);
    if (info === undefined) memo.set(id, (info = read(id)));
    return info;
  };
}

/** Is there a line of an object at this place: a text of 22 characters first, and not a relation, type or property set? */
function objectTypeAt(index: StepIndex, off: number): string | null {
  const b = index.buffer;
  if (b[off] !== 73 /* I */) return null;
  const at = argAt(b, off, 0);
  if (at < 0 || b[at] !== 39 /* ' */ || b[at + 23] !== 39) return null;
  const type = typeAt(b, off);
  return NOT_OBJECT.test(type) ? null : type;
}

/** `pause` is awaited every few milliseconds of work. */
export async function readIfcObjects(index: StepIndex, pause?: () => Promise<void>): Promise<IfcObjects> {
  const b = index.buffer;
  const { count, offsets, ids } = index;
  const objects = new Map<number, IfcObjectData>();
  const partOf = new Map<number, readonly IfcPartOf[]>();
  const classes = new Map<number, readonly IfcClassificationInfo[]>();
  const classification = createClassificationReader(index);
  const members: number[] = [];
  let last = performance.now();

  // most objects have one entry, the same as their neighbours: they share the list until a second entry comes
  const add = <T>(map: Map<number, readonly T[]>, id: number, alone: readonly T[], same: (a: T) => boolean) => {
    const list = map.get(id);
    if (!list) map.set(id, alone);
    else if (list.length < MAX_LINKS && !list.some(same)) {
      if (list.length === 1) map.set(id, [list[0], alone[0]]);
      else (list as T[]).push(alone[0]);
    }
  };
  const known = new Map<string, string>();
  /** One string for texts that many objects have in common (class, object type). */
  const shared = (s: string): string => {
    const first = known.get(s);
    if (first !== undefined) return first;
    if (known.size < 10_000) known.set(s, s);
    return s;
  };

  for (let k = 0; k < count; k++) {
    if ((k & 4095) === 0 && pause && performance.now() - last > 16) {
      await pause();
      last = performance.now();
    }
    const off = offsets[k];
    if (b[off + 3] === 82 /* R */ && b[off + 4] === 69 /* E */ && b[off + 5] === 76 /* L */) {
      const type = typeAt(b, off);
      const part = PART_OF[type];
      if (part) {
        const [relation, whole, parts] = part;
        const id = refAt(b, argAt(b, off, whole));
        if (index.offsetOf(id) < 0) continue;
        const at = argAt(b, off, parts);
        members.length = 0;
        if (!refListAt(b, at, members)) members.push(refAt(b, at)); // an opening is named directly, not in a list
        const link: IfcPartOf[] = [{ relation, id }];
        for (const member of members) if (member >= 0 && member !== id) add(partOf, member, link, (l) => l.id === id && l.relation === relation);
      } else if (type === 'IFCRELASSOCIATESCLASSIFICATION') {
        const info = classification(refAt(b, argAt(b, off, 5)));
        members.length = 0;
        if (!info || !refListAt(b, argAt(b, off, 4), members)) continue;
        const alone = [info];
        for (const member of members) add(classes, member, alone, (c) => c === info);
      }
      continue;
    }
    const type = objectTypeAt(index, off);
    if (!type) continue;
    const text = (n: number) => stringAt(b, argAt(b, off, n))?.slice(0, MAX_TEXT) || undefined;
    const name = text(2);
    const description = text(3);
    const args = textArgs(type);
    const longName = args.longName < 0 ? undefined : text(args.longName);
    const tag = args.tag < 0 ? undefined : text(args.tag);
    const objectType = text(4);
    objects.set(ids[k], {
      type: shared(type),
      globalId: stringAt(b, argAt(b, off, 0)) ?? '',
      ...(name ? { name } : {}),
      ...(description ? { description } : {}),
      ...(objectType ? { objectType: shared(objectType) } : {}),
      ...(longName ? { longName } : {}),
      ...(tag ? { tag } : {}),
    });
  }
  const ofTypes = new Map<number, readonly IfcClassificationInfo[]>();
  for (const [id, list] of classes) {
    const object = objects.get(id);
    if (object) object.classifications = list;
    else ofTypes.set(id, list);
  }
  let hasParts = false;
  for (const [id, list] of partOf) {
    const object = objects.get(id);
    if (!object) continue;
    object.partOf = list;
    hasParts = true;
  }
  return { objects, ofTypes, hasClassifications: classes.size > 0, hasParts };
}

/** What the file says of an element beyond its record; null when that is nothing. */
export function beyondRecord(o: IfcObjectData, el: IfcElementRecord): Partial<IfcObjectData> | null {
  const more: Partial<IfcObjectData> = {
    ...(o.type !== el.ifcType.toUpperCase() ? { type: o.type } : {}),
    ...(o.globalId !== el.globalId ? { globalId: o.globalId } : {}),
    ...((o.name ?? '') !== el.name ? { name: o.name ?? '' } : {}),
    ...(o.description ? { description: o.description } : {}),
    ...(o.longName ? { longName: o.longName } : {}),
    ...(o.tag ? { tag: o.tag } : {}),
    ...(o.classifications ? { classifications: o.classifications } : {}),
    ...(o.partOf ? { partOf: o.partOf } : {}),
  };
  return Object.keys(more).length > 0 ? more : null;
}

/** The object with this express id as the file describes it. */
export function ifcObjectOf(m: { elements: ReadonlyMap<number, IfcElementRecord>; ifcObjects?: IfcFileObjects }, id: number): IfcObjectData | null {
  if (!m.ifcObjects) return null;
  const el = m.elements.get(id);
  if (!el) return m.ifcObjects.others.get(id) ?? null;
  return { type: el.ifcType.toUpperCase(), globalId: el.globalId, name: el.name, ...(el.objectType ? { objectType: el.objectType } : {}), ...m.ifcObjects.ofElements.get(id) };
}
