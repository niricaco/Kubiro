import { describe, expect, it } from 'vitest';
import { parseSearchQuery, searchElements } from '../../src/utils/elementSearch';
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
  it('parses plain, key=value and quoted terms', () => {
    expect(parseSearchQuery('wall fire=rei60 "load bearing"')).toEqual([
      { key: null, value: 'wall' },
      { key: 'fire', value: 'rei60' },
      { key: null, value: 'load bearing' },
    ]);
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
});
