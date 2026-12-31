// The materials of an IFC file with everything the file says of them: the set and its name, its layers, profiles or
// constituents with their own names and categories, and the material of each. The plain list of names is in ifcText.ts.
import type { IfcMaterialInfo, IfcMaterialPart } from '../types/bim';
import { argAt, refAt, refListAt, stringAt, typeAt, type StepIndex } from './stepText';

/** An object has at most this many assignments and a set this many parts: no real one comes near, a file made to be slow would. */
export const MAX_MATERIALS = 256;
/** Longer than any real name. */
export const MAX_MATERIAL_TEXT = 4000;

type Kind = IfcMaterialInfo['kind'];
/** Sets: the arguments with the parts and with the name of the set (-1: it has none). */
const SET: Record<string, [Kind, number, number]> = {
  IFCMATERIALLIST: ['list', 0, -1],
  IFCMATERIALLAYERSET: ['layers', 0, 1],
  IFCMATERIALPROFILESET: ['profiles', 2, 0],
  IFCMATERIALCONSTITUENTSET: ['constituents', 2, 0],
};
/** Parts: the arguments with the material, the name and the category. IFC2X3 has only layers, which end before both texts. */
const PART: Record<string, [Kind, number, number, number]> = {
  IFCMATERIALLAYER: ['layers', 0, 3, 5],
  IFCMATERIALLAYERWITHOFFSETS: ['layers', 0, 3, 5],
  IFCMATERIALPROFILE: ['profiles', 2, 0, 5],
  IFCMATERIALPROFILEWITHOFFSETS: ['profiles', 2, 0, 5],
  IFCMATERIALCONSTITUENT: ['constituents', 2, 0, 4],
};
/** The use of a set by an element; the set is argument 0, a tapering profile has the set of its other end in argument 3. */
const USAGE = /^IFCMATERIAL(LAYERSETUSAGE|PROFILESETUSAGE(TAPERING)?)$/;

/**
 * Reads what a material line stands for: nothing when it is missing or no material, two sets for a tapering profile, else one.
 * Every line is read once and shared.
 */
export function createMaterialDetailReader(index: StepIndex): (id: number) => readonly IfcMaterialInfo[] {
  const b = index.buffer;
  const parts = new Map<number, { kind: Kind; part: IfcMaterialPart } | null>();
  const materials = new Map<number, IfcMaterialPart['material'] | null>();
  const memo = new Map<number, readonly IfcMaterialInfo[]>();
  /** An empty text ('') is kept: checks tell it from one that is not given ($). */
  const text = (off: number, n: number) => (n < 0 ? undefined : stringAt(b, argAt(b, off, n))?.slice(0, MAX_MATERIAL_TEXT));
  const named = (off: number, name: number, category: number) => {
    const n = text(off, name);
    const c = text(off, category);
    return { ...(n !== undefined ? { name: n } : {}), ...(c !== undefined ? { category: c } : {}) };
  };

  const materialOf = (id: number) => {
    let material = materials.get(id);
    if (material === undefined) {
      const off = index.offsetOf(id);
      material = off >= 0 && typeAt(b, off) === 'IFCMATERIAL' ? named(off, 0, 2) : null;
      materials.set(id, material);
    }
    return material;
  };
  /** A layer, profile or constituent, or a bare material in a list. */
  const partOf = (id: number) => {
    let entry = parts.get(id);
    if (entry === undefined) {
      const off = index.offsetOf(id);
      const spec = off < 0 ? undefined : PART[typeAt(b, off)];
      if (spec) {
        const [kind, at, name, category] = spec;
        const material = materialOf(refAt(b, argAt(b, off, at)));
        entry = { kind, part: { ...named(off, name, category), ...(material ? { material } : {}) } };
      } else {
        const material = materialOf(id);
        entry = material ? { kind: 'list', part: { material } } : null;
      }
      parts.set(id, entry);
    }
    return entry;
  };
  const read = (id: number): IfcMaterialInfo | null => {
    const off = index.offsetOf(id);
    if (off < 0) return null;
    const set = SET[typeAt(b, off)];
    if (!set) {
      const alone = partOf(id);
      return alone && { kind: alone.kind === 'list' ? 'material' : alone.kind, parts: [alone.part] };
    }
    const [kind, at, nameAt] = set;
    const refs: number[] = [];
    refListAt(b, argAt(b, off, at), refs);
    const list: IfcMaterialPart[] = [];
    for (const ref of refs) {
      if (list.length >= MAX_MATERIALS) break;
      const entry = partOf(ref);
      if (entry?.kind === kind) list.push(entry.part);
    }
    const name = text(off, nameAt);
    return { kind, ...(name !== undefined ? { name } : {}), parts: list };
  };
  const known = (id: number): readonly IfcMaterialInfo[] => {
    let infos = memo.get(id);
    if (!infos) {
      const info = read(id);
      memo.set(id, (infos = info ? [info] : []));
    }
    return infos;
  };
  return (id) => {
    // many files have a usage of its own for every element: what counts is the set behind it, read once
    const off = index.offsetOf(id);
    const usage = off < 0 ? '' : typeAt(b, off);
    if (!USAGE.test(usage)) return known(id);
    const start = known(refAt(b, argAt(b, off, 0)));
    if (usage !== 'IFCMATERIALPROFILESETUSAGETAPERING') return start;
    const end = known(refAt(b, argAt(b, off, 3)));
    return end.length === 0 || end === start ? start : [...start, ...end];
  };
}
