// Units of an IFC file, read from the file text: the project's units and the unit a single property may name for itself.
import type { IfcUnitInfo } from '../types/bim';
import { argAt, refAt, refListAt, typeAt, valueAt, type StepIndex, type StepValue } from './stepText';

const PREFIX: Record<string, number> = {
  EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3, HECTO: 1e2, DECA: 1e1,
  DECI: 1e-1, CENTI: 1e-2, MILLI: 1e-3, MICRO: 1e-6, NANO: 1e-9, PICO: 1e-12, FEMTO: 1e-15, ATTO: 1e-18,
};
/** A real project names a few dozen units, a real derived unit has a handful of parts. */
const MAX_UNITS = 256;
const MAX_PARTS = 16;

const textOf = (v: StepValue): string => (v.kind === 'string' || v.kind === 'enum' ? v.value : '');
const numberOf = (v: StepValue): number | null => (v.kind === 'number' ? v.value : v.kind === 'typed' && v.inner.kind === 'number' ? v.inner.value : null);
const usable = (f: number | null | undefined): f is number => typeof f === 'number' && Number.isFinite(f) && f !== 0;

/**
 * Reads unit lines by id. A unit made of others waits for those on a list of its own, not on the call stack, so a long chain
 * is as good as a short one; every unit is worked out once, and one that leads back to itself has no factor.
 */
export function createUnitReader(index: StepIndex): (id: number) => IfcUnitInfo | null {
  const b = index.buffer;
  const memo = new Map<number, IfcUnitInfo | null>();
  const done = new Set<number>();

  /** Offsets of the parts of a derived unit; none when there are more than any real one has. */
  const partsOf = (off: number): number[] => {
    const parts: number[] = [];
    refListAt(b, argAt(b, off, 0), parts);
    return parts.length > MAX_PARTS ? [] : parts.map((part) => index.offsetOf(part));
  };
  const measureOf = (off: number) => index.offsetOf(refAt(b, argAt(b, off, 3)));

  /** The units that must be known before this one. */
  const needs = (id: number): number[] => {
    const off = index.offsetOf(id);
    const type = off < 0 ? '' : typeAt(b, off);
    if (type === 'IFCDERIVEDUNIT') return partsOf(off).map((p) => (p < 0 ? -1 : refAt(b, argAt(b, p, 0))));
    const measure = type === 'IFCCONVERSIONBASEDUNIT' ? measureOf(off) : -1;
    return measure < 0 ? [] : [refAt(b, argAt(b, measure, 1))];
  };

  const read = (id: number): IfcUnitInfo | null => {
    const off = index.offsetOf(id);
    if (off < 0) return null;
    const arg = (n: number) => valueAt(b, argAt(b, off, n));
    const type = textOf(arg(1));
    switch (typeAt(b, off)) {
      case 'IFCSIUNIT': {
        const prefix = textOf(arg(2));
        const base = textOf(arg(3));
        const power = base.startsWith('SQUARE_') ? 2 : base.startsWith('CUBIC_') ? 3 : 1; // MILLI SQUARE_METRE is mm², not a thousandth of a m²
        const factor = (prefix ? PREFIX[prefix] ** power : 1) * (base === 'GRAM' ? 1e-3 : 1);
        return { type, name: prefix ? `${prefix} ${base}` : base, ...(usable(factor) ? { factor } : {}), ...(base === 'DEGREE_CELSIUS' ? { offset: 273.15 } : {}) };
      }
      case 'IFCCONVERSIONBASEDUNIT': {
        const measure = measureOf(off);
        const value = measure < 0 ? null : numberOf(valueAt(b, argAt(b, measure, 0)));
        const base = measure < 0 ? null : memo.get(refAt(b, argAt(b, measure, 1)));
        const factor = value !== null && base?.factor !== undefined && base.offset === undefined ? value * base.factor : null;
        return { type, name: textOf(arg(2)), ...(usable(factor) ? { factor } : {}) };
      }
      case 'IFCCONVERSIONBASEDUNITWITHOFFSET': // a scale with another zero (Fahrenheit): named, not converted
      case 'IFCCONTEXTDEPENDENTUNIT':
        return { type, name: textOf(arg(2)) };
      case 'IFCDERIVEDUNIT': {
        const parts = partsOf(off);
        let factor: number | null = parts.length > 0 ? 1 : null;
        const names: string[] = [];
        for (const p of parts) {
          const unit = p < 0 ? null : memo.get(refAt(b, argAt(b, p, 0)));
          const exponent = p < 0 ? null : numberOf(valueAt(b, argAt(b, p, 1)));
          // a difference of temperatures has no zero: K and °C count the same here
          factor = factor !== null && unit?.factor !== undefined && exponent !== null ? factor * unit.factor ** exponent : null;
          if (unit) names.push(exponent === 1 || exponent === null ? unit.name : `${unit.name}^${exponent}`);
        }
        const own = textOf(arg(2));
        return { type: type === 'USERDEFINED' && own ? own : type, name: names.join(' ').slice(0, 200), ...(usable(factor) ? { factor } : {}) };
      }
      case 'IFCMONETARYUNIT':
        return { type: 'MONETARYUNIT', name: textOf(arg(0)) };
      default:
        return null;
    }
  };

  return (id) => {
    if (id < 0) return null;
    const waiting = memo.has(id) ? [] : [id];
    while (waiting.length > 0) {
      const next = waiting[waiting.length - 1];
      if (!memo.has(next)) {
        memo.set(next, null); // met again before it is worked out: a circle
        const missing = needs(next).filter((n) => n >= 0 && !memo.has(n));
        waiting.push(...missing);
        if (missing.length > 0) continue;
      }
      waiting.pop();
      if (!done.has(next)) {
        done.add(next);
        memo.set(next, read(next));
      }
    }
    return memo.get(id) ?? null;
  };
}

