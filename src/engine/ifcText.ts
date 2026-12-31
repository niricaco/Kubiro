// What the IFC loader reads straight from the file text (see stepText.ts): the property sets of every element and
// the name / GlobalId / object type of an element. The results are the same as reading the lines through web-ifc,
// at a fraction of the time, and identical properties and property sets are stored once.
import type { IfcMaterialInfo, IfcPropertyItem, IfcPropertySetInfo, IfcScalar, IfcTypeInfo, IfcUnitInfo, IfcValueData } from '../types/bim';
import type { Language } from '../i18n/LanguageContext';
import { createMaterialDetailReader, MAX_MATERIALS, MAX_MATERIAL_TEXT } from './ifcMaterials';
import { readTypePredefined } from './ifcPredefined';
import { createUnitReader, readProjectUnits } from './ifcUnits';
import { argAt, rawLineAt, refAt, refListAt, stringAt, typeAt, valueAt, type StepIndex, type StepValue } from './stepText';

const bytesOf = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const REL_DEFINES = bytesOf('IFCRELDEFINESBYPROPERTIES');
const REL_TYPE = bytesOf('IFCRELDEFINESBYTYPE');
const REL_MATERIAL = bytesOf('IFCRELASSOCIATESMATERIAL');
const PROJECT = bytesOf('IFCPROJECT');

/** Is the keyword at `off` exactly `name` (upper case in the file, as the standard requires)? */
function isKeyword(b: Uint8Array, off: number, name: Uint8Array): boolean {
  const n = name.length;
  for (let i = 0; i < n; i++) if (b[off + i] !== name[i]) return false;
  const c = b[off + n];
  return !((c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 95);
}

function formatNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(3);
}

/** Display text of a property value. `plainNumbers`: an untyped number is a measure (quantities), not raw text. */
export function formatStepValue(v: StepValue, lang: Language, plainNumbers = false): string {
  switch (v.kind) {
    case 'string':
      return v.value;
    case 'number':
      return plainNumbers ? formatNumber(v.value) : v.raw;
    case 'enum':
      if (v.value === 'T') return lang === 'hu' ? 'Igen' : 'Yes';
      if (v.value === 'F') return lang === 'hu' ? 'Nem' : 'No';
      if (v.value === 'U') return lang === 'hu' ? 'Ismeretlen' : 'Unknown';
      return v.value;
    case 'typed':
      return v.inner.kind === 'number' ? formatNumber(v.inner.value) : v.inner.kind === 'typed' || v.inner.kind === 'ref' ? '—' : formatStepValue(v.inner, lang, true);
    case 'list':
      return v.items.length === 0 ? '—' : v.items.map((i) => formatStepValue(i, lang, plainNumbers)).join(', ');
    default:
      return '—';
  }
}

/** Argument that holds the value of a property / quantity line of this type; -1 = a kind without a single value. */
function valueArgOf(type: string): number {
  switch (type) {
    case 'IFCPROPERTYSINGLEVALUE':
    case 'IFCPROPERTYLISTVALUE':
    case 'IFCPROPERTYBOUNDEDVALUE':
    case 'IFCPROPERTYENUMERATEDVALUE':
      return 2;
    case 'IFCQUANTITYLENGTH':
    case 'IFCQUANTITYAREA':
    case 'IFCQUANTITYVOLUME':
    case 'IFCQUANTITYWEIGHT':
    case 'IFCQUANTITYCOUNT':
    case 'IFCQUANTITYTIME':
    case 'IFCQUANTITYNUMBER':
      return 3;
    default:
      return -1;
  }
}

/** The values of these quantities have no type of their own in the file: it follows from the kind of the quantity. */
const QUANTITY_TYPE: Record<string, string> = {
  IFCQUANTITYLENGTH: 'IFCLENGTHMEASURE', IFCQUANTITYAREA: 'IFCAREAMEASURE', IFCQUANTITYVOLUME: 'IFCVOLUMEMEASURE',
  IFCQUANTITYWEIGHT: 'IFCMASSMEASURE', IFCQUANTITYCOUNT: 'IFCCOUNTMEASURE', IFCQUANTITYTIME: 'IFCTIMEMEASURE', IFCQUANTITYNUMBER: 'IFCNUMERICMEASURE',
};

