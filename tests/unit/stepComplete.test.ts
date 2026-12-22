import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { looksCutOff } from '../../src/utils/stepComplete';

const ifc = readFileSync('tests/fixtures/storeys.ifc', 'latin1');
const bytes = (s: string) => Uint8Array.from(s, (ch) => ch.charCodeAt(0) & 0xff);

describe('a cut-off IFC/STEP file', () => {
  it('a whole file is not flagged, also with blank lines, NUL padding or lower-case keywords at the end', () => {
    expect(looksCutOff(bytes(ifc))).toBe(false);
    expect(looksCutOff(bytes(ifc + '\r\n'.repeat(4000)))).toBe(false);
    expect(looksCutOff(bytes(ifc + '\0'.repeat(3000)))).toBe(false);
    expect(looksCutOff(bytes(ifc.replace('END-ISO-10303-21', 'end-iso-10303-21')))).toBe(false);
    expect(looksCutOff(bytes(readFileSync('tests/fixtures/box.step', 'latin1')))).toBe(false);
  });
  it('a file that stopped half way, or just before its last line, is flagged', () => {
    expect(looksCutOff(bytes(ifc.slice(0, Math.floor(ifc.length * 0.6))))).toBe(true);
    expect(looksCutOff(bytes(ifc.slice(0, ifc.lastIndexOf('END-ISO-10303-21'))))).toBe(true);
    expect(looksCutOff(new Uint8Array(0))).toBe(true);
  });
});
