import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseIfcFile } from '../../src/engine/ifcParser';
import { readPropertySetsFromText } from '../../src/engine/ifcText';
import { indexStepFile } from '../../src/engine/stepText';
import { elementDetails, quantitiesCsv, quantityRows } from '../../src/cli/queries';
import { searchElements } from '../../src/utils/elementSearch';
import { loadModels } from '../../src/cli/loadModel';
import { elementInfo, listElements, modelInfo } from '../../src/extensions/host';
import type { LoadedIfcModel } from '../../src/types/bim';

// two walls (Wall A #35, Wall B #36) of one type; more lines are added in front of the last ENDSEC
const base = readFileSync('tests/fixtures/storeys.ifc', 'utf8');
const load = async (lines: string): Promise<LoadedIfcModel> => {
  const at = base.lastIndexOf('ENDSEC;');
  return (await parseIfcFile(new TextEncoder().encode(base.slice(0, at) + lines + base.slice(at)), 'types.ifc', 1, null, false)).model;
};
const wall = (m: LoadedIfcModel, name: string) => [...m.elements.values()].find((e) => e.name === name)!;

const TYPE = `#100=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('EI 60'),$);
#101=IFCPROPERTYSET('p1',#5,'Pset_WallCommon',$,(#100));
#102=IFCWALLTYPE('t1',#5,'Basic Wall: 300',$,$,(#101),$,$,$,.STANDARD.);
#103=IFCRELDEFINESBYTYPE('r1',#5,$,$,(#35,#36),#102);
`;
const MATERIALS = `#110=IFCMATERIAL('Concrete',$,$);
#111=IFCMATERIAL('Mineral wool',$,$);
#112=IFCMATERIALLAYER(#110,0.2,$,$,$,$,$);
#113=IFCMATERIALLAYER(#111,0.1,$,$,$,$,$);
#114=IFCMATERIALLAYER(#110,0.05,$,$,$,$,$);
#115=IFCMATERIALLAYERSET((#112,#113,#114),'Set',$);
#116=IFCMATERIALLAYERSETUSAGE(#115,.AXIS2.,.POSITIVE.,0.,$);
#117=IFCRELASSOCIATESMATERIAL('r2',#5,$,$,(#35),#116);
#118=IFCMATERIAL('Steel',$,$);
#119=IFCMATERIALCONSTITUENT('Frame',$,#118,$,$);
#120=IFCMATERIALCONSTITUENTSET('Parts',$,(#119));
#121=IFCRELASSOCIATESMATERIAL('r3',#5,$,$,(#102),#120);
`;