function scalarOf(v: StepValue): { value: IfcScalar; type?: string } {
  switch (v.kind) {
    case 'string':
      return { value: v.value };
    case 'number':
      return { value: Number.isFinite(v.value) ? v.value : null };
    case 'enum':
      return { value: v.value === 'T' ? true : v.value === 'F' ? false : v.value === 'U' ? 'UNKNOWN' : v.value };
    case 'typed':
      return { value: v.inner.kind === 'typed' ? null : scalarOf(v.inner).value, type: v.type.toUpperCase() };
    default:
      return { value: null };
  }
}

/** The value of a property or quantity line as the file has it; null for kinds without one (tables, references ...). */
function valueDataAt(index: StepIndex, off: number, type: string, unitOf: (id: number) => IfcUnitInfo | null, enumUnitOf: (id: number) => IfcUnitInfo | null): IfcValueData | null {
  const b = index.buffer;
  const arg = (n: number) => valueAt(b, argAt(b, off, n));
  const several = (parts: ReturnType<typeof scalarOf>[]) => {
    const types = new Set(parts.filter((p) => p.value !== null).map((p) => p.type));
    const [only] = types;
    return types.size === 1 && only ? { dataType: only } : {};
  };
  const withUnit = (at: number, n: number) => {
    const unit = unitOf(refAt(b, argAt(b, at, n)));
    return unit ? { unit } : {};
  };
  switch (type) {
    case 'IFCPROPERTYSINGLEVALUE': {
      const one = scalarOf(arg(2));
      return { kind: 'single', ...(one.type ? { dataType: one.type } : {}), value: one.value, ...withUnit(off, 3) };
    }
    case 'IFCPROPERTYLISTVALUE':
    case 'IFCPROPERTYENUMERATEDVALUE': {
      const list = arg(2);
      const parts = list.kind === 'list' ? list.items.map(scalarOf) : [];
      const isList = type === 'IFCPROPERTYLISTVALUE';
      // the unit of an enumerated value stands in the enumeration it is chosen from
      const unit = isList ? unitOf(refAt(b, argAt(b, off, 3))) : enumUnitOf(refAt(b, argAt(b, off, 3)));
      return { kind: isList ? 'list' : 'enumerated', ...several(parts), value: parts.map((p) => p.value), ...(unit ? { unit } : {}) };
    }
    case 'IFCPROPERTYBOUNDEDVALUE': {
      const [upper, lower, setPoint] = [scalarOf(arg(2)), scalarOf(arg(3)), scalarOf(arg(5))];
      return { kind: 'bounded', ...several([upper, lower, setPoint]), value: { lower: lower.value, upper: upper.value, setPoint: setPoint.value }, ...withUnit(off, 4) };
    }
    default: {
      const dataType = QUANTITY_TYPE[type];
      return dataType ? { kind: 'quantity', dataType, value: scalarOf(arg(3)).value, ...withUnit(off, 2) } : null;
    }
  }
}

export interface TextPropertySets {
  byElement: Map<number, IfcPropertySetInfo[]>;
  /** Relations read. */
  relations: number;
  /** The type object of every element that is linked to one. */
  typeOf: Map<number, IfcTypeInfo>;
  /** The type objects themselves by express id. */
  types: Map<number, IfcTypeInfo | null>;
  /** Material names of every element that has some, its own or those of its type. */
  materialsOf: Map<number, readonly string[]>;
  /** The same with the sets, layers, profiles and constituents, their names and categories. */
  materialDetailsOf: Map<number, readonly IfcMaterialInfo[]>;
  /** Units of the project by kind. */
  units: Record<string, IfcUnitInfo>;
  /** Was any property value read with its data? */
  hasPropertyData: boolean;
}

