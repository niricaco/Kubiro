import { describe, expect, it } from 'vitest';
import { parseSearchQuery, queryFor, searchElements, searchElementsAsync } from '../../src/utils/elementSearch';
import type { IfcElementRecord, LoadedIfcModel } from '../../src/types/bim';

function el(id: number, name: string, type: string, props: [string, string][]): IfcElementRecord {
  return {
    id: `m:${id}`,
    modelId: 'm',
    expressID: id,
    ifcType: type,
    name,
    globalId: `GUID${id}`,
    storeyId: null,
    storeyName: 'Level 1',
    meshes: [],
    renderInstances: [],
    propertySets: [{ name: 'Pset', properties: props.map(([name, value]) => ({ name, value })) }],
  } as unknown as IfcElementRecord;
}
const model = {
  id: 'm',
  elements: new Map([
    [1, el(1, 'Wall A', 'IfcWall', [['FireRating', 'REI60']])],
    [2, el(2, 'Wall B', 'IfcWall', [['FireRating', 'REI30']])],
    [3, el(3, 'Door 1', 'IfcDoor', [['Material', 'Oak']])],
  ]),
} as unknown as LoadedIfcModel;

describe('element search', () => {
  it('finds elements by their type, the properties of the type and their materials', () => {
    const type = { name: 'Külső fal 38', propertySets: [{ name: 'Pset_Type', properties: [{ name: 'AcousticRating', value: 'Rw52' }] }] };
    const a = Object.assign(el(1, 'A', 'IfcWall', []), { typeInfo: type, materials: ['Vasbeton', 'Kőzetgyapot'] });
    const b = Object.assign(el(2, 'B', 'IfcWall', []), { typeInfo: type });
    const typed = { id: 'm', elements: new Map([[1, a], [2, b], [3, el(3, 'C', 'IfcDoor', [])]]) } as unknown as LoadedIfcModel;
    const found = (q: string) => searchElements([typed], q).results.map((r) => r.element.name);
    expect(found('kulso')).toEqual(['A', 'B']);
    expect(found('type=kulso')).toEqual(['A', 'B']);
    expect(found('acoustic=rw52')).toEqual(['A', 'B']);
    expect(found('kozetgyapot')).toEqual(['A']);
    expect(found('material=beton')).toEqual(['A']);
    expect(found('name=beton')).toEqual([]);
  });

  it('parses plain, key=value and quoted terms', () => {
    expect(parseSearchQuery('wall fire=rei60 "load bearing"')).toEqual([
      { key: null, value: 'wall' },
      { key: 'fire', value: 'rei60' },
      { key: null, value: 'load bearing' },
    ]);
  });
  it('takes a quoted value after = or :, also before the closing quote is typed', () => {
    const term = [{ key: 'fire', value: 'rei 60' }];
    expect(parseSearchQuery('fire="REI 60"')).toEqual(term);
    expect(parseSearchQuery('fire:"REI 60"')).toEqual(term);
    expect(parseSearchQuery('fire="REI')).toEqual([{ key: 'fire', value: 'rei' }]);
    expect(parseSearchQuery('="REI 60" wall')).toEqual([{ key: '', value: 'rei 60' }, { key: null, value: 'wall' }]);
    expect(parseSearchQuery('"a=b c"')).toEqual([{ key: null, value: 'a=b c' }]);
  });
  it('makes the query for a type or a material, whatever its name holds', () => {
    for (const name of ['Basic Wall: 300', 'type=x', 'Pipe 12" steel', '"', 'Fal']) {
      const typed = { id: 'm', elements: new Map([[1, Object.assign(el(1, 'A', 'IfcWall', []), { typeInfo: { name, propertySets: [] } })], [2, el(2, 'B', 'IfcSlab', [])]]) } as unknown as LoadedIfcModel;
      expect(searchElements([typed], queryFor('type', name)).total).toBe(name === '"' ? 0 : 1);
    }
    expect(queryFor('material', 'Pipe 12" steel')).toBe('material="Pipe 12" material="steel"');
  });
  it('matches by name, category and property value, all terms must match', () => {
    expect(searchElements([model], 'wall').total).toBe(2);
    expect(searchElements([model], 'fire=REI60').ids).toEqual(new Set(['m:1']));
    expect(searchElements([model], 'wall oak').total).toBe(0);
    expect(searchElements([model], '=oak').ids).toEqual(new Set(['m:3']));
    expect(searchElements([model], 'type=door').total).toBe(1);
    expect(searchElements([model], 'guid2').ids).toEqual(new Set(['m:2']));
  });
  it('empty query finds nothing and the list is capped', () => {
    expect(searchElements([model], '  ').total).toBe(0);
    const r = searchElements([model], 'wall', 1);
    expect(r.results.length).toBe(1);
    expect(r.total).toBe(2);
  });

  describe('on large models', () => {
    const shared = { name: 'Pset_TypeCommon', properties: [{ name: 'Manufacturer', value: 'Acme' }] };
    const big = {
      id: 'b',
      elements: new Map(
        Array.from({ length: 5000 }, (_, i) => {
          const e = el(i + 1, `Pipe ${i}`, i % 2 ? 'IfcPipeSegment' : 'IfcDuctSegment', [['Zone', `Z${i % 50}`]]);
          e.id = `b:${i + 1}`;
          e.propertySets.push(shared);
          return [i + 1, e] as [number, IfcElementRecord];
        }),
      ),
    } as unknown as LoadedIfcModel;

    it('the sliced search gives the same hits as the direct one and hands control back in between', async () => {
      let pauses = 0;
      const direct = searchElements([big, model], 'zone=z7 pipe');
      const sliced = await searchElementsAsync([big, model], 'zone=z7 pipe', { sliceMs: -1, pause: async () => void pauses++ });
      expect(direct.total).toBe(100);
      expect(sliced!.total).toBe(direct.total);
      expect(sliced!.ids).toEqual(direct.ids);
      expect(sliced!.results.map((r) => r.element.id)).toEqual(direct.results.map((r) => r.element.id));
      expect(pauses).toBeGreaterThan(5);
    });
    it('a search that was overtaken by a newer one stops and returns nothing', async () => {
      const signal = { cancelled: false };
      let pauses = 0;
      const res = await searchElementsAsync([big], 'acme', { signal, sliceMs: -1, pause: async () => { if (++pauses === 2) signal.cancelled = true; } });
      expect(res).toBeNull();
      expect(pauses).toBe(2);
    });
    it('a property set shared by many elements is read once per search term', () => {
      let reads = 0;
      const counted = { name: 'Pset_Shared', properties: [{ get name() { reads++; return 'Supplier'; }, value: 'Globex' }] };
      const m = { id: 'c', elements: new Map(Array.from({ length: 1000 }, (_, i) => {
        const e = el(i + 1, `Part ${i}`, 'IfcPlate', []);
        e.propertySets = [counted];
        return [i + 1, e] as [number, IfcElementRecord];
      })) } as unknown as LoadedIfcModel;
      expect(searchElements([m], 'globex').total).toBe(1000);
      expect(reads).toBeLessThanOrEqual(2);
    });
  });
  it('accents do not count, on either side', () => {
    const hu = { id: 'm', elements: new Map([[1, el(1, 'Tűzgátló ajtó', 'IfcDoor', [['Anyag', 'Tölgy']])]]) } as unknown as LoadedIfcModel;
    for (const q of ['tuzgatlo', 'TŰZGÁTLÓ', 'anyag=tolgy', 'ajto', 'tu\u030bzga\u0301tlo']) expect(searchElements([hu], q).total, q).toBe(1);
    expect(searchElements([model], 'wáll').total).toBe(2);
    expect(searchElements([hu], 'tolgyes').total).toBe(0);
  });
});
