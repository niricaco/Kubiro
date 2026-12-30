import { describe, expect, it } from 'vitest';
import { clashCsvRows, clashCsvText, CSV_FORMAT_HU, csvCell, csvLine, csvSafeText } from '../../src/utils/csv';
import { clashCsv } from '../../src/cli/queries';
import { en } from '../../src/i18n/en';
import { hu } from '../../src/i18n/hu';
import type { ClashRecord } from '../../src/types/bim';

describe('CSV cells keep text from model files as text', () => {
  it('a value a spreadsheet would read as a formula gets a leading apostrophe', () => {
    for (const v of ['=1+1', '@SUM(A1)', '\tx', '\rx', '+SUM(A1)', '-A1=B1', "+a|'b'!A0"]) expect(csvSafeText(v), JSON.stringify(v)).toBe(`'${v}`);
  });
  it('ordinary names, negative numbers and levels stay as they are', () => {
    for (const v of ['Wall 01', '-1', '+2.50 Level', 'a=b', 'e-mail@x', '']) expect(csvSafeText(v)).toBe(v);
    expect(csvCell(-12.5)).toBe('"-12.5"');
  });
  it('cells are quoted and quotes doubled', () => {
    expect(csvLine(['a "b"', 3, '=x'], ';')).toBe('"a ""b""";"3";"\'=x"');
  });
});

describe('clash report CSV', () => {
  const clash = {
    index: 1, severity: 'hard', penetrationMm: 12.345, status: 'open',
    modelAName: '=A.ifc', elementAName: '@name', elementAType: 'IfcWall',
    modelBName: 'B.ifc', elementBName: '+HYPERLINK("x")', elementBType: '-2',
    groupAName: '=g', groupBName: undefined, storeyName: '\tLevel',
  } as unknown as ClashRecord;

  it('the rows the app exports hold the same guarded text as the command line export', () => {
    const app = clashCsvRows([clash], en).map((r) => csvLine(r));
    expect(app[1]).toBe(`"1","${en.clashSeverity.hard}","12.345","open","'=A.ifc","'@name","IfcWall","B.ifc","'+HYPERLINK(""x"")","-2","'=g","","'\tLevel",""`);
    expect(csvLine(clashCsvRows([{ ...clash, partial: true }], en)[1])).toMatch(/,"not fully checked"$/);
    const cli = clashCsv([clash], 'en').replace('\ufeff', '').split('\r\n');
    expect(cli[0]).toBe(app[0]);
    expect(cli[1]).toBe(app[1].replace('"12.345"', '"12.3"'));
  });

  it('in Hungarian it opens in Hungarian Excel: semicolons, decimal commas, every header translated', () => {
    const [head, row] = clashCsvText([clash], hu, CSV_FORMAT_HU).replace('\ufeff', '').split('\r\n');
    expect(head.split(';')).toHaveLength(14); // the note is the last one: the others keep their place
    expect(head.startsWith('"Sorszám";"Típus"')).toBe(true);
    expect(row).toContain(';"12,345";');
    expect(clashCsv([clash], 'hu')).toContain(';"12,3";');
    // text from model files stays text with semicolons too
    for (const cell of ["'=A.ifc", "'@name", `'+HYPERLINK(""x"")`, "'=g", "'\tLevel"]) expect(row, cell).toContain(`;"${cell}"`);
    expect(row).not.toMatch(/(^|;)"[=@+\t]/);
  });
});
