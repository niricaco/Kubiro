import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseIfcFile } from '../../src/engine/ifcParser';
import { readPropertySetsFromText } from '../../src/engine/ifcText';
import { createUnitReader } from '../../src/engine/ifcUnits';
import { indexStepFile } from '../../src/engine/stepText';
import { loadModels } from '../../src/cli/loadModel';
import { elementInfo, listElements, modelInfo } from '../../src/extensions/host';
import type { LoadedIfcModel } from '../../src/types/bim';

// two walls (Wall A #35, Wall B #36), project units #12
const base = readFileSync('tests/fixtures/storeys.ifc', 'utf8');
const UNITS = '#12=IFCUNITASSIGNMENT((#11));';
const load = async (lines: string, change = (s: string) => s, lang: 'en' | 'hu' = 'en'): Promise<LoadedIfcModel> => {
  const at = base.lastIndexOf('ENDSEC;');
  return (await parseIfcFile(new TextEncoder().encode(change(base.slice(0, at) + lines + base.slice(at))), 'data.ifc', 1, null, false, undefined, lang)).model;
};
const wall = (m: LoadedIfcModel, name: string) => elementInfo([...m.elements.values()].find((e) => e.name === name)!, m.units);

const UNIT_LINES = `#200=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#201=IFCSIUNIT(*,.AREAUNIT.,.MILLI.,.SQUARE_METRE.);
#202=IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0);
#203=IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(25.4),#200);
#204=IFCCONVERSIONBASEDUNIT(#202,.LENGTHUNIT.,'inch',#203);
#205=IFCSIUNIT(*,.THERMODYNAMICTEMPERATUREUNIT.,$,.DEGREE_CELSIUS.);
#206=IFCSIUNIT(*,.POWERUNIT.,$,.WATT.);
#207=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);
#208=IFCSIUNIT(*,.THERMODYNAMICTEMPERATUREUNIT.,$,.KELVIN.);
#209=IFCDERIVEDUNITELEMENT(#206,1);
#210=IFCDERIVEDUNITELEMENT(#207,-1);
#211=IFCDERIVEDUNITELEMENT(#208,-1);
#212=IFCDERIVEDUNIT((#209,#210,#211),.THERMALTRANSMITTANCEUNIT.,$);
#213=IFCSIUNIT(*,.MASSUNIT.,.KILO.,.GRAM.);
`;
const PROPERTIES = `#100=IFCPROPERTYSINGLEVALUE('U',$,IFCTHERMALTRANSMITTANCEMEASURE(0.123456789),$);
#101=IFCPROPERTYSINGLEVALUE('External',$,IFCBOOLEAN(.T.),$);
#102=IFCPROPERTYSINGLEVALUE('Known',$,IFCLOGICAL(.U.),$);
#103=IFCPROPERTYSINGLEVALUE('Empty',$,$,$);
#104=IFCPROPERTYSINGLEVALUE('Pipe',$,IFCPOSITIVELENGTHMEASURE(2.),#204);
#105=IFCPROPERTYBOUNDEDVALUE('Range',$,IFCTHERMODYNAMICTEMPERATUREMEASURE(40.),IFCTHERMODYNAMICTEMPERATUREMEASURE(5.),$,$);
#106=IFCPROPERTYENUMERATION('E',(IFCLABEL('NEW'),IFCLABEL('OLD')),$);
#107=IFCPROPERTYENUMERATEDVALUE('Status',$,(IFCLABEL('NEW')),#106);
#108=IFCPROPERTYLISTVALUE('Mixed',$,(IFCLABEL('a'),IFCINTEGER(3)),$);
#109=IFCPROPERTYTABLEVALUE('Table',$,$,$,$,$,$,$);
#110=IFCPROPERTYSET('p1',#5,'Pset',$,(#100,#101,#102,#103,#104,#105,#107,#108,#109));
#111=IFCRELDEFINESBYPROPERTIES('r1',#5,$,$,(#35),#110);
#112=IFCQUANTITYLENGTH('Length',$,$,1234.56789,$);
#113=IFCQUANTITYCOUNT('Pieces',$,$,4.,$);
#114=IFCELEMENTQUANTITY('q1',#5,'Qto',$,$,(#112,#113));
#115=IFCRELDEFINESBYPROPERTIES('r2',#5,$,$,(#35,#36),#114);
`;
const withUnits = (s: string) => s.replace(UNITS, '#12=IFCUNITASSIGNMENT((#200,#201,#205,#212,#213));');