/** Kinds of material line that lead to one other line: the argument that names it (-1: a material itself, its name is argument 0). */
const MATERIAL_ONE: Record<string, number> = {
  IFCMATERIAL: -1,
  IFCMATERIALLAYERSETUSAGE: 0,
  IFCMATERIALLAYER: 0,
  IFCMATERIALLAYERWITHOFFSETS: 0,
  IFCMATERIALPROFILESETUSAGE: 0,
  IFCMATERIALPROFILESETUSAGETAPERING: 0,
  IFCMATERIALPROFILE: 2,
  IFCMATERIALPROFILEWITHOFFSETS: 2,
  IFCMATERIALCONSTITUENT: 2,
};
/** Kinds that hold a list of layers, profiles, constituents or materials: the argument with the list. */
const MATERIAL_MANY: Record<string, number> = { IFCMATERIALLIST: 0, IFCMATERIALLAYERSET: 0, IFCMATERIALPROFILESET: 2, IFCMATERIALCONSTITUENTSET: 2 };

/** The names of the materials a material line stands for (layers, profiles, constituents), each once, in file order. */
function createMaterialReader(index: StepIndex): (id: number) => readonly string[] {
  const b = index.buffer;
  const memo = new Map<number, readonly string[]>();
  /** The name of every material, read once: many sets share a material, and a copy of its name for each would fill the memory. */
  const alone = new Map<number, readonly string[]>();
  // a list is followed once on the way down (a set of layers holds no other set), so the work stays in line with the file size
  const read = (id: number, inList: boolean): readonly string[] => {
    for (let step = 0; step < 5; step++) {
      const off = index.offsetOf(id);
      if (off < 0) return [];
      const type = typeAt(b, off);
      const one = MATERIAL_ONE[type];
      if (one === -1) {
        let own = alone.get(id);
        if (!own) {
          const name = stringAt(b, argAt(b, off, 0))?.slice(0, MAX_MATERIAL_TEXT);
          alone.set(id, (own = name ? [name] : []));
        }
        return own;
      }
      if (one !== undefined) {
        id = refAt(b, argAt(b, off, one));
        continue;
      }
      const many = MATERIAL_MANY[type];
      if (many === undefined || inList) return [];
      let names = memo.get(id);
      if (!names) {
        const list: number[] = [];
        refListAt(b, argAt(b, off, many), list);
        const set = new Set<string>();
        for (const ref of new Set(list)) {
          for (const name of read(ref, true)) set.add(name);
          if (set.size >= MAX_MATERIALS) break;
        }
        names = [...set];
        memo.set(id, names);
      }
      return names;
    }
    return [];
  };
  const pairs = new Map<string, readonly string[]>();
  return (id) => {
    const start = read(id, false);
    const off = index.offsetOf(id);
    if (off < 0 || typeAt(b, off) !== 'IFCMATERIALPROFILESETUSAGETAPERING') return start;
    // a tapering profile has a set for each end; elements with the same two share the list
    const endId = refAt(b, argAt(b, off, 3));
    const end = read(endId, false);
    if (end.length === 0 || end === start) return start;
    const key = `${refAt(b, argAt(b, off, 0))} ${endId}`;
    let both = pairs.get(key);
    if (!both) pairs.set(key, (both = [...new Set([...start, ...end])].slice(0, MAX_MATERIALS)));
    return both;
  };
}

/**
 * Property sets and quantity sets of every element (IfcRelDefinesByProperties), read from the file text.
 * `pause` is awaited every few milliseconds of work with the fraction done.
 */
