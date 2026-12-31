import { describe, expect, it } from 'vitest';
import { findObject, listObjects } from '../../src/extensions/host';
import type { IfcPropertySetInfo, LoadedIfcModel } from '../../src/types/bim';

const COUNT = 30_000;
type Source = Parameters<typeof listObjects>[0][number];
/** Pumps without a shape: one type and one property set for all, and a mark of their own each. */
function plant(count: number) {
  let reads = 0;
  const set = (name: string, properties: IfcPropertySetInfo['properties']): IfcPropertySetInfo => ({
    name,
    get properties() {
      reads++; // once per copy
      return properties;
    },
  });
  const rows = Array.from({ length: 30 }, (_, i) => ({ name: `P${i}`, value: String(i), data: { kind: 'single' as const, dataType: 'IFCLENGTHMEASURE', value: String(i) } }));
  const common = set('Pset_Common', rows as unknown as IfcPropertySetInfo['properties']);
  const typeInfo = { name: 'Type A', predefinedType: 'CIRCULATOR', propertySets: Array.from({ length: 10 }, (_, i) => set(`Pset_${i}`, rows as unknown as IfcPropertySetInfo['properties'])) };
  const others = new Map(
    Array.from({ length: count }, (_, i) => [i + 1, { type: 'IFCPUMP', globalId: `g${i}`, typeInfo, propertySets: [common, { name: 'Own', properties: [{ name: 'Mark', value: `M${i}` }] }] }]),
  );
  const model = {
    id: 'm',
    visible: true,
    elements: new Map(),
    units: { LENGTHUNIT: { type: 'LENGTHUNIT', name: 'MILLI METRE', factor: 0.001 } },
    ifcObjects: { others, ofElements: new Map(), hasClassifications: false, hasParts: false } as unknown as LoadedIfcModel['ifcObjects'],
  } as Source;
  return { model, reads: () => reads };
}

describe('models.objects shares the copies of types and property sets within one answer', () => {
  it('gives the same as asking for every object on its own', () => {
    const { model } = plant(50);
    const list = listObjects([model], { include: ['properties'] });
    expect(list).toHaveLength(50);
    expect(list).toEqual(list.map((o) => findObject([model], o.id)));
    expect(list[7].properties).toHaveLength(31);
    expect(list[7].properties![0].data!.unit).toMatchObject({ factor: 0.001 });
    expect(list[7].properties![30]).toMatchObject({ set: 'Own', name: 'Mark', value: 'M7' });
    expect(list[7].typeInfo!.properties).toHaveLength(300);
    expect(list[7].typeInfo).toBe(list[8].typeInfo);
  });

  it('gives every call its own: what one module changes, no other sees', () => {
    const { model } = plant(3);
    const before = structuredClone(listObjects([model], { include: ['properties'] }));
    const spoilt = listObjects([model], { include: ['properties'] });
    spoilt[0].typeInfo!.name = 'changed';
    spoilt[0].typeInfo!.properties.length = 0;
    spoilt[0].properties![0].value = 'changed';
    spoilt[0].properties![0].data!.value = 'changed';
    expect(listObjects([model], { include: ['properties'] })).toEqual(before);
    expect(findObject([model], 'm:1')).toEqual(before[0]);
  });

  it('copies each once, however many objects there are', () => {
    const { model, reads } = plant(COUNT);
    const t0 = performance.now();
    expect(listObjects([model], { include: ['properties'] })).toHaveLength(COUNT);
    expect(reads()).toBe(11); // the common set and the ten of the type; 330 000 when every object has its own copies
    expect(performance.now() - t0).toBeLessThan(1000); // 60 ms here, was 1.6 s and more than 1 GB
  });
});
