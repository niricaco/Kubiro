import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { readIfcObjects, textArgs } from '../../src/engine/ifcObjects';
import { parseIfcFile } from '../../src/engine/ifcParser';
import { indexStepFile } from '../../src/engine/stepText';
import { loadModels } from '../../src/cli/loadModel';
import { elementInfo, findObject, listElements, listObjects, modelInfo } from '../../src/extensions/host';
import type { LoadedIfcModel } from '../../src/types/bim';

// two walls (Wall A #35, Wall B #36) in storeys; more lines are added in front of the last ENDSEC
const base = readFileSync('tests/fixtures/storeys.ifc', 'utf8');
const load = async (lines: string, change = (s: string) => s): Promise<LoadedIfcModel> => {
  const at = base.lastIndexOf('ENDSEC;');
  return (await parseIfcFile(new TextEncoder().encode(change(base.slice(0, at) + lines + base.slice(at))), 'objects.ifc', 1, null, false)).model;
};
const guid = (n: number) => `0000000000000000000${String(n).padStart(3, '0')}`;
const LINES = `#100=IFCELEMENTASSEMBLY('${guid(100)}',#5,'Frame',$,$,$,$,'F-1',$,.TRUSS.);
#101=IFCRELAGGREGATES('${guid(101)}',#5,$,$,#100,(#35));
#102=IFCGROUP('${guid(102)}',#5,'Fire walls',$,$);
#103=IFCRELASSIGNSTOGROUP('${guid(103)}',#5,$,$,(#35,#36,#35),$,#102);
#104=IFCOPENINGELEMENT('${guid(104)}',#5,'Hole',$,$,$,$,$,.OPENING.);
#105=IFCRELVOIDSELEMENT('${guid(105)}',#5,$,$,#36,#104);
#106=IFCSPACE('${guid(106)}',#5,'101','Meeting room',$,$,$,'Big room',.ELEMENT.,.INTERNAL.,$);
#107=IFCPROPERTYSINGLEVALUE('Seats',$,IFCINTEGER(12),$);
#108=IFCPROPERTYSET('${guid(108)}',#5,'Pset_Room',$,(#107));
#109=IFCRELDEFINESBYPROPERTIES('${guid(109)}',#5,$,$,(#106),#108);
#110=IFCCLASSIFICATION($,$,$,'Uniclass',$,$,$);
#111=IFCCLASSIFICATIONREFERENCE($,'EF_25','Walls',#110,$,$);
#112=IFCCLASSIFICATIONREFERENCE($,'EF_25_10','Outer walls',#111,$,$);
#113=IFCRELASSOCIATESCLASSIFICATION('${guid(113)}',#5,$,$,(#35,#120),#112);
#114=IFCRELASSOCIATESCLASSIFICATION('${guid(114)}',#5,$,$,(#36),#110);
#120=IFCWALLTYPE('${guid(120)}',#5,'Type',$,$,$,$,$,$,.STANDARD.);
#121=IFCRELDEFINESBYTYPE('${guid(121)}',#5,$,$,(#36),#120);
`;

