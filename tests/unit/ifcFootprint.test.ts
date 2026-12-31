import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseIfcFile } from '../../src/engine/ifcParser';
import { createPlanReader } from '../../src/engine/ifcFootprint';
import { createPlacementReader } from '../../src/engine/ifcPlacement';
import { indexStepFile } from '../../src/engine/stepText';
import { listSpaces, modelInfo } from '../../src/extensions/host';

const base = readFileSync('tests/fixtures/storeys.ifc', 'utf8');
const guid = (n: number) => `0000000000000000000${String(n).padStart(3, '0')}`;
const load = async (lines: string, text = base) => {
  const at = text.lastIndexOf('ENDSEC;');
  const { model, modelOffset: o } = await parseIfcFile(new TextEncoder().encode(text.slice(0, at) + lines + text.slice(at)), 'rooms.ifc', 1, null, false);
  model.originOffset = [o.x, o.y, o.z]; // as the app does
  return model;
};
/** The same file with a millimetre as its unit; its numbers stay. */
const milli = base.replace(/#11=IFCSIUNIT\(.*?\);/, '#11=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);');

/** A room turned by 90° on a storey at 3: placed at 10, 20 there. */
const place = `#200=IFCCARTESIANPOINT((10.,20.,0.));
#201=IFCDIRECTION((0.,1.,0.));
#202=IFCAXIS2PLACEMENT3D(#200,$,#201);
#203=IFCLOCALPLACEMENT(#32,#202);
#204=IFCCARTESIANPOINT((0.,0.,0.));
#205=IFCBOUNDINGBOX(#204,4.,5.,2.6);
#206=IFCSHAPEREPRESENTATION(#10,'Box','BoundingBox',(#205));
`;
const points = (from: number, list: number[][]) => list.map(([x, y], i) => `#${from + i}=IFCCARTESIANPOINT((${x.toFixed(3)},${y.toFixed(3)}));\n`).join('');
/** L-shaped, and a hole in it. */
const L = [[0, 0], [4, 0], [4, 2], [2, 2], [2, 5], [0, 5]];
const HOLE = [[0.5, 0.5], [1, 0.5], [1, 1], [0.5, 1]];
const lines = `${points(210, L)}${points(220, HOLE)}#230=IFCPOLYLINE((#210,#211,#212,#213,#214,#215,#210));
#231=IFCPOLYLINE((#220,#221,#222,#223,#220));
`;
const space = (id: number, representations: string) => `#${id - 1}=IFCPRODUCTDEFINITIONSHAPE($,$,(${representations}));
#${id}=IFCSPACE('${guid(id)}',#5,'${id}',$,$,#203,#${id - 1},$,.ELEMENT.,.INTERNAL.,$);
`;
const inViewer = (o: readonly number[], corners: number[][], floor = 3, unit = 1) =>
  // turned by 90°: x, y of the room is -y, x of the storey; the viewer has x, height, -y
  corners.map(([x, y]) => [(10 - y) * unit + o[0], floor * unit + o[1], -(20 + x) * unit + o[2]].map((v) => expect.closeTo(v, 5)));

describe('plan outline and height of a room without a body', () => {
  it('come from its footprint and its box, where the viewer shows the building', async () => {
    const m = await load(`${place}${lines}#232=IFCGEOMETRICCURVESET((#231,#230));
#233=IFCSHAPEREPRESENTATION(#10,'FootPrint','GeometricCurveSet',(#232));
${space(241, '#206,#233')}`);
    const [{ spaces: [room] }] = await listSpaces([m]);
    expect(room).toMatchObject({ geometry: null, closed: false, missing: 'none', height: 2.6 });
    expect(room.footprint).toEqual({ from: 'curve', outlines: [inViewer(m.originOffset!, L), inViewer(m.originOffset!, HOLE)] }); // the hole last
    // not read again for a list without shapes
    expect((await listSpaces([m], { shapes: false }))[0].spaces[0]).not.toHaveProperty('footprint');
    // each caller has its own
    const [[{ spaces: [a] }], [{ spaces: [b] }]] = await Promise.all([listSpaces([m]), listSpaces([m])]);
    a.footprint!.outlines[0][0][0] = 999;
    expect(b.footprint).toEqual(room.footprint);
  });

  it('is the box when there is no outline of straight lines, and says so', async () => {
    const m = await load(`${place}${lines}#234=IFCAXIS2PLACEMENT2D(#210,$);
#235=IFCCIRCLE(#234,2.);
#236=IFCSHAPEREPRESENTATION(#10,'FootPrint','Curve2D',(#230,#235));
#237=IFCPOLYLINE((#210,#211,#212,#213));
#238=IFCSHAPEREPRESENTATION(#10,'FootPrint','Curve2D',(#237));
${space(241, '#206')}${space(243, '#236,#206')}${space(245, '#238,#206')}${space(247, '#236')}`);
    const [{ spaces }] = await listSpaces([m]);
    const box = { from: 'box', outlines: [inViewer(m.originOffset!, [[0, 0], [4, 0], [4, 5], [0, 5]])] };
    expect(spaces.map((s) => s.footprint)).toEqual([box, box, box, undefined]); // only a box; with a circle; not closed; circle and no box
    expect(spaces.map((s) => s.height)).toEqual([2.6, 2.6, 2.6, undefined]);
  });

  it('reads the point lists of IFC4, but not their arcs; in metres for a millimetre file', async () => {
    const list = `#250=IFCCARTESIANPOINTLIST2D((${L.map(([x, y]) => `(${x.toFixed(1)},${y.toFixed(1)})`)}));\n`;
    const curve = (id: number, segments: string) => `#${id}=IFCINDEXEDPOLYCURVE(#250,${segments},.F.);\n#${id + 1}=IFCSHAPEREPRESENTATION(#10,'FootPrint','Curve2D',(#${id}));\n`;
    const text = `${place}${list}${curve(251, '(IFCLINEINDEX((1,2,3,4)),IFCLINEINDEX((4,5,6,1)))')}${curve(253, '(IFCLINEINDEX((1,2,3)),IFCARCINDEX((3,4,5)),IFCLINEINDEX((5,6,1)))')}${space(261, '#252')}${space(263, '#254')}`;
    const m = await load(text, milli);
    const [{ spaces }] = await listSpaces([m]);
    expect(spaces[0].footprint).toEqual({ from: 'curve', outlines: [inViewer(m.originOffset!, L, 3, 0.001)] });
    expect(spaces[1].footprint).toBeUndefined();
  });

  it('is left out for a room that does not stand upright', async () => {
    const m = await load(`${place.replace('#202=IFCAXIS2PLACEMENT3D(#200,$,#201)', '#202=IFCAXIS2PLACEMENT3D(#200,#201,$)')}${space(241, '#206')}`);
    const [{ spaces: [room] }] = await listSpaces([m]);
    expect(room).not.toHaveProperty('footprint');
    expect(room).not.toHaveProperty('height');
  });
});

describe('stays quick when twenty thousand rooms share very long lines', () => {
  const ROOMS = 20_000;
  const LONG = 300_000;
  const many = (n: number, text: (i: number) => string) => Array.from({ length: n }, (_, i) => text(i));
  const head = `#1=IFCCARTESIANPOINT((0.,0.,0.));
#2=IFCAXIS2PLACEMENT3D(#1,$,$);
#3=IFCLOCALPLACEMENT($,#2);
#4=IFCBOUNDINGBOX(#1,4.,5.,2.6);
#5=IFCSHAPEREPRESENTATION($,'Box','BoundingBox',(#4));
`;
  /** Rooms with lines of their own down to the one they all share. */
  const own = (line: (id: number) => string, step: number) =>
    many(ROOMS, (i) => {
      const id = 1000 + i * 5;
      return `${line(id)}
#${id + step}=IFCSHAPEREPRESENTATION($,'FootPrint','Curve2D',(#${step ? id : 20}));
#${id + 2}=IFCPRODUCTDEFINITIONSHAPE($,$,(#${id + step},#5));
#${id + 3}=IFCSPACE('',$,'',$,$,#3,#${id + 2},$,$,$,$);`;
    }).join('\n');
  const rows = many(LONG, (i) => `(${i % 7}.,${i % 11}.)`).join(',');

  it.each([
    ['a point list', `#20=IFCCARTESIANPOINTLIST2D((${rows}));\n${own((id) => `#${id}=IFCINDEXEDPOLYCURVE(#20,$,.F.);`, 1)}`],
    ['a polyline', `#20=IFCPOLYLINE((${many(LONG, () => '#1').join(',')}));\n${own(() => '', 0)}`],
    ['a set of curves', `#20=IFCGEOMETRICCURVESET((${many(LONG, () => '#21').join(',')}));\n${own(() => '', 0)}`],
    ['a point', `#20=IFCPOLYLINE((#21,#21,#21,#21,#21));\n#21=IFCCARTESIANPOINT((${many(LONG, () => '1.').join(',')}));\n${own(() => '', 0)}`],
  ])('%s', (_name, lines) => {
    const index = indexStepFile(new TextEncoder().encode(`DATA;\n${head}${lines}\nENDSEC;\n`));
    const t0 = performance.now();
    const planOf = createPlanReader(index, 1);
    let boxes = 0;
    for (let i = 0; i < ROOMS; i++) if (planOf(1000 + i * 5 + 3).footprint?.from === 'box') boxes++;
    expect(performance.now() - t0).toBeLessThan(1500); // under 0.1 s here; reading the long line for every room takes minutes
    expect(boxes).toBe(ROOMS);
  });
});

describe('height of a storey in the viewer', () => {
  it.each([['metres', base, 1], ['millimetres', milli, 0.001]])('is where its walls stand, also in a building placed higher: %s', async (_n, text, unit) => {
    // the building, and with it every level, 100 higher than its own zero level
    const m = await load('', text.replace('#14=IFCLOCALPLACEMENT($,#9);', '#14=IFCLOCALPLACEMENT($,#98);\n#97=IFCCARTESIANPOINT((0.,0.,100.));\n#98=IFCAXIS2PLACEMENT3D(#97,#7,#6);'));
    const levels = modelInfo(m).storeys;
    expect(levels.map((s) => s.elevation)).toEqual([0, 3 * unit]);
    for (const [i, wall] of ['Wall A', 'Wall B'].entries()) {
      const el = [...m.elements.values()].find((e) => e.name === wall)!;
      expect(levels[i].viewerHeight).toBeCloseTo(el.worldBox.min.y, 4);
    }
    expect(levels[1].viewerHeight! - m.originOffset![1]).toBeCloseTo(103 * unit, 6);
  });

  it('is left out without a placement, and when two levels of one name are not at the same height', async () => {
    const none = await load('', base.replace("'Level 2',$,$,#32", "'Level 2',$,$,$"));
    expect(modelInfo(none).storeys.map((s) => 'viewerHeight' in s)).toEqual([true, false]);
    const twins = await load('', base.replace("'Level 2'", "'Level 1'"));
    expect(modelInfo(twins).storeys.map((s) => 'viewerHeight' in s)).toEqual([false]);
  });

  it('placements: a circle has none, fifty thousand in a row are no problem', () => {
    const file = [`#1=IFCCARTESIANPOINT((0.,0.,1.));`, `#2=IFCAXIS2PLACEMENT3D(#1,$,$);`, '#3=IFCLOCALPLACEMENT(#4,#2);', '#4=IFCLOCALPLACEMENT(#3,#2);'];
    for (let i = 0; i < 50_000; i++) file.push(`#${10 + i}=IFCLOCALPLACEMENT(${i ? `#${9 + i}` : '$'},#2);`);
    const read = createPlacementReader(indexStepFile(new TextEncoder().encode(`DATA;\n${file.join('\n')}\nENDSEC;\n`)));
    expect(read(3)).toBeNull();
    expect(read(4)).toBeNull();
    expect(read(50_009)!.elements[14]).toBe(50_000);
    expect(read(10)!.elements[14]).toBe(1);
  });
});
