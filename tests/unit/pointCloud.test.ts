import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { parseLas, parseXyzText, plyHasFaces, parsePly, parsePcd } from '../../src/engine/pointCloudParser';

const read = (f: string) => new Uint8Array(fs.readFileSync(`tests/fixtures/${f}`));

describe('point cloud parsers', () => {
  it('reads LAS points, colours, intensity and classes', async () => {
    const c = await parseLas(read('room.las'));
    expect(c.count).toBe(12400);
    expect(c.rgb && c.intensity && c.cls).toBeTruthy();
    expect(new Set(c.cls)).toEqual(new Set([2, 6]));
    // first point is the file origin (500000, 5000000, 100): positions are relative to the first point
    expect(c.base[0]).toBeCloseTo(500000, 0);
    // 16 bit colours are reduced to 8 bit
    expect(Math.max(...Array.from(c.rgb!.subarray(0, 300)))).toBeLessThanOrEqual(255);
    expect(c.rgb![0]).toBe(150);
  });
  it('reads XYZ and PTS text (count line, intensity, RGB)', () => {
    const xyz = parseXyzText(read('room.xyz'));
    expect(xyz.count).toBe(12400);
    expect(xyz.rgb).toBeUndefined();
    const pts = parseXyzText(read('room.pts'));
    expect(pts.count).toBe(12400);
    expect(pts.rgb![0]).toBe(150);
    expect(pts.intensity).toBeTruthy();
  });
  it('reads PLY points and PCD', async () => {
    const ply = read('room.ply');
    expect(plyHasFaces(ply)).toBe(false);
    expect(plyHasFaces(read('box.ply'))).toBe(true);
    expect((await parsePly(ply)).count).toBe(12400);
    expect((await parsePcd(read('room.pcd'))).count).toBe(12400);
  });
  it('keeps every point below the cap and counts the total', () => {
    const lines: string[] = [];
    for (let i = 0; i < 20000; i++) lines.push(`${i} 0 0`);
    const raw = parseXyzText(new TextEncoder().encode(lines.join('\n')));
    expect(raw.total).toBe(20000);
    expect(raw.count).toBe(20000);
  });
});

describe('LAS length units', () => {
  const withGeoKey = (unitCode: number) => {
    const src = Buffer.from(read('room.las'));
    const vlrBody = Buffer.alloc(8 + 8);
    vlrBody.writeUInt16LE(1, 0);
    vlrBody.writeUInt16LE(1, 2);
    vlrBody.writeUInt16LE(0, 4);
    vlrBody.writeUInt16LE(1, 6); // one key
    vlrBody.writeUInt16LE(3076, 8);
    vlrBody.writeUInt16LE(0, 10);
    vlrBody.writeUInt16LE(1, 12);
    vlrBody.writeUInt16LE(unitCode, 14);
    const vlrHead = Buffer.alloc(54);
    vlrHead.write('LASF_Projection', 2, 'ascii');
    vlrHead.writeUInt16LE(34735, 18);
    vlrHead.writeUInt16LE(vlrBody.length, 20);
    const head = Buffer.from(src.subarray(0, 227));
    head.writeUInt32LE(1, 100);
    head.writeUInt32LE(227 + 54 + vlrBody.length, 96);
    return new Uint8Array(Buffer.concat([head, vlrHead, vlrBody, src.subarray(227)]));
  };
  it('converts feet to metres', async () => {
    const m = await parseLas(read('room.las'));
    const ft = await parseLas(withGeoKey(9002));
    expect(ft.unitNote).toBe('ft');
    expect(m.unitNote).toBeUndefined();
    expect(ft.base[0]).toBeCloseTo(m.base[0] * 0.3048, 0);
  });
  it('knows US survey feet', async () => {
    expect((await parseLas(withGeoKey(9003))).unitNote).toBe('US ft');
  });
});