describe('property values as the file has them', () => {
  it('come with their type, unrounded, in the unit of the property or else of the project', async () => {
    const m = await load(UNIT_LINES + PROPERTIES, withUnits);
    const a = wall(m, 'Wall A');
    const data = Object.fromEntries(a.properties.map((p) => [p.name, p.data]));
    const celsius = { type: 'THERMODYNAMICTEMPERATUREUNIT', name: 'DEGREE_CELSIUS', factor: 1, offset: 273.15 };
    expect(data.U).toEqual({
      kind: 'single',
      dataType: 'IFCTHERMALTRANSMITTANCEMEASURE',
      value: 0.123456789,
      unit: { type: 'THERMALTRANSMITTANCEUNIT', name: 'WATT SQUARE_METRE^-1 KELVIN^-1', factor: 1 },
    });
    expect(data.External).toEqual({ kind: 'single', dataType: 'IFCBOOLEAN', value: true });
    expect(data.Known).toEqual({ kind: 'single', dataType: 'IFCLOGICAL', value: 'UNKNOWN' });
    expect(data.Empty).toEqual({ kind: 'single', value: null });
    expect(data.Pipe).toMatchObject({ dataType: 'IFCPOSITIVELENGTHMEASURE', value: 2, unit: { name: 'inch' } });
    expect((data.Pipe!.value as number) * data.Pipe!.unit!.factor!).toBeCloseTo(0.0508, 12);
    expect(data.Range).toEqual({ kind: 'bounded', dataType: 'IFCTHERMODYNAMICTEMPERATUREMEASURE', value: { lower: 5, upper: 40, setPoint: null }, unit: celsius });
    expect(data.Status).toEqual({ kind: 'enumerated', dataType: 'IFCLABEL', value: ['NEW'] });
    expect(data.Mixed).toEqual({ kind: 'list', value: ['a', 3] });
    expect(data.Table).toBeUndefined();
    expect(data.Length).toEqual({ kind: 'quantity', dataType: 'IFCLENGTHMEASURE', value: 1234.56789, unit: { type: 'LENGTHUNIT', name: 'MILLI METRE', factor: 0.001 } });
    expect(data.Pieces).toEqual({ kind: 'quantity', dataType: 'IFCCOUNTMEASURE', value: 4 });
    // the text for display is as it was
    expect(a.properties.find((p) => p.name === 'Length')!.value).toBe('1234.568');

    const info = modelInfo(m);
    expect(info).toMatchObject({ propertyDataStatus: 'read', ifcSchema: 'IFC4' });
    expect(info.units!.AREAUNIT.factor).toBeCloseTo(1e-6, 15); // mm², not a thousandth of a m²
    expect(info.units!.MASSUNIT.factor).toBeCloseTo(1, 12);
  });

  it('do not depend on the language', async () => {
    const m = await load(PROPERTIES, undefined, 'hu');
    const p = wall(m, 'Wall A').properties.find((x) => x.name === 'External')!;
    expect([p.value, p.data!.value]).toEqual(['Igen', true]);
  });

  it('are in the list only when asked for, one object for elements that share a set', async () => {
    const m = await load(PROPERTIES);
    for (const e of listElements([m])) expect(e).not.toHaveProperty('properties');
    const [a, b] = listElements([m], { include: ['properties'] });
    expect(a.properties).toEqual(wall(m, 'Wall A').properties);
    expect(b.properties!.map((p) => p.name)).toEqual(['Length', 'Pieces']);
    expect(b.properties![0]).toBe(a.properties!.find((p) => p.name === 'Length'));
  });

  it('a unit that leads back to itself, is missing or cannot be converted has no factor', async () => {
    const m = await load(
      `#200=IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(2.),#201);
#201=IFCCONVERSIONBASEDUNIT($,.LENGTHUNIT.,'loop',#200);
#202=IFCCONTEXTDEPENDENTUNIT($,.AREAUNIT.,'tatami');
#203=IFCQUANTITYLENGTH('L',$,$,1.,$);
#204=IFCQUANTITYAREA('A',$,$,1.,$);
#205=IFCQUANTITYVOLUME('V',$,$,1.,$);
#206=IFCELEMENTQUANTITY('q',#5,'Q',$,$,(#203,#204,#205));
#207=IFCRELDEFINESBYPROPERTIES('r',#5,$,$,(#35),#206);
`,
      (s) => s.replace(UNITS, '#12=IFCUNITASSIGNMENT((#201,#202,#999));'),
    );
    expect(wall(m, 'Wall A').properties.map((p) => p.data!.unit)).toEqual([{ type: 'LENGTHUNIT', name: 'loop' }, { type: 'AREAUNIT', name: 'tatami' }, undefined]);
  });
});

