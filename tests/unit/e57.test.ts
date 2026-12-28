import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildE57 } from '../../scripts/e57Writer.mjs';
import { parseE57 } from '../../src/engine/pointCloudParser';

interface P { x: number; y: number; z: number; r?: number; g?: number; b?: number; intensity?: number; invalid?: boolean; spherical?: [number, number, number] }
const ring = (n: number, ox = 0): P[] =>
  Array.from({ length: n }, (_, i) => ({ x: ox + 4 * Math.cos(i * 0.37) + i * 0.001, y: 3 * Math.sin(i * 0.37), z: (i % 50) * 0.04, r: i % 256, g: (i * 7) % 256, b: (i * 13) % 256, intensity: (i % 100) / 100 }));

async function read(bytes: Uint8Array) {
  const raw = await parseE57(bytes);
  const pts: [number, number, number][] = [];
  for (let i = 0; i < raw.count; i++) pts.push([raw.pos[3 * i] + raw.base[0], raw.pos[3 * i + 1] + raw.base[1], raw.pos[3 * i + 2] + raw.base[2]]);
  return { raw, pts };
}

describe('E57 point clouds', () => {
  it('reads double coordinates from several packets, in order', async () => {
    const points = ring(3000);
    const { raw, pts } = await read(buildE57([{ points, coords: 'float64', packets: 5 }]));
    expect(raw.count).toBe(3000);
    expect(raw.total).toBe(3000);
    expect(raw.rgb).toBeUndefined();
    points.forEach((p, i) => {
      if (i % 97 === 0) expect(pts[i][0]).toBeCloseTo(p.x, 3);
    });
    expect(pts[2999][1]).toBeCloseTo(points[2999].y, 3);
  });

  it('reads scaled integers of an odd width with colour and intensity, values running from one packet into the next', async () => {
    const points = ring(2500);
    const { raw, pts } = await read(buildE57([{ points, coords: 'scaled', scale: 0.0005, color: true, intensity: true, packets: 7 }]));
    expect(raw.count).toBe(2500);
    points.forEach((p, i) => {
      if (i % 53 === 0) {
        expect(pts[i][0]).toBeCloseTo(p.x, 3);
        expect(pts[i][2]).toBeCloseTo(p.z, 3);
        expect([raw.rgb![3 * i], raw.rgb![3 * i + 1], raw.rgb![3 * i + 2]]).toEqual([p.r, p.g, p.b]);
        expect(raw.intensity![i] / 65535).toBeCloseTo(p.intensity!, 2);
      }
    });
  });

  it('puts 16 bit colour on 0..255 and reads single precision floats', async () => {
    const points = ring(200).map((p, i) => ({ ...p, r: i * 300, g: 0, b: 65535 }));
    const { raw, pts } = await read(buildE57([{ points, coords: 'float32', color: true, colorMax: 65535 }]));
    expect(raw.rgb![3 * 100 + 2]).toBe(255);
    expect(raw.rgb![3 * 100]).toBe(Math.round(((100 * 300) / 65535) * 255));
    expect(pts[10][0]).toBeCloseTo(points[10].x, 3);
  });

  it('leaves out the points the scanner marked invalid', async () => {
    const points = ring(100).map((p, i) => ({ ...p, invalid: i % 10 === 0 }));
    const { raw } = await read(buildE57([{ points, coords: 'float64', invalid: true }]));
    expect(raw.count).toBe(90);
    expect(raw.total).toBe(90); // the invalid ones are not "thinned out"
  });

  it('places every scan with its own pose (rotation about Z, then translation)', async () => {
    const a = [{ x: 1, y: 0, z: 0 }];
    const s = Math.SQRT1_2; // 90 degrees about Z
    const { pts } = await read(buildE57([
      { points: a, coords: 'float64' },
      { points: a, coords: 'float64', pose: { q: [s, 0, 0, s], t: [10, 20, 30] } },
    ]));
    expect(pts).toHaveLength(2);
    expect(pts[0]).toEqual([1, 0, 0]);
    expect(pts[1][0]).toBeCloseTo(10, 6);
    expect(pts[1][1]).toBeCloseTo(21, 6);
    expect(pts[1][2]).toBeCloseTo(30, 6);
  });

  it('reads spherical coordinates', async () => {
    const r = 5;
    const az = Math.PI / 2;
    const el = Math.PI / 6;
    const { pts } = await read(buildE57([{ points: [{ x: 0, y: 0, z: 0, spherical: [r, az, el] }], coords: 'spherical' }]));
    expect(pts[0][0]).toBeCloseTo(r * Math.cos(el) * Math.cos(az), 6);
    expect(pts[0][1]).toBeCloseTo(r * Math.cos(el), 6);
    expect(pts[0][2]).toBeCloseTo(r * Math.sin(el), 6);
  });

  it('keeps large coordinates exact enough: positions are stored relative to a base', async () => {
    const points = [{ x: 5_200_000.123, y: 1_200_000.456, z: 120.5 }, { x: 5_200_001.123, y: 1_200_000.456, z: 121.5 }];
    const { raw, pts } = await read(buildE57([{ points, coords: 'float64' }]));
    expect(raw.base[0]).toBeGreaterThan(5_000_000);
    expect(pts[1][0] - pts[0][0]).toBeCloseTo(1, 4);
  });

  it('says plainly what is wrong with a file that is not E57 or is cut short', async () => {
    await expect(parseE57(new Uint8Array(100))).rejects.toThrow(/Not an E57 file/);
    const ok = buildE57([{ points: ring(500), coords: 'float64', packets: 2 }]);
    await expect(parseE57(ok.slice(0, 100))).rejects.toThrow(/E57/);
    // a section pointing outside the file
    const broken = ok.slice();
    new DataView(broken.buffer).setBigUint64(24, 9_000_000n, true);
    await expect(parseE57(broken)).rejects.toThrow(/cut short/);
  });

  it('writes the header fields where ASTM E2807 puts them', () => {
    const b = fs.readFileSync('tests/fixtures/room.e57');
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const u = (o: number) => Number(v.getBigUint64(o, true));
    const page = u(40);
    expect(page).toBe(1024);
    expect(u(16)).toBe(b.length); // filePhysicalLength
    const xmlPhys = u(24); // xmlPhysicalOffset
    const xmlLen = u(32); // xmlLogicalLength
    const logical = Buffer.concat(Array.from({ length: b.length / page }, (_, i) => b.subarray(i * page, i * page + page - 4)));
    const at = Math.floor(xmlPhys / page) * (page - 4) + (xmlPhys % page);
    const xml = logical.subarray(at, at + xmlLen).toString('utf8');
    expect(xml.trimStart().startsWith('<?xml')).toBe(true);
    expect(xml.trimEnd().endsWith('</e57Root>')).toBe(true);
  });

  it('does not report points the scanner marked invalid as thinned out', async () => {
    const points = ring(100).map((p, i) => ({ ...p, invalid: i % 4 === 0 }));
    const { raw } = await read(buildE57([{ points, coords: 'float64', invalid: true }]));
    expect(raw.total).toBe(raw.count);
  });
});