export async function readPropertySetsFromText(
  index: StepIndex,
  lang: Language,
  pause?: (fraction: number) => Promise<void>,
  schema = 'IFC4',
): Promise<TextPropertySets> {
  const b = index.buffer;
  const byElement = new Map<number, IfcPropertySetInfo[]>();
  const items = new Map<string, { item: IfcPropertyItem | null; no: number }>(); // identical lines -> one object
  const itemById = new Map<number, { item: IfcPropertyItem | null; no: number }>();
  const sets = new Map<string, IfcPropertySetInfo>(); // identical sets -> one object
  const setById = new Map<number, IfcPropertySetInfo | null>();
  const unitOf = createUnitReader(index);
  const enumUnits = new Map<number, IfcUnitInfo | null>();
  /** The unit of an IfcPropertyEnumeration. Read once: it stands behind the list of values, and many properties share one. */
  const enumUnitOf = (id: number): IfcUnitInfo | null => {
    let unit = enumUnits.get(id);
    if (unit === undefined) {
      const off = index.offsetOf(id);
      unit = off < 0 ? null : unitOf(refAt(b, argAt(b, off, 2)));
      enumUnits.set(id, unit);
    }
    return unit;
  };
  let units: Record<string, IfcUnitInfo> = {};
  let hasPropertyData = false;
  const refs: number[] = [];
  let relations = 0;
  let last = typeof performance !== 'undefined' ? performance.now() : 0;

  const itemOf = (id: number) => {
    let entry = itemById.get(id);
    if (entry !== undefined) return entry;
    const off = index.offsetOf(id);
    if (off < 0) return null;
    const key = rawLineAt(b, off);
    entry = items.get(key);
    if (entry === undefined) {
      const type = typeAt(b, off);
      const name = stringAt(b, argAt(b, off, 0));
      let item: IfcPropertyItem | null = null;
      if (name) {
        const arg = valueArgOf(type);
        const value = arg < 0 ? '—' : formatStepValue(valueAt(b, argAt(b, off, arg)), lang, arg === 3);
        const data = valueDataAt(index, off, type, unitOf, enumUnitOf);
        if (data) hasPropertyData = true;
        item = data ? { name, value, data } : { name, value };
      }
      entry = { item, no: items.size };
      items.set(key, entry);
    }
    itemById.set(id, entry);
    return entry;
  };

  const setOf = (id: number): IfcPropertySetInfo | null => {
    const known = setById.get(id);
    if (known !== undefined) return known;
    let result: IfcPropertySetInfo | null = null;
    const off = index.offsetOf(id);
    if (off >= 0) {
      const type = typeAt(b, off);
      const listArg = type === 'IFCPROPERTYSET' ? 4 : type === 'IFCELEMENTQUANTITY' ? 5 : -1;
      refs.length = 0;
      if (listArg >= 0 && refListAt(b, argAt(b, off, listArg), refs) && refs.length > 0) {
        const name = stringAt(b, argAt(b, off, 2)) || `${lang === 'hu' ? 'Tulajdonságok' : 'Properties'} #${id}`;
        const properties: IfcPropertyItem[] = [];
        let key = name;
        for (const ref of refs) {
          const entry = itemOf(ref);
          if (!entry || !entry.item) continue;
          properties.push(entry.item);
          key += '\u0001' + entry.no;
        }
        if (properties.length > 0) {
          result = sets.get(key) ?? null;
          if (!result) {
            result = { name, properties };
            sets.set(key, result);
          }
        }
      }
    }
    setById.set(id, result);
    return result;
  };

  const typeOf = new Map<number, IfcTypeInfo>();
  const typeIdOf = new Map<number, number>();
  const types = new Map<number, IfcTypeInfo | null>();
  const typeInfo = (id: number): IfcTypeInfo | null => {
    let info = types.get(id);
    if (info === undefined) {
      const off = index.offsetOf(id);
      info = null;
      if (off >= 0) {
        // IfcTypeObject: GlobalId, OwnerHistory, Name, Description, ApplicableOccurrence, HasPropertySets
        const own: number[] = [];
        refListAt(b, argAt(b, off, 5), own);
        info = { name: stringAt(b, argAt(b, off, 2)) ?? '', propertySets: [...new Set(own)].map(setOf).filter((s) => s !== null), ...readTypePredefined(index, off, schema) };
      }
      types.set(id, info);
    }
    return info;
  };
  const materialNames = createMaterialReader(index);
  const materialsOf = new Map<number, readonly string[]>();
  const materialDetails = createMaterialDetailReader(index);
  const materialDetailsOf = new Map<number, readonly IfcMaterialInfo[]>();
  const severalDetails = new Map<number, Set<IfcMaterialInfo>>();
  const gathered = new Map<number, Set<string>>();

  const { count, offsets } = index;
  const members: number[] = [];
  for (let k = 0; k < count; k++) {
    if ((k & 4095) === 0 && pause && typeof performance !== 'undefined' && performance.now() - last > 16) {
      await pause(k / count);
      last = performance.now();
    }
    const off = offsets[k];
    if (b[off + 3] === 80 /* P */ && isKeyword(b, off, PROJECT)) units = readProjectUnits(index, index.ids[k], unitOf);
    if (b[off + 3] !== 82 /* R */) continue;
    if (isKeyword(b, off, REL_TYPE)) {
      const typeId = refAt(b, argAt(b, off, 5));
      const info = typeId < 0 ? null : typeInfo(typeId);
      members.length = 0;
      if (!info || !refListAt(b, argAt(b, off, 4), members)) continue;
      for (const eid of members) {
        typeOf.set(eid, info);
        typeIdOf.set(eid, typeId);
      }
      continue;
    }
    if (isKeyword(b, off, REL_MATERIAL)) {
      const materialId = refAt(b, argAt(b, off, 5));
      const names = materialNames(materialId);
      const details = materialDetails(materialId);
      members.length = 0;
      if (!refListAt(b, argAt(b, off, 4), members)) continue;
      if (details.length > 0) {
        for (const eid of members) {
          const before = materialDetailsOf.get(eid);
          if (!before) materialDetailsOf.set(eid, details);
          else if (before !== details) {
            let all = severalDetails.get(eid);
            if (!all) severalDetails.set(eid, (all = new Set(before)));
            for (const info of details) if (all.size < MAX_MATERIALS) all.add(info);
          }
        }
      }
      if (names.length === 0) continue;
      for (const eid of members) {
        const before = materialsOf.get(eid);
        if (!before) materialsOf.set(eid, names);
        else if (before !== names) {
          // a second assignment: from here on the names are gathered in a set, turned into a list once at the end
          let all = gathered.get(eid);
          if (!all) gathered.set(eid, (all = new Set(before)));
          for (const name of names) {
            if (all.size >= MAX_MATERIALS) break;
            all.add(name);
          }
        }
      }
      continue;
    }
    if (!isKeyword(b, off, REL_DEFINES)) continue;
    relations++;
    const setId = refAt(b, argAt(b, off, 5));
    if (setId < 0) continue;
    members.length = 0;
    if (!refListAt(b, argAt(b, off, 4), members)) continue;
    const set = setOf(setId);
    if (!set) continue;
    for (const eid of members) {
      const list = byElement.get(eid);
      if (list) list.push(set);
      else byElement.set(eid, [set]);
    }
  }
  for (const [eid, names] of gathered) materialsOf.set(eid, [...names]);
  for (const [eid, details] of severalDetails) materialDetailsOf.set(eid, [...details]);
  // an element without materials of its own has those of its type
  for (const [eid, typeId] of typeIdOf) {
    const names = materialsOf.has(eid) ? undefined : materialsOf.get(typeId);
    if (names) materialsOf.set(eid, names);
    const details = materialDetailsOf.has(eid) ? undefined : materialDetailsOf.get(typeId);
    if (details) materialDetailsOf.set(eid, details);
  }
  return { byElement, relations, typeOf, types, materialsOf, materialDetailsOf, units, hasPropertyData };
}

