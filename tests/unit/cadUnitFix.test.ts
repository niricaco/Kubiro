import { describe, it, expect } from 'vitest';
import { fixUnitScaledInserts } from '../../src/engine/cadUnitFix';

const line = (x: number, y: number) => ({ type: 'LINE', startPoint: { x, y }, endPoint: { x: x + 10, y: y + 10 } });
const ins = (name: string, s: number) => ({ type: 'INSERT', name, insertionPoint: { x: 0, y: 0, z: 0 }, xScale: s, yScale: s, zScale: s, rotation: 0 });

describe('fixUnitScaledInserts', () => {
  const blocks = new Map<string, Record<string, unknown>[]>([
    ['A', [line(638000, 217500), line(638200, 217700)]],
    ['B', [line(637900, 217600), line(638300, 217900)]],
  ]);
  it('ignores a 0.001 scale when the content only lines up without it', () => {
    const model = [ins('A', 1), ins('B', 0.001)];
    expect(fixUnitScaledInserts(model, blocks)).toEqual(['B']);
    expect(model[1].xScale).toBe(1);
  });
  it('keeps the scale when the scaled content lines up with the others', () => {
    const mm = new Map(blocks);
    mm.set('C', [line(638000000, 217500000), line(638200000, 217700000)]);
    const model = [ins('A', 1), ins('C', 0.001)];
    expect(fixUnitScaledInserts(model, mm)).toEqual([]);
    expect(model[1].xScale).toBe(0.001);
  });
  it('does nothing without a scale-1 reference', () => {
    const model = [ins('B', 0.001)];
    expect(fixUnitScaledInserts(model, blocks)).toEqual([]);
  });
});
