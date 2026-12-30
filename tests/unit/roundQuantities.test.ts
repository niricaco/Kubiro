import { describe, expect, it } from 'vitest';
import { parseIfcFile } from '../../src/engine/ifcParser';
import { indexStepFile } from '../../src/engine/stepText';
import { createRoundBodyTest } from '../../src/engine/ifcText';
import { buildQuantityRows, elementQuantities, meshQuantities, roundVolumeFactor } from '../../src/utils/quantityExport';

/**
 * A self-made IFC with parts of known volume. `padBytes` of comment make it a "big file", which the loader draws
 * with coarser circles (over 8 MB: 13 sides, over 30 MB: 9 sides, else 19).
 */
function roundPartsIfc(padBytes = 0): Uint8Array {
  const L: string[] = [];
  let id = 100;
  const w = (s: string) => L.push(s);
  let g = 0;
  const guid = () => '0' + String(++g).padStart(21, '0');
  const padding = padBytes > 0 ? `/* ${'x'.repeat(padBytes)} */\n` : '';
  w(`ISO-10303-21;
  HEADER;
  FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
  FILE_NAME('round.ifc','2026-01-01T00:00:00',(''),(''),'','','');
  FILE_SCHEMA(('IFC4'));
  ENDSEC;
  DATA;
  ${padding}#1=IFCPERSON($,$,'',$,$,$,$,$);
  #2=IFCORGANIZATION($,'',$,$,$);
  #3=IFCPERSONANDORGANIZATION(#1,#2,$);
  #4=IFCAPPLICATION(#2,'1','t','t');
  #5=IFCOWNERHISTORY(#3,#4,$,.ADDED.,$,#3,#4,0);
  #6=IFCDIRECTION((1.,0.,0.));
  #7=IFCDIRECTION((0.,0.,1.));
  #8=IFCCARTESIANPOINT((0.,0.,0.));
  #9=IFCAXIS2PLACEMENT3D(#8,#7,#6);
  #10=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#9,$);
  #11=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);
  #12=IFCUNITASSIGNMENT((#11));
  #13=IFCPROJECT('${guid()}',#5,'Round parts',$,$,$,$,(#10),#12);
  #14=IFCLOCALPLACEMENT($,#9);
  #17=IFCCARTESIANPOINT((0.,0.));
  #18=IFCAXIS2PLACEMENT2D(#17,$);`);
  const place = (x: number) => { const p = id++, a = id++, lp = id++; w(`#${p}=IFCCARTESIANPOINT((${x}.,0.,0.));`); w(`#${a}=IFCAXIS2PLACEMENT3D(#${p},#7,#6);`); w(`#${lp}=IFCLOCALPLACEMENT(#14,#${a});`); return lp; };
  const shape = (items: number[], type = 'SweptSolid') => { const rep = id++, sh = id++; w(`#${rep}=IFCSHAPEREPRESENTATION(#10,'Body','${type}',(${items.map((i) => '#' + i).join(',')}));`); w(`#${sh}=IFCPRODUCTDEFINITIONSHAPE($,$,(#${rep}));`); return sh; };
  const el = (cls: string, name: string, x: number, sh: number, tail = '$') => { const e = id++; w(`#${e}=${cls}('${guid()}',#5,'${name}',$,$,#${place(x)},#${sh},$${',' + tail});`); return e; };
  const circle = (r: number) => { const p = id++; w(`#${p}=IFCCIRCLEPROFILEDEF(.AREA.,$,#18,${r});`); return p; };
  const extr = (prof: number, h: string) => { const s = id++; w(`#${s}=IFCEXTRUDEDAREASOLID(#${prof},#9,#7,${h});`); return s; };
  // A round column r 0.3, h 3
  el('IFCCOLUMN', 'A round column', 0, shape([extr(circle(0.3), '3.')]));
  // B tube r 0.2, wall 0.02, length 4
  { const p = id++; w(`#${p}=IFCCIRCLEHOLLOWPROFILEDEF(.AREA.,$,#18,0.2,0.02);`); el('IFCBEAM', 'B tube', 2, shape([extr(p, '4.')])); }
  // C mapped round column r 0.15, h 2
  { const s = extr(circle(0.15), '2.'); const rep = id++, map = id++, op = id++, mi = id++;
    w(`#${rep}=IFCSHAPEREPRESENTATION(#10,'Body','SweptSolid',(#${s}));`); w(`#${map}=IFCREPRESENTATIONMAP(#9,#${rep});`);
    w(`#${op}=IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,#8,1.,$);`); w(`#${mi}=IFCMAPPEDITEM(#${map},#${op});`);
    el('IFCCOLUMN', 'C mapped round column', 4, shape([mi], 'MappedRepresentation')); }
  // D round column r 0.25, h 3, cut off at height 2 by a plane
  { const s = extr(circle(0.25), '3.'); const pt = id++, ax = id++, pl = id++, hs = id++, cl = id++;
    w(`#${pt}=IFCCARTESIANPOINT((0.,0.,2.));`); w(`#${ax}=IFCAXIS2PLACEMENT3D(#${pt},#7,#6);`); w(`#${pl}=IFCPLANE(#${ax});`);
    w(`#${hs}=IFCHALFSPACESOLID(#${pl},.F.);`); w(`#${cl}=IFCBOOLEANCLIPPINGRESULT(.DIFFERENCE.,#${s},#${hs});`);
    el('IFCCOLUMN', 'D clipped round column', 6, shape([cl], 'Clipping')); }
  // E bar: swept disk r 0.05 along a straight 2 m line
  { const a = id++, b = id++, pl = id++, sd = id++; w(`#${a}=IFCCARTESIANPOINT((0.,0.,0.));`); w(`#${b}=IFCCARTESIANPOINT((0.,0.,2.));`); w(`#${pl}=IFCPOLYLINE((#${a},#${b}));`);
    w(`#${sd}=IFCSWEPTDISKSOLID(#${pl},0.05,$,$,$);`); el('IFCREINFORCINGBAR', 'E bar', 8, shape([sd], 'AdvancedSweptSolid'), '$,$,$,$,$,$'); }
  // F square column 0.4 x 0.4, h 3
  { const p = id++; w(`#${p}=IFCRECTANGLEPROFILEDEF(.AREA.,$,#18,0.4,0.4);`); el('IFCCOLUMN', 'F square column', 10, shape([extr(p, '3.')])); }
  // G round column r 0.3, h 3 with a 0.2 x 0.2 hole through it
  { const col = el('IFCCOLUMN', 'G round column with a hole', 12, shape([extr(circle(0.3), '3.')]));
    const p = id++; w(`#${p}=IFCRECTANGLEPROFILEDEF(.AREA.,$,#18,0.2,2.);`);
    const pt = id++, ax = id++, so = id++; w(`#${pt}=IFCCARTESIANPOINT((0.,0.,1.));`); w(`#${ax}=IFCAXIS2PLACEMENT3D(#${pt},#7,#6);`); w(`#${so}=IFCEXTRUDEDAREASOLID(#${p},#${ax},#7,0.2);`);
    const op = id++; w(`#${op}=IFCOPENINGELEMENT('${guid()}',#5,'hole',$,$,#${place(12)},#${shape([so])},$,$);`);
    w(`#${id++}=IFCRELVOIDSELEMENT('${guid()}',#5,$,$,#${col},#${op});`); }
  // H round column r 0.3, h 3 and a square base plate under it (two solids)
  { const p = id++; w(`#${p}=IFCRECTANGLEPROFILEDEF(.AREA.,$,#18,0.8,0.8);`); el('IFCCOLUMN', 'H round column on a square plate', 14, shape([extr(circle(0.3), '3.'), extr(p, '0.1')])); }
  w('ENDSEC;');
  w('END-ISO-10303-21;');
  return new TextEncoder().encode(L.join('\n') + '\n');
}