/** The units of the project by kind (LENGTHUNIT, AREAUNIT, THERMALTRANSMITTANCEUNIT ...); `project` is the id of its line. */
export function readProjectUnits(index: StepIndex, project: number, unitOf: (id: number) => IfcUnitInfo | null): Record<string, IfcUnitInfo> {
  const b = index.buffer;
  const units: Record<string, IfcUnitInfo> = {};
  const off = index.offsetOf(project);
  const assignment = off < 0 ? -1 : index.offsetOf(refAt(b, argAt(b, off, 8)));
  if (assignment < 0 || typeAt(b, assignment) !== 'IFCUNITASSIGNMENT') return units;
  const list: number[] = [];
  refListAt(b, argAt(b, assignment, 0), list);
  for (const id of list.slice(0, MAX_UNITS)) {
    const unit = unitOf(id);
    if (unit && /^[A-Z][A-Z0-9_]*$/.test(unit.type) && !Object.hasOwn(units, unit.type)) units[unit.type] = unit;
  }
  return units;
}

/** The kind of unit a value of this IFC type is counted in ("IFCPOSITIVELENGTHMEASURE" -> "LENGTHUNIT"); null for texts, counts, ratios ... */
export function unitTypeOf(dataType: string): string | null {
  const m = /^IFC(?:POSITIVE|NONNEGATIVE)?([A-Z]+)MEASURE$/.exec(dataType);
  if (dataType === 'IFCTHERMALCONDUCTIVITYMEASURE') return 'THERMALCONDUCTANCEUNIT'; // the two that IFC names differently
  if (dataType === 'IFCSECTIONALAREAINTEGRALMEASURE') return 'SECTIONAREAINTEGRALUNIT';
  return !m || /RATIO$|^(COUNT|NUMERIC|CONTEXTDEPENDENT|DESCRIPTIVE|PH)$/.test(m[1]) ? null : `${m[1]}UNIT`;
}
