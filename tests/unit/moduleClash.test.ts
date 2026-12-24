import { describe, expect, it } from 'vitest';
import { clashInfo, ExtensionManager } from '../../src/extensions/host';
import type { ClashRecord } from '../../src/types/bim';

const clash = (extra: Partial<ClashRecord> = {}): ClashRecord => ({
  id: 'c1', index: 1, severity: 'high', status: 'new',
  modelAId: 'mA', modelAName: 'struct.ifc', elementAExpressID: 12, elementAName: 'Beam', elementAType: 'IfcBeam',
  modelBId: 'mB', modelBName: 'mep.ifc', elementBExpressID: 34, elementBName: 'Duct', elementBType: 'IfcDuctSegment',
  intersectionCenter: [1, 2, 3], intersectionMin: [0, 1, 2], intersectionMax: [2, 3, 4], penetrationMm: 42, storeyName: 'Level 1',
  ...extra,
} as ClashRecord);

describe('clash results for modules', () => {
  it('map to the form models.element takes, with the overlap in viewer space and no internal numbers', () => {
    expect(clashInfo(clash({ groupAName: 'Structure' }))).toEqual({
      id: 'c1', index: 1, severity: 'high', status: 'new',
      a: { elementId: 'mA:12', modelId: 'mA', modelName: 'struct.ifc', name: 'Beam', type: 'IfcBeam', group: 'Structure' },
      b: { elementId: 'mB:34', modelId: 'mB', modelName: 'mep.ifc', name: 'Duct', type: 'IfcDuctSegment' },
      center: [1, 2, 3], box: { min: [0, 1, 2], max: [2, 3, 4] }, penetrationMm: 42, storey: 'Level 1',
    });
  });

  const host = (state: { list: ClashRecord[]; truncated: boolean }) => {
    const manager = new ExtensionManager({
      viewport: () => null, models: () => [], language: () => 'en', appVersion: 't', notify: () => undefined,
      clashes: () => state,
    });
    return { manager, host: (manager as unknown as { hostFor(id: string, c: (() => void)[]): import('../../src/extensions/api').ExtensionHost }).hostFor('m', []) };
  };

  it('are empty before the first run, then follow the run and say when it was cut short', () => {
    const state = { list: [] as ClashRecord[], truncated: false };
    const { host: h } = host(state);
    expect(h.clash!.results()).toEqual([]);
    state.list = [clash(), clash({ id: 'c2', index: 2 })];
    state.truncated = true;
    expect(h.clash!.results().map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(h.clash!.truncated()).toBe(true);
  });

  it('tell a module when a run finishes or a status changes, and stop after unsubscribing', () => {
    const { manager, host: h } = host({ list: [], truncated: false });
    let calls = 0;
    const off = h.clash!.onChange(() => calls++);
    manager.clashesChanged();
    manager.clashesChanged();
    expect(calls).toBe(2);
    off();
    manager.clashesChanged();
    expect(calls).toBe(2);
  });

  it('give a picture only when the app can make one, and refuse bad sizes and ids before asking it', async () => {
    const asked: unknown[] = [];
    const png = new Blob(['x'], { type: 'image/png' });
    const manager = new ExtensionManager({
      viewport: () => null, models: () => [], language: () => 'en', appVersion: 't', notify: () => undefined,
      clashes: () => ({ list: [clash()], truncated: false }),
      clashSnapshot: async (id, opts) => (asked.push([id, opts]), png),
    });
    const h = (manager as unknown as { hostFor(id: string, c: (() => void)[]): import('../../src/extensions/api').ExtensionHost }).hostFor('m', []);
    expect(await h.clash!.snapshot!('c1', { width: 400, height: 300 })).toBe(png);
    expect(await h.clash!.snapshot!('c1')).toBe(png);
    expect(await h.clash!.snapshot!('c1', { width: 0 })).toBeNull();
    expect(await h.clash!.snapshot!('c1', { height: Number.NaN })).toBeNull();
    expect(await h.clash!.snapshot!(5 as unknown as string)).toBeNull();
    expect(asked).toEqual([['c1', { width: 400, height: 300 }], ['c1', undefined]]);
    // an app that cannot draw does not offer it, so a module can tell
    expect(host({ list: [], truncated: false }).host.clash!.snapshot).toBeUndefined();
  });
});
