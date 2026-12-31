import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { predefinedTypeArg, typePredefinedTypeArg } from '../../src/engine/ifcPredefined';
import { parseIfcFile } from '../../src/engine/ifcParser';
import { unitTypeOf } from '../../src/engine/ifcUnits';
import { findObject } from '../../src/extensions/host';

// web-ifc describes every class of every version of IFC, with its attributes in the order of the file
interface Schema {
  classes: Map<string, string[]>;
  units: Set<string>;
  measures: string[];
}
const schemas = new Map<string, Schema>();
{
  let schema: Schema | null = null;
  let name = '';
  for (const line of readFileSync('node_modules/web-ifc/ifc-schema.d.ts', 'utf8').split('\n')) {
    const ns = /namespace (IFC\w+)/.exec(line);
    if (ns) schemas.set(ns[1], (schema = { classes: new Map(), units: new Set(), measures: [] }));
    const cls = /class (\w+)/.exec(line);
    if (cls) {
      name = cls[1];
      if (/^Ifc\w+Measure$/.test(name)) schema?.measures.push(name.toUpperCase());
    }
    const ctor = /constructor\((.*)\);/.exec(line);
    if (ctor && schema) schema.classes.set(name, ctor[1].replace(/\([^)]*\)/g, '').split(',').map((a) => a.trim().split(/[?:]/)[0]));
    const unit = (name === 'IfcUnitEnum' || name === 'IfcDerivedUnitEnum') && /static (\w+UNIT)\b/.exec(line);
    if (unit) schema?.units.add(unit[1]);
  }
}

/** Classes that no line of a file can have. */
const ABSTRACT = /^Ifc(ReinforcingElement|SpatialStructureElement|Context|StructuralActivity|StructuralAction|StructuralReaction|ConstructionResource(Type)?|WorkControl)$/;

describe('PredefinedType is read from the place the schema gives it', () => {
  for (const [version, { classes }] of schemas) {
    it(version, () => {
      const wrong: string[] = [];
      let products = 0;
      let types = 0;
      for (const [cls, attributes] of classes) {
        const at = attributes.indexOf('PredefinedType');
        const isType = attributes.includes('HasPropertySets');
        if (!isType && attributes[4] !== 'ObjectType') continue; // relations and property sets
        const arg = (isType ? typePredefinedTypeArg : predefinedTypeArg)(cls.toUpperCase(), version);
        // an argument behind the last attribute reads as empty
        const reads = arg >= attributes.length ? -1 : arg;
        if (reads !== at && !ABSTRACT.test(cls)) wrong.push(`${cls}: ${reads}, not ${at}`);
        if (at >= 0) isType ? types++ : products++;
      }
      expect(wrong).toEqual([]);
      expect(products).toBeGreaterThan(5);
      expect(types).toBeGreaterThan(70);
    });
  }

  it('covers all three versions', () => expect([...schemas.keys()]).toEqual(['IFC2X3', 'IFC4', 'IFC4X3']));
});

it('every measure leads to a kind of unit that IFC has, or to none', () => {
  const { units, measures } = schemas.get('IFC4X3')!;
  expect(units.size).toBeGreaterThan(50);
  const without = measures.filter((m) => {
    const unit = unitTypeOf(m);
    return !unit || !units.has(unit);
  });
  expect(without.sort()).toMatchInlineSnapshot(`
    [
      "IFCCONTEXTDEPENDENTMEASURE",
      "IFCCOUNTMEASURE",
      "IFCDESCRIPTIVEMEASURE",
      "IFCMONETARYMEASURE",
      "IFCNORMALISEDRATIOMEASURE",
      "IFCNUMERICMEASURE",
      "IFCPHMEASURE",
      "IFCPOSITIVERATIOMEASURE",
      "IFCRATIOMEASURE",
    ]
  `);
});

describe('objects that are not building elements', () => {
  const base = readFileSync('tests/fixtures/storeys.ifc', 'utf8');
  const guid = (n: number) => `0000000000000000000${n}`;
  const read = async (lines: string, schema = 'IFC4') => {
    const at = base.lastIndexOf('ENDSEC;');
    const text = (base.slice(0, at) + lines + base.slice(at)).replace(/FILE_SCHEMA\(\('IFC\w+'\)\)/, `FILE_SCHEMA(('${schema}'))`);
    return (await parseIfcFile(new TextEncoder().encode(text), 'objects.ifc', 1, null, false)).model;
  };

  it('events, tasks, inventories, systems, orders and resources have theirs, next to other enumerations', async () => {
    const m = await read(`#110=IFCEVENT('${guid(110)}',$,'E',$,$,$,$,.STARTEVENT.,.EVENTRULE.,$,$);
#111=IFCTASK('${guid(111)}',$,'T',$,$,$,$,$,$,.F.,$,$,.CONSTRUCTION.);
#112=IFCINVENTORY('${guid(112)}',$,'I',$,$,.ASSETINVENTORY.,$,$,$,$,$);
#113=IFCDISTRIBUTIONSYSTEM('${guid(113)}',$,'S',$,$,$,.HEATING.);
#114=IFCPROJECTORDER('${guid(114)}',$,'O',$,$,$,.WORKORDER.,$,$);
#115=IFCLABORRESOURCE('${guid(115)}',$,'L',$,$,$,$,$,$,$,.CARPENTRY.);
#116=IFCEVENT('${guid(116)}',$,'none',$,$,$,$,$,.EVENTRULE.,$,$);
#117=IFCPUMP('${guid(117)}',$,'P',$,$,#14,$,$,.CIRCULATOR.);
#118=IFCSITE('${guid(118)}',$,'site',$,$,#14,$,$,.ELEMENT.,$,$,$,$,$);
`);
    const typeOf = (n: number) => findObject([m], `${m.id}:${n}`)!.predefinedType;
    expect([110, 111, 112, 113, 114, 115, 116, 117, 118].map(typeOf)).toEqual([
      'STARTEVENT', 'CONSTRUCTION', 'ASSETINVENTORY', 'HEATING', 'WORKORDER', 'CARPENTRY', undefined, 'CIRCULATOR', undefined,
    ]);
  });

  it('IFC2X3 has them in other places', async () => {
    const m = await read(`#110=IFCPROJECTORDER('${guid(110)}',#5,'O',$,$,'1',.WORKORDER.,$);
#111=IFCTASK('${guid(111)}',#5,'T',$,$,'1',$,$,.F.,$);
#112=IFCSYSTEM('${guid(112)}',#5,'S',$,$);
`, 'IFC2X3');
    expect([110, 111, 112].map((n) => findObject([m], `${m.id}:${n}`)!.predefinedType)).toEqual(['WORKORDER', undefined, undefined]);
  });
});
