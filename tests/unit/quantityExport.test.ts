import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CSV_FORMAT_HU, meshQuantities, quantityCsv } from '../../src/utils/quantityExport';

describe('quantityExport', () => {
  it('computes area and volume of a closed box mesh', () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 4));
    mesh.updateMatrixWorld(true);
    const q = meshQuantities([mesh])!;
    expect(q.area).toBeCloseTo(2 * (6 + 8 + 12), 6);
    expect(q.volume).toBeCloseTo(24, 6);
  });
  it('applies the world matrix', () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    mesh.scale.set(2, 2, 2);
    mesh.updateMatrixWorld(true);
    expect(meshQuantities([mesh])!.volume).toBeCloseTo(8, 6);
  });
  it('returns null without meshes and escapes csv', () => {
    expect(meshQuantities([])).toBeNull();
    const csv = quantityCsv(
      [{ file: 'a"b', category: 'Wall', level: '', name: 'n', globalId: 'g', lengthM: 1.23456789, widthM: null, heightM: 2, surfaceM2: null, volumeM3: null, source: '', type: '', materials: '', note: '' }],
      ['h1'],
    );
    expect(csv).toContain('"a""b"');
    expect(csv).toContain('"1.2346"');
  });
  it('uses ; and decimal comma for Hungarian Excel, CRLF, BOM, and defuses formulas', () => {
    const row = { file: '=HYPERLINK("x")', category: 'Wall', level: '-1', name: '-2+cmd|x!A1', globalId: '@g', lengthM: 1.5, widthM: null, heightM: 2, surfaceM2: null, volumeM3: null, source: '', type: '=1+1', materials: '@Steel', note: 'open' as const };
    const csv = quantityCsv([row, row], ['a', 'b'], CSV_FORMAT_HU);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('"a";"b"\r\n');
    expect(csv).toContain('"\'=HYPERLINK(""x"")";"Wall";"-1";"\'-2+cmd|x!A1";"\'@g";"1,5";"";"2"');
    expect(csv).toContain('"\'=1+1";"\'@Steel";"open mesh"');
  });
});