describe('types and materials of IFC elements', () => {
  let m: LoadedIfcModel;
  beforeAll(async () => {
    m = await load(TYPE + MATERIALS);
  });

  it('are given with an element: the type with its properties, the materials of the element or else of its type', () => {
    const a = elementInfo(wall(m, 'Wall A'));
    expect(a.typeInfo).toEqual({
      name: 'Basic Wall: 300',
      properties: [{ set: 'Pset_WallCommon', name: 'FireRating', value: 'EI 60', data: { kind: 'single', dataType: 'IFCLABEL', value: 'EI 60' } }],
      predefinedType: 'STANDARD',
    });
    expect(a.materials).toEqual(['Concrete', 'Mineral wool']);
    expect(a.properties).toEqual([]); // what the type says is not mixed into the element's own properties
    expect(elementInfo(wall(m, 'Wall B')).materials).toEqual(['Steel']);
    expect(modelInfo(m)).toMatchObject({ typeStatus: 'read', materialStatus: 'read' });
  });

  it('are in the search, the quantities and the details of the command line', () => {
    expect(searchElements([m], 'material=wool').results.map((r) => r.element.name)).toEqual(['Wall A']);
    expect(searchElements([m], 'EI 60').total).toBe(2);
    const lines = quantitiesCsv(quantityRows([m])).split('\r\n');
    expect(lines[0]).toMatch(/"Quantities from file","Type","Materials","Note"$/); // new columns at the end: the others keep their place
    expect(lines.find((l) => l.includes('"Wall A"'))).toMatch(/,"Basic Wall: 300","Concrete; Mineral wool",""$/);
    expect(elementDetails(m, wall(m, 'Wall B'))).toMatchObject({
      materials: ['Steel'],
      type: { name: 'Basic Wall: 300', propertySets: [{ name: 'Pset_WallCommon', properties: { FireRating: 'EI 60' } }] },
    });
  });

  it('come with the list only when asked for', () => {
    for (const e of listElements([m])) {
      expect(e).not.toHaveProperty('typeInfo');
      expect(e).not.toHaveProperty('materials');
    }
    const list = listElements([m], { include: ['typeInfo', 'materials'] });
    expect(list.map((e) => [e.name, e.typeInfo?.name, e.materials])).toEqual([
      ['Wall A', 'Basic Wall: 300', ['Concrete', 'Mineral wool']],
      ['Wall B', 'Basic Wall: 300', ['Steel']],
    ]);
    expect(listElements([m], { include: ['materials'] })[0]).not.toHaveProperty('typeInfo');
  });

  it('reads a material list, a profile set and a material assigned directly, and adds up several assignments', async () => {
    const x = await load(`#110=IFCMATERIAL('Oak',$,$);
#111=IFCMATERIAL('Glue',$,$);
#112=IFCMATERIALLIST((#110,#111));
#113=IFCRELASSOCIATESMATERIAL('r1',#5,$,$,(#35),#112);
#114=IFCMATERIAL('S235',$,$);
#115=IFCMATERIALPROFILE('P',$,#114,#19,$,$);
#116=IFCMATERIALPROFILESET('PS',$,(#115),$);
#117=IFCMATERIALPROFILESETUSAGE(#116,5,$);
#118=IFCRELASSOCIATESMATERIAL('r2',#5,$,$,(#36),#117);
#119=IFCRELASSOCIATESMATERIAL('r3',#5,$,$,(#35),#114);
`);
    expect(wall(x, 'Wall A').materials).toEqual(['Oak', 'Glue', 'S235']);
    expect(wall(x, 'Wall B').materials).toEqual(['S235']);
    expect(modelInfo(x)).toMatchObject({ typeStatus: 'none', materialStatus: 'read' });
  });

  it('tells a file without any from a format where they are not looked for', async () => {
    const none = await load('');
    expect(modelInfo(none)).toMatchObject({ typeStatus: 'none', materialStatus: 'none' });
    expect(elementInfo(wall(none, 'Wall A'))).not.toHaveProperty('materials');
    const [mesh] = await loadModels(['tests/fixtures/two-boxes.obj']);
    expect(modelInfo(mesh)).toMatchObject({ typeStatus: 'unsupported', materialStatus: 'unsupported' });
  });

  it('survives links to lines that are missing or refer to themselves', async () => {
    const at = base.lastIndexOf('ENDSEC;');
    const text = `${base.slice(0, at)}#102=IFCWALLTYPE('t1',#5,$,$,$,(#999),$,$,$,.STANDARD.);
#103=IFCRELDEFINESBYTYPE('r1',#5,$,$,(#35),#102);
#104=IFCRELDEFINESBYTYPE('r2',#5,$,$,(#36),#998);
#110=IFCMATERIALLIST((#110,#997));
#111=IFCRELASSOCIATESMATERIAL('r3',#5,$,$,(#35),#110);
${base.slice(at)}`;
    const read = await readPropertySetsFromText(indexStepFile(new TextEncoder().encode(text)), 'en');
    expect([...read.typeOf]).toEqual([[35, { name: '', propertySets: [], predefinedType: 'STANDARD' }]]);
    expect(read.materialsOf.size).toBe(0);
  });

  describe('stays quick with files made to be slow', () => {
    const refs = (from: number, n: number, step = 1) => Array.from({ length: n }, (_, i) => `#${from + i * step}`).join(',');
    /** Reads the lines and gives the best time of three: a busy machine must not fail the test. */
    const read = async (lines: string[]) => {
      const index = indexStepFile(new TextEncoder().encode(`DATA;\n${lines.join('\n')}\nENDSEC;\n`));
      let best = Infinity;
      let result!: Awaited<ReturnType<typeof readPropertySetsFromText>>;
      for (let i = 0; i < 3; i++) {
        const start = performance.now();
        result = await readPropertySetsFromText(index, 'en');
        best = Math.min(best, performance.now() - start);
      }
      return { ...result, best };
    };

    it('a list of a hundred references to itself', async () => {
      const r = await read([`#1=IFCMATERIALLIST((${Array(100).fill('#1').join(',')}));`, `#2=IFCRELASSOCIATESMATERIAL('r',$,$,$,(#9),#1);`]);
      expect(r.materialsOf.size).toBe(0);
      expect(r.best).toBeLessThan(200);
    });

    it('lists that hold lists, six levels of ten', async () => {
      const lines = Array.from({ length: 10 }, (_, i) => `#${100 + i}=IFCMATERIAL('M${i}',$,$);`);
      for (let level = 1; level <= 6; level++) for (let i = 0; i < 10; i++) lines.push(`#${100 + level * 10 + i}=IFCMATERIALLIST((${refs(90 + level * 10, 10)}));`);
      lines.push(`#1=IFCRELASSOCIATESMATERIAL('r',$,$,$,(#9),#160);`, `#2=IFCRELASSOCIATESMATERIAL('r',$,$,$,(#8),#110);`);
      const r = await read(lines);
      expect(r.materialsOf.get(8)).toHaveLength(10);
      expect(r.best).toBeLessThan(200);
    });

    it('twenty thousand assignments to one element', async () => {
      const lines: string[] = [];
      for (let i = 0; i < 20_000; i++) lines.push(`#${100_000 + i}=IFCMATERIAL('M${i}',$,$);`, `#${200_000 + i}=IFCRELASSOCIATESMATERIAL('r',$,$,$,(#9),#${100_000 + i});`);
      const r = await read(lines);
      expect(r.materialsOf.get(9)).toHaveLength(256);
      expect(r.best).toBeLessThan(200);
    });

    it('a type that names the same property set over and over', async () => {
      const r = await read([
        `#1=IFCPROPERTYSINGLEVALUE('A',$,IFCLABEL('x'),$);`,
        `#2=IFCPROPERTYSET('p',$,'P',$,(#1));`,
        `#3=IFCWALLTYPE('t',$,'T',$,$,(${Array(5000).fill('#2').join(',')}),$,$,$,.STANDARD.);`,
        `#4=IFCRELDEFINESBYTYPE('r',$,$,$,(#9),#3);`,
      ]);
      expect(r.typeOf.get(9)?.propertySets).toHaveLength(1);
      expect(r.best).toBeLessThan(200);
    });
  });
});