const PI = Math.PI;
const EXACT: Record<string, number> = {
  A: PI * 0.3 ** 2 * 3,
  B: PI * (0.2 ** 2 - 0.18 ** 2) * 4,
  C: PI * 0.15 ** 2 * 2,
  D: PI * 0.25 ** 2 * 2,
  E: PI * 0.05 ** 2 * 2,
  F: 0.4 * 0.4 * 3,
  G: PI * 0.3 ** 2 * 3 - 0.2 * 0.2 * 0.6,
};

describe('quantities of round parts', () => {
  it('the factor is the circle over its polygon', () => {
    expect(roundVolumeFactor(undefined)).toBe(1);
    expect(roundVolumeFactor(4)).toBeCloseTo(PI / 2, 12);
    expect(roundVolumeFactor(9)).toBeCloseTo(1 / 0.92073, 4);
    expect(roundVolumeFactor(1e6)).toBeCloseTo(1, 9);
  });

  it('tells bodies that are round all along from the others', () => {
    const ix = indexStepFile(roundPartsIfc());
    const isRound = createRoundBodyTest(ix);
    const text = new TextDecoder().decode(ix.buffer);
    const idOf = (name: string) => Number(new RegExp(`#(\\d+)=IFC[A-Z]+\\('[^']*',#5,'${name}`).exec(text)![1]);
    for (const n of ['A round column', 'B tube', 'C mapped round column', 'D clipped round column', 'E bar', 'G round column with a hole']) expect([n, isRound(idOf(n))]).toEqual([n, true]);
    for (const n of ['F square column', 'H round column on a square plate']) expect([n, isRound(idOf(n))]).toEqual([n, false]);
    expect(isRound(13)).toBe(false); // the project: no shape at all
    expect(isRound(999999)).toBe(false);
  });

  // A round column of 0.848 m3 came out as 0.781 m3 from a file over 30 MB (-7.9 %), 0.816 over 8 MB, 0.833 below.
  for (const [label, pad, sides] of [['small file', 0, 19], ['file over 8 MB', 8_100_000, 13], ['file over 30 MB', 30_100_000, 9]] as const) {
    it(`volume of round columns, tubes and bars is that of the round part: ${label}`, async () => {
      const { model } = await parseIfcFile(roundPartsIfc(pad), 'round.ifc', 0, null, false);
      const rows = new Map(buildQuantityRows([model]).map((r) => [r.name[0], r]));
      const byName = new Map([...model.elements.values()].map((e) => [e.name[0], e]));
      expect(byName.size).toBe(8);
      for (const k of ['A', 'B', 'C', 'D', 'E']) {
        expect(byName.get(k)!.roundSides).toBe(sides);
        expect(Math.abs(rows.get(k)!.volumeM3! / EXACT[k] - 1)).toBeLessThan(0.002);
        // the mesh itself is the polygon: this is what the export used to give
        expect(meshQuantities(byName.get(k)!.meshes)!.volume / EXACT[k]).toBeCloseTo(1 / roundVolumeFactor(sides), 2);
      }
      // a hole through a round column: the round part is put right, the error left is a few per cent of the hole
      expect(Math.abs(rows.get('G')!.volumeM3! / EXACT.G - 1)).toBeLessThan(0.003);
      // flat parts and mixed bodies keep the volume of their mesh
      expect(byName.get('F')!.roundSides).toBeUndefined();
      expect(rows.get('F')!.volumeM3).toBeCloseTo(EXACT.F, 6);
      expect(byName.get('H')!.roundSides).toBeUndefined();
      expect(rows.get('H')!.volumeM3).toBeCloseTo(elementQuantities({ meshes: byName.get("H")!.meshes })!.volume!, 9);
    }, 120_000);
  }
});