describe('predefined types', () => {
  const own = (s: string) => s.replace("'Wall A',$,$,#14,#22,$,$)", "'Wall A',$,'Green wall',#14,#22,$,.USERDEFINED.)");
  const TYPE = `#300=IFCWALLTYPE('t1',#5,'T',$,$,$,$,$,'Special',.USERDEFINED.);
#301=IFCRELDEFINESBYTYPE('r1',#5,$,$,(#36),#300);
`;

  it('are given for the element and for its type, not mixed', async () => {
    const m = await load(TYPE, own);
    expect(wall(m, 'Wall A')).toMatchObject({ predefinedType: 'USERDEFINED', objectType: 'Green wall' });
    const b = wall(m, 'Wall B');
    expect(b).not.toHaveProperty('predefinedType');
    expect(b.typeInfo).toMatchObject({ predefinedType: 'USERDEFINED', elementType: 'Special' });
    expect(modelInfo(m).predefinedTypeStatus).toBe('read');
    expect(listElements([m])[0]).not.toHaveProperty('predefinedType');
    expect(listElements([m], { include: ['predefinedType'] })[0]).toMatchObject({ predefinedType: 'USERDEFINED', objectType: 'Green wall' });
  });
});

it('a file without such data is told from a format where it is not looked for', async () => {
  expect(modelInfo(await load(''))).toMatchObject({ propertyDataStatus: 'none', predefinedTypeStatus: 'none' });
  const [mesh] = await loadModels(['tests/fixtures/two-boxes.obj']);
  const info = modelInfo(mesh);
  expect(info).toMatchObject({ propertyDataStatus: 'unsupported', predefinedTypeStatus: 'unsupported' });
  expect(info).not.toHaveProperty('ifcSchema');
  expect(info).not.toHaveProperty('units');
});

describe('stays quick with files made to be slow', () => {
  const best = async (lines: string[]) => {
    const index = indexStepFile(new TextEncoder().encode(`DATA;\n${lines.join('\n')}\nENDSEC;\n`));
    let time = Infinity;
    for (let i = 0; i < 3; i++) {
      const start = performance.now();
      await readPropertySetsFromText(index, 'en');
      time = Math.min(time, performance.now() - start);
    }
    return time;
  };
  const refs = (from: number, n: number) => Array.from({ length: n }, (_, i) => `#${from + i}`).join(',');

  it('ten thousand properties that share one enumeration of fifty thousand values', async () => {
    const n = 10_000;
    const lines = [`#1=IFCPROPERTYENUMERATION('E',(${Array(50_000).fill("IFCLABEL('x')").join(',')}),#2);`, '#2=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);'];
    for (let i = 0; i < n; i++) lines.push(`#${10 + i}=IFCPROPERTYENUMERATEDVALUE('P${i}',$,(IFCLABEL('x')),#1);`);
    lines.push(`#3=IFCPROPERTYSET('p',$,'S',$,(${refs(10, n)}));`, "#4=IFCRELDEFINESBYPROPERTIES('r',$,$,$,(#9),#3);");
    expect(await best(lines)).toBeLessThan(1000);
  });

  it('a chain of twenty thousand units, the same from whichever end it is read', () => {
    const n = 20_000;
    const lines = ['#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);'];
    for (let i = 1; i <= n; i++) lines.push(`#${2 * i}=IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(${i === 1 ? '2.' : '1.'}),#${2 * i - 1});`, `#${2 * i + 1}=IFCCONVERSIONBASEDUNIT($,.LENGTHUNIT.,'u${i}',#${2 * i});`);
    const index = indexStepFile(new TextEncoder().encode(`DATA;\n${lines.join('\n')}\nENDSEC;\n`));
    const down = createUnitReader(index);
    const ids = [2 * n + 1, 2 * n - 19, 21, 3];
    expect(ids.map((id) => down(id)?.factor)).toEqual([2, 2, 2, 2]);
    const up = createUnitReader(index);
    expect([...ids].reverse().map((id) => up(id)?.factor)).toEqual([2, 2, 2, 2]);
  });

  it('derived units made of derived units, each named many times', async () => {
    const lines = ["#1=IFCPROJECT('g',$,$,$,$,$,$,$,#2);", `#2=IFCUNITASSIGNMENT((${refs(100, 200)}));`];
    for (let i = 0; i < 200; i++) {
      lines.push(`#${100 + i}=IFCDERIVEDUNIT((${Array(5000).fill(`#${400 + i}`).join(',')}),.FORCEUNIT.,$);`, `#${400 + i}=IFCDERIVEDUNITELEMENT(#${101 + i},1);`);
    }
    expect(await best(lines)).toBeLessThan(1000);
  });
});
