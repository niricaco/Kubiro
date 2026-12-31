import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseIfcFile } from '../../src/engine/ifcParser';
import { modelInfo } from '../../src/extensions/host';
import { countPerStorey } from '../../src/utils/layerCounts';

// storeys.ifc is in metres, with levels at 0 and 3. The same building written in other units must give the same levels.
const metres = readFileSync('tests/fixtures/storeys.ifc', 'utf8');
const scaled = (f: number, unit: string) =>
  metres
    .replace(/#11=IFCSIUNIT\(.*?\);/, unit)
    .replace(/IFCCARTESIANPOINT\(\(0\.,0\.,3\.\)\)/, `IFCCARTESIANPOINT((0.,0.,${(3 * f).toFixed(6)}))`)
    .replace('#18,4.,0.3)', `#18,${(4 * f).toFixed(6)},${(0.3 * f).toFixed(6)})`)
    .replace('#9,#7,3.)', `#9,#7,${(3 * f).toFixed(6)})`)
    .replace('.ELEMENT.,3.)', `.ELEMENT.,${(3 * f).toFixed(6)})`);
const MILLI = '#11=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);';
const FOOT = `#11=IFCCONVERSIONBASEDUNIT(#90,.LENGTHUNIT.,'FOOT',#91);
#90=IFCDIMENSIONALEXPONENTS(1,0,0,0,0,0,0);
#91=IFCMEASUREWITHUNIT(IFCLENGTHMEASURE(0.3048),#92);
#92=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);`;
const load = async (text: string) => (await parseIfcFile(new TextEncoder().encode(text), 'levels.ifc', 1, null, false)).model;

describe('storey elevations of an IFC file', () => {
  it.each([
    ['metres', metres],
    ['millimetres', scaled(1000, MILLI)],
    ['feet', scaled(1 / 0.3048, FOOT)],
    ['no length unit stated', metres.replace(/#12=IFCUNITASSIGNMENT\(\(#11\)\)/, '#12=IFCUNITASSIGNMENT(())')],
  ])('are metres, like the geometry: a file in %s', async (_name, text) => {
    const m = await load(text);
    const levels = modelInfo(m).storeys;
    expect(levels.map((s) => s.name)).toEqual(['Level 1', 'Level 2']);
    expect(levels[0].elevation).toBe(0);
    expect(levels[1].elevation).toBeCloseTo(3, 5);
    // the wall of the upper level stands on it
    const [a, b] = ['Wall A', 'Wall B'].map((n) => [...m.elements.values()].find((e) => e.name === n)!.worldBox.min.y);
    expect(b - a).toBeCloseTo(3, 3);
  });

  it('sort the levels of models in different units by height', async () => {
    const low = await load(scaled(1000, MILLI).replaceAll("'Level 2'", "'Low'").replace('.ELEMENT.,3000.000000)', '.ELEMENT.,2000.)'));
    const high = await load(metres);
    expect(countPerStorey([low, high]).map((s) => s.name)).toEqual(['Level 1', 'Low', 'Level 2']);
  });
});
