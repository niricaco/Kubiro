import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseIfcFile } from '../../src/engine/ifcParser';
import { parseMeshFile } from '../../src/engine/meshParser';
import type { LoadedIfcModel } from '../../src/types/bim';
import { elementPath, matchElements, withElementsVisible } from '../../src/utils/elementVisibility';
import { namedGlb } from '../helpers/namedGlb';

const bytes = (b: Buffer) => new Uint8Array(b);
const size: [number, number, number] = [1, 1, 1];
let glb: LoadedIfcModel;
let ifc: LoadedIfcModel;
const names = (els: ReturnType<typeof matchElements>) => els.map(elementPath).sort();
const none = { types: new Set<string>(), ids: new Set<string>() };

beforeAll(async () => {
  const file = namedGlb([
    {
      name: 'Machine',
      children: [
        { name: 'Pump 1', children: [{ name: 'Wheel', size, category: 'Rotor' }, { size, category: 'Static' }] },
        { name: 'Pump 10', children: [{ name: 'Wheel', size, category: 'Rotor' }] },
      ],
    },
    { name: 'Valve No. 2', size },
  ]);
  glb = (await parseMeshFile(bytes(file), 'machine.glb', 0, null, false)).model;
  ifc = (await parseIfcFile(bytes(fs.readFileSync('tests/fixtures/storeys.ifc')), 'storeys.ifc', 1, null, false)).model;
});

describe('elements by name and place in the tree', () => {
  it('keeps the names of the nodes above an element, as the file has them', () => {
    const paths = names(matchElements([glb], {}));
    expect(paths).toHaveLength(4);
    expect(paths).toContain('Machine/Pump 1/Wheel');
    expect(paths).toContain('Machine/Pump 10/Wheel');
    expect(paths).toContain('Valve No. 2');
  });

  it('finds by own name and by the name of a node above, exactly', () => {
    expect(names(matchElements([glb], { names: ['Wheel'] }))).toEqual(['Machine/Pump 1/Wheel', 'Machine/Pump 10/Wheel']);
    expect(matchElements([glb], { names: ['Pump 1'] })).toHaveLength(2);
    expect(names(matchElements([glb], { names: ['Valve No. 2'] }))).toEqual(['Valve No. 2']);
    expect(matchElements([glb], { names: ['Pump'] })).toEqual([]);
  });

  it('a path means that place and everything below it, not names that begin alike', () => {
    expect(matchElements([glb], { path: 'Machine/Pump 1' })).toHaveLength(2);
    expect(matchElements([glb], { path: '/Machine/' })).toHaveLength(3);
    expect(matchElements([glb], { path: 'Pump 1' })).toEqual([]);
  });

  it('conditions given together must all hold', () => {
    expect(names(matchElements([glb, ifc], { modelId: glb.id, type: 'Rotor', names: ['Pump 1'] }))).toEqual(['Machine/Pump 1/Wheel']);
    expect(matchElements([glb, ifc], { modelId: ifc.id, type: 'Rotor' })).toEqual([]);
  });

  it('works the same for a file without a node tree: level, type, name', () => {
    const el = [...ifc.elements.values()].find((e) => e.storeyId !== null)!;
    expect(elementPath(el)).toBe(`${el.storeyName}/${el.ifcType}/${el.name}`);
    const level = matchElements([ifc], { path: el.storeyName });
    expect(level.length).toBeGreaterThan(0);
    expect(level.every((e) => e.storeyName === el.storeyName)).toBe(true);
    expect(matchElements([ifc], { names: [el.name] })).toContain(el);
  });
});

describe('showing and hiding elements', () => {
  it('hides the matched elements and shows them again', () => {
    const wheels = matchElements([glb], { names: ['Wheel'] });
    const hidden = withElementsVisible(none, [glb], wheels, false);
    expect([...hidden.ids].sort()).toEqual(wheels.map((e) => e.id).sort());
    expect(withElementsVisible(hidden, [glb], wheels, true)).toEqual(none);
    expect(none.ids.size).toBe(0);
  });

  it('showing one element of a type that is off shows that one only', () => {
    const [one, other] = matchElements([glb], { type: 'Rotor' });
    const next = withElementsVisible({ types: new Set(['Rotor', 'Static']), ids: new Set() }, [glb], [one], true);
    expect([...next.types]).toEqual(['Static']);
    expect([...next.ids]).toEqual([other.id]);
  });
});
