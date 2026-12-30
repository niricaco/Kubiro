import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { predefinedTypeArg, typePredefinedTypeArg } from '../../src/engine/ifcPredefined';
import { unitTypeOf } from '../../src/engine/ifcUnits';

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

describe('PredefinedType is read from the place the schema gives it', () => {
  for (const [version, { classes }] of schemas) {
    it(version, () => {
      const wrong: string[] = [];
      let products = 0;
      let types = 0;
      for (const [cls, attributes] of classes) {
        if (attributes[0] !== 'GlobalId' || cls.startsWith('IfcStructural') || cls.endsWith('ResourceType')) continue; // never an element or its type
        const at = attributes.indexOf('PredefinedType');
        const isType = attributes.includes('HasPropertySets');
        if (!isType && !attributes.includes('ObjectPlacement')) continue;
        const arg = (isType ? typePredefinedTypeArg : predefinedTypeArg)(cls.toUpperCase(), version);
        // an argument behind the last attribute reads as empty; IfcReinforcingElement and the like are abstract
        const reads = arg >= attributes.length ? -1 : arg;
        if (reads !== at && !/^Ifc(ReinforcingElement|SpatialStructureElement)$/.test(cls)) wrong.push(`${cls}: ${reads}, not ${at}`);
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