export interface TextElementHeader {
  /** Upper-case entity name (`IFCWALL`). */
  type: string;
  name: string;
  globalId: string;
  objectType: string;
}

/** Entity name, Name, GlobalId and ObjectType of a product line (the first attributes of every IfcObject). */
export function readElementHeader(index: StepIndex, id: number): TextElementHeader | null {
  const off = index.offsetOf(id);
  if (off < 0) return null;
  const b = index.buffer;
  return {
    type: typeAt(b, off),
    globalId: stringAt(b, argAt(b, off, 0)) ?? '',
    name: stringAt(b, argAt(b, off, 2)) ?? '',
    objectType: stringAt(b, argAt(b, off, 4)) ?? '',
  };
}

const BODY_NAMES = new Set(['', 'BODY', 'FACETATION']);
const HALF_SPACES = new Set(['IFCHALFSPACESOLID', 'IFCPOLYGONALBOUNDEDHALFSPACE', 'IFCBOXEDHALFSPACE']);

/**
 * Tells whether an element's body is made only of circles swept along a line: extrusions of a circle or a tube
 * profile, swept disks (bars, pipes), the same cut by planes or placed through a mapped item. The engine draws these
 * with a regular polygon in place of the circle, so their mesh volume is low by a known factor.
 * Anything else (other profiles, revolved or faceted shapes, a round part together with a flat one) answers false.
 */
