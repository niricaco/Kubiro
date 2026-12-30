// Where a product or type line keeps its PredefinedType. The place depends on the class and on the version of IFC;
// tests/unit/ifcPredefined.test.ts compares this with the schemas that web-ifc carries.
import { argAt, typeAt, valueAt, type StepIndex } from './stepText';

const place = (at: Record<number, string>): Map<string, number> => {
  const map = new Map<string, number>();
  for (const [n, names] of Object.entries(at)) for (const name of names.split(' ')) map.set(`IFC${name}`, Number(n));
  return map;
};

const IFC2X3 = place({ 8: 'COVERING FOOTING PILE RAILING SLAB', 9: 'ELEMENTASSEMBLY TENDON' });
/** IFC4 and later: argument 8 but for these; -1 = none, though argument 8 may hold another enumeration. */
const IFC4 = place({
  [-1]: 'BUILDING BUILDINGSTOREY SITE FACILITY FACILITYPART PROXY',
  7: 'ANNOTATION REFERENT ALIGNMENT',
  9: 'ELEMENTASSEMBLY SPACE TENDON TENDONANCHOR TENDONCONDUIT BRIDGE ROAD RAILWAY MARINEFACILITY',
  10: 'DOOR DOORSTANDARDCASE WINDOW WINDOWSTANDARDCASE GRID MECHANICALFASTENER BRIDGEPART ROADPART RAILWAYPART MARINEPART FACILITYPARTCOMMON',
  12: 'REINFORCINGBAR STAIRFLIGHT',
  17: 'REINFORCINGMESH',
});

/** Argument with the PredefinedType of a product of this class (upper case), or -1. */
export function predefinedTypeArg(type: string, schema: string): number {
  if (/^IFC2X/i.test(schema)) return IFC2X3.get(type) ?? -1;
  if (type.startsWith('IFCSTRUCTURAL')) return -1; // loads and analysis members are not drawn
  return IFC4.get(type) ?? 8;
}

/** The same for a type object (IfcWallType ...). */
export function typePredefinedTypeArg(type: string, schema: string): number {
  // IfcDoorStyle, IfcWindowStyle, a plain IfcTypeProduct; crews, labour ... are resources, not types of elements
  if (!type.endsWith('TYPE') || type.endsWith('RESOURCETYPE')) return -1;
  if (type === 'IFCFURNITURETYPE') return /^IFC2X/i.test(schema) ? -1 : 10;
  return 9;
}

const enumAt = (index: StepIndex, off: number, arg: number): string | undefined => {
  if (arg < 0) return undefined;
  const v = valueAt(index.buffer, argAt(index.buffer, off, arg));
  return v.kind === 'enum' ? v.value : undefined;
};

export function readPredefinedType(index: StepIndex, id: number, schema: string): string | undefined {
  const off = index.offsetOf(id);
  return off < 0 ? undefined : enumAt(index, off, predefinedTypeArg(typeAt(index.buffer, off), schema));
}

/** PredefinedType of a type object, and the ElementType that says what USERDEFINED stands for. */
export function readTypePredefined(index: StepIndex, off: number, schema: string): { predefinedType?: string; elementType?: string } {
  const type = typeAt(index.buffer, off);
  const predefinedType = enumAt(index, off, typePredefinedTypeArg(type, schema));
  const v = type.endsWith('TYPE') ? valueAt(index.buffer, argAt(index.buffer, off, 8)) : null;
  return { ...(predefinedType ? { predefinedType } : {}), ...(v?.kind === 'string' && v.value ? { elementType: v.value } : {}) };
}
