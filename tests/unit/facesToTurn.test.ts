import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { checkSolid, facesToTurn, signedVolume, turnFace } from '../../src/utils/solidCheck';

const triangles = (...list: THREE.BufferGeometry[]) =>
  Float64Array.from(list.flatMap((g) => [...(g.index ? g.toNonIndexed() : g).getAttribute('position').array]));
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const turned = (T: Float64Array, faces: number[]) => {
  const out = T.slice();
  for (const f of faces) turnFace(out, f);
  return out;
};
const repair = (T: Float64Array) => {
  const turn = facesToTurn(T);
  return turn && turned(T, [...turn.keys()].filter((f) => turn[f]));
};

describe('faces that do not look the same way', () => {
  it('are turned outwards, whichever of them are wrong', () => {
    const T = triangles(box(2, 3, 4));
    for (const wrong of [[0], [0, 1, 5], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]]) {
      const bad = turned(T, wrong);
      expect(checkSolid(bad).closed).toBe(false);
      const good = repair(bad)!;
      expect(checkSolid(good).closed).toBe(true);
      expect(signedVolume(good)).toBeCloseTo(24, 9);
    }
  });

  it('also where one long edge meets two short ones', () => {
    // the top of the box is cut in the middle of two edges, its sides are not
    const T = triangles(box(2, 2, 2));
    const top = [...Array(12).keys()].filter((f) => [1, 4, 7].every((k) => T[f * 9 + k] === 1));
    expect(top).toHaveLength(2);
    const rest = [...Array(12).keys()].filter((f) => !top.includes(f)).flatMap((f) => [...T.subarray(f * 9, f * 9 + 9)]);
    const half = (x0: number, x1: number) => [x0, 1, 1, x1, 1, 1, x1, 1, -1, x0, 1, 1, x1, 1, -1, x0, 1, -1];
    const cut = Float64Array.from([...rest, ...half(-1, 0), ...half(0, 1)]);
    expect(checkSolid(cut).closed).toBe(true);
    const good = repair(turned(cut, [0, 3, 10, 13]))!;
    expect(checkSolid(good).closed).toBe(true);
    expect(signedVolume(good)).toBeCloseTo(8, 9);
  });

  it('leaves alone what agrees with itself: a hollow stays a hollow', () => {
    const outer = triangles(box(4, 4, 4));
    const hollow = turned(triangles(box(1, 1, 1)), [...Array(12).keys()]);
    expect(facesToTurn(outer)).toBeNull();
    expect(facesToTurn(hollow)).toBeNull();
    const both = Float64Array.from([...turned(outer, [3]), ...hollow]);
    expect(signedVolume(repair(both)!)).toBeCloseTo(63, 9);
  });

  it('does not make a surface with a hole, or one with a single side, closed', () => {
    const open = triangles(box(2, 3, 4)).slice(9);
    expect(checkSolid(repair(turned(open, [2])) ?? open).closed).toBe(false);
    const band: number[] = []; // a Möbius band
    const at = (i: number, s: number) => {
      const a = (i / 12) * Math.PI * 2;
      const r = 3 + s * Math.cos(a / 2);
      return [r * Math.cos(a), r * Math.sin(a), s * Math.sin(a / 2)];
    };
    for (let i = 0; i < 12; i++) band.push(...at(i, -1), ...at(i + 1, -1), ...at(i + 1, 1), ...at(i, -1), ...at(i + 1, 1), ...at(i, 1));
    const T = Float64Array.from(band);
    expect(checkSolid(repair(T) ?? T).closed).toBe(false);
  });
});
