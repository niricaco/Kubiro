import { describe, expect, it } from 'vitest';
import type { MeasurementRecord } from '../../src/types/bim';
import {
  fromStoredMeasurement,
  loadStoredMeasurements,
  saveStoredMeasurements,
  toStoredMeasurement,
} from '../../src/utils/measurementStore';

function memory(): Pick<Storage, 'getItem' | 'setItem'> {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

const dist: MeasurementRecord = { id: 'm1', p1: [10, 0, 5], p2: [14, 0, 8], distance: 5, dx: 4, dy: 0, dz: 3, label: '5 m', modelIds: ['a'] };

describe('measurement store', () => {
  it('gives a measurement back as it was made', () => {
    const place = { origin: [10, 0, 5] as [number, number, number], ratio: 1 };
    const s = toStoredMeasurement(dist, place);
    expect(fromStoredMeasurement(s, place)).toMatchObject({ id: 'm1', p1: [10, 0, 5], p2: [14, 0, 8], distance: 5 });
  });

  it('follows the file when its drawing scale is not the same next time', () => {
    const area: MeasurementRecord = { ...dist, id: 'm2', kind: 'area', area: 8, points: [[0, 0, 0], [4, 0, 0], [4, 0, 2]] };
    const s = toStoredMeasurement(area, { ratio: 2 });
    const back = fromStoredMeasurement(s, { ratio: 4 });
    expect(back.distance).toBeCloseTo(10);
    expect(back.area).toBeCloseTo(32);
    expect(back.points?.[1]).toEqual([8, 0, 0]);
  });

  it('keeps the measurements of each file apart and removes a file with an empty list', () => {
    const st = memory();
    const place = { ratio: 1 };
    saveStoredMeasurements('a.ifc|1', [toStoredMeasurement(dist, place)], st);
    saveStoredMeasurements('b.ifc|2', [toStoredMeasurement({ ...dist, id: 'm3' }, place)], st);
    expect(loadStoredMeasurements('a.ifc|1', st).map((m) => m.id)).toEqual(['m1']);
    expect(loadStoredMeasurements('b.ifc|2', st).map((m) => m.id)).toEqual(['m3']);
    saveStoredMeasurements('a.ifc|1', [], st);
    expect(loadStoredMeasurements('a.ifc|1', st)).toEqual([]);
    expect(loadStoredMeasurements('b.ifc|2', st)).toHaveLength(1);
  });

  it('ignores damaged stored text and damaged entries', () => {
    const st = memory();
    st.setItem('kubiro_measurements', '{not json');
    expect(loadStoredMeasurements('a|1', st)).toEqual([]);
    st.setItem('kubiro_measurements', JSON.stringify({ 'a|1': { t: 1, items: [{ id: 'x' }, toStoredMeasurement(dist, { ratio: 1 })] } }));
    expect(loadStoredMeasurements('a|1', st).map((m) => m.id)).toEqual(['m1']);
  });

  it('keeps only the most recently used files', () => {
    const st = memory();
    for (let i = 0; i < 70; i++) saveStoredMeasurements(`f${i}|1`, [toStoredMeasurement({ ...dist, id: `m${i}` }, { ratio: 1 })], st);
    expect(loadStoredMeasurements('f69|1', st)).toHaveLength(1);
    expect(loadStoredMeasurements('f0|1', st)).toEqual([]);
  });

  it('stays within its share of the browser storage, dropping the files used longest ago', () => {
    const st = memory();
    const poly = Array.from({ length: 60 }, (_, k) => [k * 1.123456789, k * 0.987654321, 0] as [number, number, number]);
    const many = Array.from({ length: 300 }, (_, i) => toStoredMeasurement({ ...dist, id: `m${i}`, kind: 'area', area: 3, points: poly }, { ratio: 1 }));
    for (let i = 0; i < 40; i++) saveStoredMeasurements(`big${i}|1`, many, st);
    expect((st.getItem('kubiro_measurements') ?? '').length).toBeLessThanOrEqual(1_000_000);
    expect(loadStoredMeasurements("big39|1", st)).toHaveLength(300);
    expect(loadStoredMeasurements('big0|1', st)).toEqual([]);
  });
});
