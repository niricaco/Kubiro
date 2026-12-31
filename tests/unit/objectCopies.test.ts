import { describe, expect, it, vi } from 'vitest';
import { findObject, listObjects } from '../../src/extensions/host';
import type { IfcPropertySetInfo, LoadedIfcModel } from '../../src/types/bim';
import { withoutHiddenInFile } from '../../src/utils/hiddenInFile';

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

/** Three elements and four objects without a shape, of two classes. */
function mixed(id: string): Source {
  const object = (n: number) => ({ type: n % 2 ? 'IFCPUMP' : 'IFCTANK', globalId: `g${n}`, propertySets: [] });
  const elements = new Map([1, 2, 3].map((n) => [n, { id: `${id}:${n}`, modelId: id, expressID: n, ifcType: n % 2 ? 'IfcPump' : 'IfcTank', name: `e${n}`, globalId: `g${n}`, propertySets: [] }]));
  const others = new Map([10, 11, 12, 13].map((n) => [n, object(n)]));
  return { id, visible: true, elements, units: {}, ifcObjects: { others, ofElements: new Map(), hasClassifications: false, hasParts: false } } as unknown as Source;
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

  it('page by page it is the same list, with every filter, and quick however long it is', () => {
    const { model } = plant(230_000);
    const t0 = performance.now();
    const ids: string[] = [];
    for (let offset = 0; ; offset += 25) {
      const page = listObjects([model], { limit: 25, offset, omit: ['typeInfo'] });
      for (const o of page) ids.push(o.id);
      if (page.length < 25) break;
    }
    expect(performance.now() - t0).toBeLessThan(5000); // 0.2 s here; minutes when every page passes over the earlier ones
    expect(ids).toEqual(Array.from({ length: 230_000 }, (_, i) => `m:${i + 1}`));
  });

  it('offsets go on over shapes, classes and models as before', () => {
    const [a, b] = [mixed('a'), mixed('b')];
    const all = listObjects([a, b]);
    expect(all.map((o) => o.id)).toEqual(['a', 'b'].flatMap((m) => [1, 2, 3, 10, 11, 12, 13].map((n) => `${m}:${n}`)));
    for (const q of [{}, { types: ['ifcpump'] }, { types: ['IfcPump', 'IFCTANK'] }, { types: ['IFCTANK', 'IFCPUMP', 'IFCPUMP'] }, { hasShape: true }, { hasShape: false, types: ['IFCPUMP'] }, { modelId: 'b' }, { types: ['IFCDOOR'] }]) {
      const wanted = q.types?.map((t) => t.toUpperCase());
      const whole = all.filter((o) => (!wanted || wanted.includes(o.type)) && (q.hasShape === undefined || o.hasShape === q.hasShape) && (!q.modelId || o.modelId === q.modelId));
      for (let offset = 0; offset <= whole.length + 1; offset++) {
        for (const limit of [1, 3, 100]) expect(listObjects([a, b], { ...q, offset, limit })).toEqual(whole.slice(offset, offset + limit));
      }
    }
  });

  it('a model whose elements are others than before gets a new list', () => {
    const a = mixed('a');
    expect(listObjects([a])).toHaveLength(7);
    expect(listObjects([{ ...a, elements: new Map([...a.elements].slice(1)) }]).map((o) => o.id)).toEqual([2, 3, 10, 11, 12, 13].map((n) => `a:${n}`)); // one hidden
    expect(listObjects([a])).toHaveLength(7);
  });

  it('stays quick for a model with an element that its file hides, and follows it when it is switched on', () => {
    const { model } = plant(0);
    const COUNT_ALL = 100_000;
    const elements = new Map(Array.from({ length: COUNT_ALL }, (_, i) => [i + 1, { id: `m:${i + 1}`, modelId: 'm', expressID: i + 1, ifcType: 'IfcPump', name: '', storeyName: '', propertySets: [], ...(i === 0 ? { hiddenInFile: true } : {}) }]));
    const open = [{ ...model, elements, elementCount: COUNT_ALL, storeys: [] } as unknown as LoadedIfcModel];
    const hidden = new Set(['m:1']);
    const seen = withoutHiddenInFile(open, hidden)[0];
    const keys = vi.spyOn(seen.elements, 'keys');
    const t0 = performance.now();
    let count = 0;
    for (let offset = 0; offset < COUNT_ALL; offset += 25) count += listObjects(withoutHiddenInFile(open, hidden), { limit: 25, offset }).length; // as the app does for a module
    expect(count).toBe(COUNT_ALL - 1);
    expect(keys).toHaveBeenCalledTimes(1); // one list for all pages
    expect(performance.now() - t0).toBeLessThan(5000); // 0.1 s here
    // the same set with other content, and back
    hidden.delete('m:1');
    expect(listObjects(withoutHiddenInFile(open, hidden), { limit: 1 })[0].id).toBe('m:1');
    hidden.add('m:1');
    expect(listObjects(withoutHiddenInFile(open, hidden), { limit: 1 })[0].id).toBe('m:2');
    // what else the model says is never kept
    open[0].visible = false;
    expect(listObjects(withoutHiddenInFile(open, hidden))).toEqual([]);
  });

  it('the type object is there unless it is left out', () => {
    const { model } = plant(2);
    const [full, bare] = [listObjects([model]), listObjects([model], { omit: ['typeInfo'] })];
    expect(full[0].typeInfo!.name).toBe('Type A');
    expect(bare).toEqual(full.map(({ typeInfo: _, ...rest }) => rest));
  });

  it('copies each once, however many objects there are', () => {
    const { model, reads } = plant(COUNT);
    const t0 = performance.now();
    expect(listObjects([model], { include: ['properties'] })).toHaveLength(COUNT);
    expect(reads()).toBe(11); // the common set and the ten of the type; 330 000 when every object has its own copies
    expect(performance.now() - t0).toBeLessThan(1000); // 60 ms here, was 1.6 s and more than 1 GB
  });
});
