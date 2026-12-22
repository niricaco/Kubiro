import { describe, expect, it } from 'vitest';
import { recalledClashStatus, rememberClashStatus } from '../../src/utils/clashStatusMemory';
import type { ClashRecord } from '../../src/types/bim';

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), raw: m } as unknown as Storage & { raw: Map<string, string> };
};
const clash = (over: Partial<ClashRecord> = {}): ClashRecord =>
  ({
    id: 'c1', index: 1, severity: 'hard', status: 'open',
    modelAId: 'a', modelAName: 'a.ifc', elementAExpressID: 10, elementAName: 'Wall 1', elementAType: 'IfcWall',
    modelBId: 'b', modelBName: 'b.ifc', elementBExpressID: 20, elementBName: 'Pipe 1', elementBType: 'IfcPipeSegment',
    intersectionCenter: [0, 0, 0], intersectionMin: [0, 0, 0], intersectionMax: [0.1, 0.2, 0.3],
    penetrationMm: 100, storeyName: '',
    ...over,
  }) as ClashRecord;

describe('clash statuses kept between runs', () => {
  it('the same clash keeps the status the user gave it, also with the files the other way round', () => {
    const s = store();
    rememberClashStatus(clash(), 'approved', s);
    expect(recalledClashStatus(clash(), s)).toBe('approved');
    const swapped = clash({
      modelAName: 'b.ifc', elementAExpressID: 20, elementAName: 'Pipe 1', elementAType: 'IfcPipeSegment',
      modelBName: 'a.ifc', elementBExpressID: 10, elementBName: 'Wall 1', elementBType: 'IfcWall',
    });
    expect(recalledClashStatus(swapped, s)).toBe('approved');
  });

  it('an approved clash whose overlap changed (a new version of a file) comes back as Open', () => {
    const s = store();
    rememberClashStatus(clash(), 'approved', s);
    expect(recalledClashStatus(clash({ penetrationMm: 900 }), s)).toBeUndefined();
    expect(recalledClashStatus(clash({ intersectionMax: [0.1, 0.2, 0.9] }), s)).toBeUndefined();
    // rounding noise below a centimetre is still the same clash
    expect(recalledClashStatus(clash({ penetrationMm: 101, intersectionMax: [0.1001, 0.2, 0.3] }), s)).toBe('approved');
  });

  it('an id that now names another element does not inherit the status', () => {
    const s = store();
    rememberClashStatus(clash(), 'approved', s);
    expect(recalledClashStatus(clash({ elementAName: 'Column 7', elementAType: 'IfcColumn' }), s)).toBeUndefined();
  });

  it('a status stored without a fingerprint (1.86.1) is not trusted', () => {
    const s = store();
    s.setItem('kubiro_clash_status', JSON.stringify({ 'a.ifc#10~b.ifc#20': 'approved' }));
    expect(recalledClashStatus(clash(), s)).toBeUndefined();
  });

  it('setting it back to Open forgets it', () => {
    const s = store();
    rememberClashStatus(clash(), 'fix', s);
    rememberClashStatus(clash(), 'open', s);
    expect(recalledClashStatus(clash(), s)).toBeUndefined();
  });
});
