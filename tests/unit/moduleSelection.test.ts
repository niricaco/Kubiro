import { describe, expect, it } from 'vitest';
import { ExtensionManager } from '../../src/extensions/host';
import type { ExtensionHost, SelectionInfo } from '../../src/extensions/api';

const sel = (id: string): SelectionInfo => ({ elementId: id, modelId: 'm1', modelName: 'a.glb', type: 'mesh', name: id });
const make = (extra: object = {}) => {
  const manager = new ExtensionManager({ viewport: () => null, models: () => [], language: () => 'en', appVersion: 't', notify: () => undefined, ...extra });
  const host = (manager as unknown as { hostFor(id: string, c: (() => void)[]): ExtensionHost }).hostFor('m', []);
  return { manager, host };
};

describe('selection for modules and the page', () => {
  it('tells a module when an element is selected, another one is picked and the selection is cleared (null)', () => {
    const { manager, host } = make();
    const seen: (string | null)[] = [];
    const off = host.models.onSelect!((s) => seen.push(s ? s.elementId : null));
    expect(host.models.selection!()).toBeNull();
    manager.selectionChanged(sel('m1:1'));
    manager.selectionChanged(sel('m1:1')); // nothing changed: no second call
    manager.selectionChanged(sel('m1:2'));
    manager.selectionChanged(null);
    manager.selectionChanged(null);
    expect(seen).toEqual(['m1:1', 'm1:2', null]);
    manager.selectionChanged(sel('m1:3'));
    expect(host.models.selection!()?.elementId).toBe('m1:3');
    off();
    manager.selectionChanged(null);
    expect(seen).toHaveLength(4);
  });

  it('keeps going when one module fails in its callback', () => {
    const { manager, host } = make();
    let got = 0;
    host.models.onSelect!(() => { throw new Error('bad module'); });
    host.models.onSelect!(() => got++);
    manager.selectionChanged(sel('m1:1'));
    expect(got).toBe(1);
  });

  it('has script commands to open by address and to show or hide, with their arguments checked', async () => {
    const opened: string[][] = [];
    const vis: unknown[] = [];
    const { manager } = make({ openUrls: async (u: string[]) => void opened.push(u), setVisibility: (t: unknown, visible: boolean) => (vis.push([t, visible]), 3) });
    const k = manager.scripting() as { run(n: string, a?: object): Promise<unknown> };
    expect(await k.run('kubiro.open', { urls: ['https://a.test/x.glb', 'javascript:alert(1)', 'file:///etc/passwd'] })).toEqual({ opened: 1 });
    expect(opened).toEqual([['https://a.test/x.glb']]);
    await expect(k.run('kubiro.open', { urls: ['javascript:alert(1)'] })).rejects.toThrow(/http/);
    expect(await k.run('kubiro.setVisible', { modelId: 'm1', visible: false })).toEqual({ ok: true, matched: 3 });
    await k.run('kubiro.setVisible', { modelId: 'm1', layer: 'Pipes', names: ['Pump 1'], path: 'Machine/Pump 1', visible: true });
    expect(vis).toEqual([[{ modelId: 'm1' }, false], [{ modelId: 'm1', type: 'Pipes', names: ['Pump 1'], path: 'Machine/Pump 1' }, true]]);
    // a condition that cannot be used is refused, never left out: that would hide more than was asked for
    for (const bad of [{ names: [] }, { names: 'Pump' }, { names: [1] }, { path: '' }, { path: '/' }, { path: 5 }, { modelId: 7 }, { type: 'a', layer: 'b' }]) {
      await expect(k.run('kubiro.setVisible', { modelId: 'm1', ...bad, visible: false }), JSON.stringify(bad)).rejects.toThrow();
    }
    expect(vis).toHaveLength(2);
    await expect(k.run('kubiro.setVisible', { visible: true })).rejects.toThrow(/modelId or a type/);
    await expect(k.run('kubiro.setVisible', { modelId: 'm1', visible: 'no' })).rejects.toThrow(/true or false/);
    expect(await k.run('kubiro.selection')).toBeNull();
  });

  it('opens a file the page already has, from its bytes, and checks name and data first', async () => {
    const got: { name: string; size: number }[] = [];
    const { manager } = make({ openFile: async (f: File) => void got.push({ name: f.name, size: f.size }) });
    const k = manager.scripting() as { run(n: string, a?: object): Promise<unknown> };
    expect(await k.run('kubiro.openFile', { name: 'C:\\scans\\part.glb', data: new Uint8Array([1, 2, 3]) })).toEqual({ opened: 'part.glb', bytes: 3 });
    expect(await k.run('kubiro.openFile', { name: 'a.stl', data: new Uint8Array([1, 2]).buffer })).toEqual({ opened: 'a.stl', bytes: 2 });
    expect(got).toEqual([{ name: 'part.glb', size: 3 }, { name: 'a.stl', size: 2 }]);
    await expect(k.run('kubiro.openFile', { name: 'run.exe', data: new Uint8Array([1]) })).rejects.toThrow(/file type/);
    await expect(k.run('kubiro.openFile', { name: 'a.glb', data: 'text' })).rejects.toThrow(/ArrayBuffer/);
    await expect(k.run('kubiro.openFile', { name: 'a.glb', data: new Uint8Array(0) })).rejects.toThrow(/ArrayBuffer/);
  });
});
