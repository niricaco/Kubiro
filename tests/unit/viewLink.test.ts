import { describe, expect, it } from 'vitest';
import { decodeSharedView, encodeSharedView, type SharedView } from '../../src/utils/viewLink';

const view: SharedView = {
  v: 1,
  cam: { p: [1.23456, 2, 3], t: [0, 0, 0] },
  sec: {
    on: true,
    planes: {
      x: { enabled: false, position: 0, flip: false },
      y: { enabled: true, position: 2.5, flip: true },
      z: { enabled: false, position: 0, flip: false },
    },
    box: { enabled: true, min: [0, 0, 0], max: [4, 3, 2] },
  },
  ht: ['IfcWall', 'cad:Ä.dxf|Réteg'],
  hs: ['Szint 1'],
  hm: ['b.ifc'],
  files: ['a.ifc', 'b.ifc'],
};

describe('shared view link', () => {
  it('round-trips, including non-ASCII names, and rounds the camera', () => {
    const enc = encodeSharedView(view);
    expect(enc.startsWith('v=')).toBe(true);
    expect(enc.slice(2)).not.toMatch(/[+/=#&]/);
    const back = decodeSharedView('https://example.org/app/#' + enc)!;
    expect(back.cam.p[0]).toBe(1.235);
    expect(back.ht).toEqual(view.ht);
    expect(back.sec.box).toEqual(view.sec.box);
  });
  it('carries individually hidden elements and rejects a malformed list', () => {
    const he = ['g:2O2Fr$t4X7Zf8NOew3FLOH', 'i:0|42'];
    expect(decodeSharedView(encodeSharedView({ ...view, he }))?.he).toEqual(he);
    expect(decodeSharedView(encodeSharedView({ ...view, he: [1] as unknown as string[] }))).toBeNull();
  });
  it('rejects garbage and malformed values', () => {
    expect(decodeSharedView('')).toBeNull();
    expect(decodeSharedView('#v=%%%')).toBeNull();
    expect(decodeSharedView('#v=' + btoa('{"v":1}'))).toBeNull();
    const bad = encodeSharedView({ ...view, cam: { p: [NaN, 0, 0], t: [0, 0, 0] } });
    expect(decodeSharedView(bad)).toBeNull();
  });
});