describe('what an IFC file says of its objects', () => {
  let m: LoadedIfcModel;
  const wall = (name: string) => elementInfo([...m.elements.values()].find((e) => e.name === name)!, m);
  beforeAll(async () => {
    m = await load(LINES, (s) => s.replace("'Wall A',$,$,#14,#22,$,$)", "'Wall A','Outside','Brick',#14,#22,'T-7',$)"));
  });

  it('gives an element its attributes, classifications and what it is a part of', () => {
    const a = wall('Wall A');
    expect(a.attributes).toEqual({ GlobalId: '3YvctVUKr0kugbFTf53O9L', Name: 'Wall A', Description: 'Outside', ObjectType: 'Brick', Tag: 'T-7' });
    expect(a.classifications).toEqual([{ system: 'Uniclass', code: 'EF_25_10', name: 'Outer walls', parentCodes: ['EF_25'] }]);
    expect(a.partOf).toEqual(
      expect.arrayContaining([
        { relation: 'aggregates', id: `${m.id}:100`, type: 'IFCELEMENTASSEMBLY', name: 'Frame' },
        { relation: 'group', id: `${m.id}:102`, type: 'IFCGROUP', name: 'Fire walls' },
        expect.objectContaining({ relation: 'container', type: 'IFCBUILDINGSTOREY' }),
      ]),
    );
    expect(a.partOf).toHaveLength(3); // named twice in the group, listed once
    const b = wall('Wall B');
    expect(b.classifications).toEqual([{ system: 'Uniclass' }]);
    expect(b.typeInfo!.classifications).toEqual(a.classifications); // that of the type is not mixed into its own
  });

  it('lists objects without a shape, with their properties when asked for', () => {
    const [space] = listObjects([m], { types: ['IfcSpace'], include: ['properties'] });
    expect(space).toMatchObject({
      id: `${m.id}:106`,
      type: 'IFCSPACE',
      hasShape: false,
      predefinedType: 'INTERNAL',
      attributes: { Name: '101', Description: 'Meeting room', LongName: 'Big room' },
      properties: [{ set: 'Pset_Room', name: 'Seats', data: { value: 12, dataType: 'IFCINTEGER' } }],
    });
    expect(findObject([m], space.id)).toEqual(space);
    expect(listObjects([m], { types: ['IFCSPACE'] })[0]).not.toHaveProperty('properties');
    expect(listObjects([m], { types: ['IFCOPENINGELEMENT'] })[0].partOf).toEqual([{ relation: 'voids', id: `${m.id}:36`, type: 'IFCWALL', name: 'Wall B' }]);
    expect(listObjects([m], { hasShape: true }).map((o) => o.attributes.Name)).toEqual(['Wall A', 'Wall B']);
    const all = listObjects([m]);
    expect(all.map((o) => o.type)).not.toContain('IFCWALLTYPE');
    expect(all.some((o) => /^IFCREL|PROPERTYSET/.test(o.type))).toBe(false);
    expect([...listObjects([m], { limit: 2 }), ...listObjects([m], { offset: 2 })]).toEqual(all);
    expect(findObject([m], `${m.id}:9999`)).toBeNull();
  });

  it('keeps apart what the file says and what the viewer shows: an empty name, a class shown as another', async () => {
    const x = await load('', (s) => s.replace("'Wall A',$,$,#14", "$,$,$,#14").replace("IFCWALL('3ZvctVUKr0kugbFTf53O9L',#5,'Wall B',$,$,#32", "IFCFLOWSEGMENT('3ZvctVUKr0kugbFTf53O9L',#5,'Pipe',$,'IfcPipeSegment',#32"));
    const list = listElements([x], { include: ['attributes'] });
    const a = list.find((e) => e.guid === '3YvctVUKr0kugbFTf53O9L')!;
    const b = list.find((e) => e.guid === '3ZvctVUKr0kugbFTf53O9L')!;
    expect(a.name).not.toBe('');
    expect(a.attributes).not.toHaveProperty('Name');
    expect(b.type).toBe('IFCPIPESEGMENT');
    expect(findObject([x], b.id)).toMatchObject({ type: 'IFCFLOWSEGMENT', attributes: { Name: 'Pipe', ObjectType: 'IfcPipeSegment' } });
    expect(listObjects([x], { types: ['IfcFlowSegment'] })).toHaveLength(1);
  });

  it('adds them to the list of elements only when asked for', () => {
    const plain = listElements([m])[0];
    for (const key of ['attributes', 'classifications', 'partOf']) expect(plain).not.toHaveProperty(key);
    const [a] = listElements([m], { include: ['attributes', 'classifications', 'partOf'] });
    expect([a.attributes, a.classifications, a.partOf]).toEqual([wall('Wall A').attributes, wall('Wall A').classifications, wall('Wall A').partOf]);
  });

  it('tells what was found, what the file has not, and what was not looked for', async () => {
    expect(modelInfo(m)).toMatchObject({ attributeStatus: 'read', classificationStatus: 'read', partOfStatus: 'read' });
    expect(modelInfo(await load(''))).toMatchObject({ classificationStatus: 'none' });
    const [mesh] = await loadModels(['tests/fixtures/two-boxes.obj']);
    expect(modelInfo(mesh)).toMatchObject({ attributeStatus: 'unsupported', classificationStatus: 'unsupported', partOfStatus: 'unsupported' });
    expect(listObjects([mesh])).toEqual([]);
  });
});