export function createRoundBodyTest(index: StepIndex): (elementId: number) => boolean {
  const b = index.buffer;
  const itemMemo = new Map<number, boolean>();
  const repMemo = new Map<number, boolean | null>();
  const shapeMemo = new Map<number, boolean>(); // many elements may share one shape with a long list
  const refs: number[] = [];

  const roundItem = (id: number, depth: number): boolean => {
    const known = itemMemo.get(id);
    if (known !== undefined) return known;
    let round = false;
    const off = index.offsetOf(id);
    if (off >= 0 && depth < 8) {
      const type = typeAt(b, off);
      if (type === 'IFCEXTRUDEDAREASOLID') {
        const profile = index.offsetOf(refAt(b, argAt(b, off, 0)));
        const pt = profile >= 0 ? typeAt(b, profile) : '';
        round = pt === 'IFCCIRCLEPROFILEDEF' || pt === 'IFCCIRCLEHOLLOWPROFILEDEF';
      } else if (type === 'IFCSWEPTDISKSOLID') {
        round = true;
      } else if (type === 'IFCBOOLEANCLIPPINGRESULT' || type === 'IFCBOOLEANRESULT') {
        const second = index.offsetOf(refAt(b, argAt(b, off, 2)));
        const op = rawLineAt(b, off);
        round =
          /\(\s*\.DIFFERENCE\./i.test(op) &&
          second >= 0 &&
          HALF_SPACES.has(typeAt(b, second)) &&
          roundItem(refAt(b, argAt(b, off, 1)), depth + 1);
      } else if (type === 'IFCMAPPEDITEM') {
        const map = index.offsetOf(refAt(b, argAt(b, off, 0)));
        round = map >= 0 && roundRepresentation(refAt(b, argAt(b, map, 1)), depth + 1) === true;
      }
    }
    itemMemo.set(id, round);
    return round;
  };

  /** true: a body made of round solids only; false: a body with something else in it; null: not a body (axis, box...). */
  const roundRepresentation = (id: number, depth: number): boolean | null => {
    const known = repMemo.get(id);
    if (known !== undefined) return known;
    let result: boolean | null = false;
    const off = index.offsetOf(id);
    if (off >= 0) {
      const name = (stringAt(b, argAt(b, off, 1)) ?? '').toUpperCase();
      if (!BODY_NAMES.has(name)) result = null;
      else {
        const items: number[] = [];
        result = refListAt(b, argAt(b, off, 3), items) && items.length > 0 && items.every((item) => roundItem(item, depth));
      }
    }
    repMemo.set(id, result);
    return result;
  };

  const roundShape = (shape: number): boolean => {
    if (shape < 0 || typeAt(b, shape) !== 'IFCPRODUCTDEFINITIONSHAPE') return false;
    refs.length = 0;
    if (!refListAt(b, argAt(b, shape, 2), refs)) return false;
    let bodies = 0;
    for (const rep of refs.slice()) {
      const r = roundRepresentation(rep, 0);
      if (r === false) return false;
      if (r === true) bodies++;
    }
    return bodies > 0;
  };

  return (elementId: number) => {
    const off = index.offsetOf(elementId);
    if (off < 0) return false;
    // IfcProduct: GlobalId, OwnerHistory, Name, Description, ObjectType, ObjectPlacement, Representation
    const id = refAt(b, argAt(b, off, 6));
    let round = shapeMemo.get(id);
    if (round === undefined) {
      round = roundShape(index.offsetOf(id));
      shapeMemo.set(id, round);
    }
    return round;
  };
}
