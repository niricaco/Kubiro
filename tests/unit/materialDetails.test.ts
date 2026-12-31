import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseIfcFile } from '../../src/engine/ifcParser';
import { readPropertySetsFromText } from '../../src/engine/ifcText';
import { indexStepFile } from '../../src/engine/stepText';
import { loadModels } from '../../src/cli/loadModel';
import { elementInfo, findObject, listElements, listObjects, modelInfo } from '../../src/extensions/host';
import type { LoadedIfcModel } from '../../src/types/bim';

// two walls (Wall A #35, Wall B #36); more lines are added in front of the last ENDSEC
const base = readFileSync('tests/fixtures/storeys.ifc', 'utf8');
const load = async (lines: string, schema = 'IFC4'): Promise<LoadedIfcModel> => {
  const text = base.replace(/FILE_SCHEMA\s*\(\('[^']*'\)\)/, `FILE_SCHEMA(('${schema}'))`);
  const at = text.lastIndexOf('ENDSEC;');
  return (await parseIfcFile(new TextEncoder().encode(text.slice(0, at) + lines + text.slice(at)), 'sets.ifc', 1, null, false)).model;
};
const wall = (m: LoadedIfcModel, name: string) => [...m.elements.values()].find((e) => e.name === name)!;
const details = (m: LoadedIfcModel, name: string) => elementInfo(wall(m, name), m).materialDetails;

const LAYERS = `#110=IFCMATERIAL('Concrete C30',$,'concrete');
#111=IFCMATERIAL('Rock wool',$,$);
#112=IFCMATERIALLAYER(#110,0.2,$,'Core',$,'LoadBearing',$);
#113=IFCMATERIALLAYER(#111,0.1,$,'Insulation',$,'Thermal',50);
#114=IFCMATERIALLAYER($,0.02,.T.,'Air gap',$,$,$);
#115=IFCMATERIALLAYERSET((#112,#113,#114),'Outer wall 320','x');
#116=IFCMATERIALLAYERSETUSAGE(#115,.AXIS2.,.POSITIVE.,0.,$);
#117=IFCRELASSOCIATESMATERIAL('r2',#5,$,$,(#35),#116);
`;
const LAYER_SET = {
  kind: 'layers',
  name: 'Outer wall 320',
  parts: [
    { name: 'Core', category: 'LoadBearing', material: { name: 'Concrete C30', category: 'concrete' } },
    { name: 'Insulation', category: 'Thermal', material: { name: 'Rock wool' } },
    { name: 'Air gap' },
  ],
};

describe('names and categories of material sets and their parts', () => {
  it('IFC4: layers with their set, through its usage', async () => {
    const m = await load(LAYERS);
    expect(details(m, 'Wall A')).toEqual([LAYER_SET]);
    expect(elementInfo(wall(m, 'Wall A'), m).materials).toEqual(['Concrete C30', 'Rock wool']); // as before
    expect(details(m, 'Wall B')).toBeUndefined();
    expect(modelInfo(m)).toMatchObject({ materialStatus: 'read', materialDetailStatus: 'read' });
  });

  it('IFC4: profiles and constituents, those of the type for an element without its own', async () => {
    const m = await load(`#110=IFCMATERIAL('S355',$,'steel');
#111=IFCMATERIALPROFILE('Flange',$,#110,#19,1,'Main');
#112=IFCMATERIALPROFILESET('IPE 200',$,(#111),$);
#113=IFCMATERIALPROFILESETUSAGE(#112,5,$);
#114=IFCRELASSOCIATESMATERIAL('r1',#5,$,$,(#35),#113);
#115=IFCMATERIALCONSTITUENT('Frame',$,#110,0.4,'Framing');
#116=IFCMATERIALCONSTITUENTSET('Window parts',$,(#115));
#117=IFCWALLTYPE('t1',#5,'T',$,$,$,$,$,$,.STANDARD.);
#118=IFCRELDEFINESBYTYPE('r2',#5,$,$,(#35,#36),#117);
#119=IFCRELASSOCIATESMATERIAL('r3',#5,$,$,(#117),#116);
`);
    const material = { name: 'S355', category: 'steel' };
    expect(details(m, 'Wall A')).toEqual([{ kind: 'profiles', name: 'IPE 200', parts: [{ name: 'Flange', category: 'Main', material }] }]);
    expect(details(m, 'Wall B')).toEqual([{ kind: 'constituents', name: 'Window parts', parts: [{ name: 'Frame', category: 'Framing', material }] }]);
  });

  it('IFC2X3: layers and materials without the texts that came later, a list, a single material and a single layer', async () => {
    const m = await load(
      `#110=IFCMATERIAL('Brick');
#111=IFCMATERIAL('Plaster');
#112=IFCMATERIALLAYER(#110,0.3,$);
#113=IFCMATERIALLAYERSET((#112),'Brick wall');
#114=IFCMATERIALLAYERSETUSAGE(#113,.AXIS2.,.POSITIVE.,0.);
#115=IFCRELASSOCIATESMATERIAL('r1',#5,$,$,(#35),#114);
#116=IFCMATERIALLIST((#110,#111));
#117=IFCRELASSOCIATESMATERIAL('r2',#5,$,$,(#36),#116);
#118=IFCRELASSOCIATESMATERIAL('r3',#5,$,$,(#36),#111);
#119=IFCRELASSOCIATESMATERIAL('r4',#5,$,$,(#36),#112);
`,
      'IFC2X3',
    );
    expect(modelInfo(m).ifcSchema).toBe('IFC2X3');
    expect(details(m, 'Wall A')).toEqual([{ kind: 'layers', name: 'Brick wall', parts: [{ material: { name: 'Brick' } }] }]);
    expect(details(m, 'Wall B')).toEqual([
      { kind: 'list', parts: [{ material: { name: 'Brick' } }, { material: { name: 'Plaster' } }] },
      { kind: 'material', parts: [{ material: { name: 'Plaster' } }] },
      { kind: 'layers', parts: [{ material: { name: 'Brick' } }] },
    ]);
  });

  it('IFC4: a tapering profile has the set of its start and that of its end', async () => {
    const m = await load(`#110=IFCMATERIAL('S355',$,'steel');
#111=IFCMATERIAL('S460',$,'steel');
#112=IFCMATERIALPROFILE('Start',$,#110,#19,$,$);
#113=IFCMATERIALPROFILE('End',$,#111,#19,$,'Main');
#114=IFCMATERIALPROFILESET('HEB 300',$,(#112),$);
#115=IFCMATERIALPROFILESET('HEB 200',$,(#113),$);
#116=IFCMATERIALPROFILESETUSAGETAPERING(#114,5,$,#115,5);
#117=IFCRELASSOCIATESMATERIAL('r1',#5,$,$,(#35),#116);
#118=IFCMATERIALPROFILESETUSAGETAPERING(#114,5,$,#114,5);
#119=IFCRELASSOCIATESMATERIAL('r2',#5,$,$,(#36),#118);
`);
    const start = { kind: 'profiles', name: 'HEB 300', parts: [{ name: 'Start', material: { name: 'S355', category: 'steel' } }] };
    expect(details(m, 'Wall A')).toEqual([start, { kind: 'profiles', name: 'HEB 200', parts: [{ name: 'End', category: 'Main', material: { name: 'S460', category: 'steel' } }] }]);
    expect(elementInfo(wall(m, 'Wall A'), m).materials).toEqual(['S355', 'S460']);
    expect(details(m, 'Wall B')).toEqual([start]);
    expect(elementInfo(wall(m, 'Wall B'), m).materials).toEqual(['S355']);
  });

  it('tells an empty text from one that is not given', async () => {
    const m = await load(`#110=IFCMATERIAL('',$,'');
#111=IFCMATERIALLAYER(#110,0.2,$,'',$,$,$);
#112=IFCMATERIALLAYERSET((#111),'',$);
#113=IFCRELASSOCIATESMATERIAL('r1',#5,$,$,(#35),#112);
`);
    expect(details(m, 'Wall A')).toEqual([{ kind: 'layers', name: '', parts: [{ name: '', material: { name: '', category: '' } }] }]);
  });

  it('come with a list of elements only when asked for, and with objects also without a shape', async () => {
    const m = await load(`${LAYERS}#120=IFCWALL('0000000000000000000120',#5,'No shape',$,$,$,$,$,$);
#121=IFCRELASSOCIATESMATERIAL('r5',#5,$,$,(#120,#36),#115);
`);
    for (const e of listElements([m], { include: ['materials'] })) expect(e).not.toHaveProperty('materialDetails');
    const list = listElements([m], { include: ['materialDetails'] });
    expect(list.map((e) => e.materialDetails)).toEqual([[LAYER_SET], [LAYER_SET]]);
    expect(list[0]).not.toHaveProperty('materials');
    expect(list[0].materialDetails![0]).toBe(list[1].materialDetails![0]); // shared within one answer
    const id = `${m.id}:120`;
    expect(findObject([m], id)?.materialDetails).toEqual([LAYER_SET]);
    expect(listObjects([m], { types: ['IFCWALL'], hasShape: false }).map((o) => o.materialDetails)).toEqual([[LAYER_SET]]);
  });

  it('belong to the module that asked: changing them changes nothing for the next one', async () => {
    const m = await load(LAYERS);
    const mine = details(m, 'Wall A')!;
    mine[0].parts[0].material!.name = 'changed';
    mine[0].parts[0].name = 'changed';
    mine[0].parts.pop();
    expect(details(m, 'Wall A')).toEqual([LAYER_SET]);
  });

  it('tells a file without materials from a format where they are not looked for', async () => {
    expect(modelInfo(await load('')).materialDetailStatus).toBe('none');
    const [mesh] = await loadModels(['tests/fixtures/two-boxes.obj']);
    expect(modelInfo(mesh).materialDetailStatus).toBe('unsupported');
  });

  describe('with files that are broken or made to be slow', () => {
    const read = async (lines: string[]) => {
      const index = indexStepFile(new TextEncoder().encode(`DATA;\n${lines.join('\n')}\nENDSEC;\n`));
      let best = Infinity;
      let result!: Awaited<ReturnType<typeof readPropertySetsFromText>>;
      for (let i = 0; i < 3; i++) {
        const start = performance.now();
        result = await readPropertySetsFromText(index, 'en');
        best = Math.min(best, performance.now() - start);
      }
      return { of: result.materialDetailsOf, best };
    };
    const rel = (id: number, element: number, material: number) => `#${id}=IFCRELASSOCIATESMATERIAL('r',$,$,$,(#${element}),#${material});`;

    it('leaves out what is missing, refers to itself or is of another kind', async () => {
      const { of } = await read([
        `#1=IFCMATERIALLAYERSET((#1,#2,#99,#3),'S');`,
        `#2=IFCMATERIALCONSTITUENT('C',$,#4,$,$);`,
        `#3=IFCMATERIALLAYER(#98,1.,$,'L',$,$,$);`,
        `#4=IFCMATERIAL('M',$,$);`,
        `#5=IFCMATERIALLAYERSETUSAGE(#5,.AXIS2.,.POSITIVE.,0.,$);`,
        rel(10, 20, 1),
        rel(11, 21, 97),
        rel(12, 22, 5),
      ]);
      expect([...of]).toEqual([[20, [{ kind: 'layers', name: 'S', parts: [{ name: 'L' }] }]]]);
    });

    it('a usage for every element shares the one set behind it', async () => {
      const lines = Array.from({ length: 256 }, (_, i) => `#${100 + i}=IFCMATERIALLAYER($,1.,$,'L${i}',$,$,$);`);
      lines.push(`#1=IFCMATERIALLAYERSET((${Array.from({ length: 256 }, (_, i) => `#${100 + i}`).join(',')}),'S',$);`);
      for (let i = 0; i < 20_000; i++) lines.push(`#${100_000 + i}=IFCMATERIALLAYERSETUSAGE(#1,.AXIS2.,.POSITIVE.,0.,$);`, rel(200_000 + i, 300_000 + i, 100_000 + i));
      const { of, best } = await read(lines);
      expect(of.size).toBe(20_000);
      expect(of.get(300_000)![0]).toBe(of.get(319_999)![0]);
      expect(best).toBeLessThan(400);
    });

    it('stops at 256 parts and 256 assignments', async () => {
      const lines = [`#1=IFCMATERIAL('M',$,$);`, `#2=IFCMATERIALLIST((${Array(50_000).fill('#1').join(',')}));`, rel(3, 20, 2)];
      for (let i = 0; i < 20_000; i++) lines.push(`#${100_000 + i}=IFCMATERIAL('M${i}',$,$);`, rel(200_000 + i, 21, 100_000 + i));
      const { of, best } = await read(lines);
      expect(of.get(20)![0].parts).toHaveLength(256);
      expect(of.get(21)).toHaveLength(256);
      expect(best).toBeLessThan(400);
    });

    it('long names behind many sets are read once, not again for every set', async () => {
      const refs = Array.from({ length: 256 }, (_, i) => `#${100 + i}`).join(',');
      const lines = Array.from({ length: 256 }, (_, i) => `#${100 + i}=IFCMATERIAL('${String(i).padEnd(4000, 'x')}',$,$);`);
      for (let i = 0; i < 1000; i++) lines.push(`#${100_000 + i}=IFCMATERIALLIST((${refs}));`, rel(200_000 + i, 300_000 + i, 100_000 + i));
      const index = indexStepFile(new TextEncoder().encode(`DATA;\n${lines.join('\n')}\nENDSEC;\n`)); // 2.4 MB, 1 GB of names when copied per set
      const before = process.memoryUsage().heapUsed;
      const start = performance.now();
      const { materialsOf, materialDetailsOf } = await readPropertySetsFromText(index, 'en');
      const time = performance.now() - start;
      const memory = process.memoryUsage().heapUsed - before;
      expect(materialsOf.get(300_999)).toHaveLength(256);
      expect(materialDetailsOf.get(300_999)![0].parts).toHaveLength(256);
      expect(memory).toBeLessThan(150e6);
      expect(time).toBeLessThan(1000);
    });
  });
});