it('Tag and LongName are read from the place the schema gives them, and no other text for them', () => {
  const wrong: string[] = [];
  let seen = 0;
  let version = '';
  let name = '';
  for (const line of readFileSync('node_modules/web-ifc/ifc-schema.d.ts', 'utf8').split('\n')) {
    version = /namespace (IFC\w+)/.exec(line)?.[1] ?? version;
    name = /class (\w+)/.exec(line)?.[1] ?? name;
    const ctor = /constructor\((.*)\);/.exec(line);
    if (!ctor) continue;
    const args = ctor[1].replace(/\([^)]*\)/g, '').split(',').map((a) => a.trim());
    const names = args.map((a) => a.split(/[?:]/)[0]);
    if (names[0] !== 'GlobalId' || !names.includes('ObjectType') || /^Ifc(Rel[A-Z]|SpatialElement|SpatialStructureElement|ExternalSpatialStructureElement|Context)/.test(name)) continue; // the last ones are abstract
    seen++;
    const at = textArgs(name.toUpperCase());
    // an argument behind the last one reads as empty (IfcZone has a LongName since IFC4)
    if ((at.longName < names.length ? at.longName : -1) !== names.indexOf('LongName')) wrong.push(`${version} ${name} LongName`);
    const tag = names.indexOf('Tag');
    // where there is no Tag, the place may be read when it can hold no text
    if (tag >= 0 ? at.tag !== tag : at.tag >= 0 && at.tag < args.length && /Ifc(Label|Text|Identifier)\b/.test(args[at.tag])) wrong.push(`${version} ${name} Tag`);
  }
  expect(wrong).toEqual([]);
  expect(seen).toBeGreaterThan(400);
});

describe('stays quick with files made to be slow', () => {
  const best = async (lines: string[]) => {
    const index = indexStepFile(new TextEncoder().encode(`DATA;\n${lines.join('\n')}\nENDSEC;\n`));
    let time = Infinity;
    let result!: Awaited<ReturnType<typeof readIfcObjects>>;
    for (let i = 0; i < 3; i++) {
      const start = performance.now();
      result = await readIfcObjects(index);
      time = Math.min(time, performance.now() - start);
    }
    return { time, ...result };
  };

  it('one object in fifty thousand groups', async () => {
    const lines = [`#1=IFCWALL('${guid(1)}',$,$,$,$,$,$,$,$);`];
    for (let i = 0; i < 50_000; i++) lines.push(`#${10 + 2 * i}=IFCGROUP('${guid(2)}',$,$,$,$);`, `#${11 + 2 * i}=IFCRELASSIGNSTOGROUP('${guid(3)}',$,$,$,(#1),$,#${10 + 2 * i});`);
    const r = await best(lines);
    expect(r.objects.get(1)!.partOf).toHaveLength(256);
    expect(r.time).toBeLessThan(1500);
  });

  it('a chain of fifty thousand references, and one that leads back to itself', async () => {
    const lines = [`#1=IFCWALL('${guid(1)}',$,$,$,$,$,$,$,$);`, "#2=IFCCLASSIFICATIONREFERENCE($,'loop','L',#2,$,$);", `#3=IFCRELASSOCIATESCLASSIFICATION('${guid(3)}',$,$,$,(#1),#2);`];
    for (let i = 0; i < 50_000; i++) lines.push(`#${10 + 2 * i}=IFCCLASSIFICATIONREFERENCE($,'c${i}',$,#${12 + 2 * i},$,$);`, `#${11 + 2 * i}=IFCRELASSOCIATESCLASSIFICATION('${guid(4)}',$,$,$,(#1),#${10 + 2 * i});`);
    const r = await best(lines);
    expect(r.objects.get(1)!.classifications).toHaveLength(256);
    expect(r.objects.get(1)!.classifications![0].parentCodes).toHaveLength(32);
    expect(r.time).toBeLessThan(1500);
  });
});
