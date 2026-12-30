// One place for writing CSV cells, shared by every CSV export (quantities, clash report; app, CLI and MCP).

/**
 * Text from model files must stay text when the CSV is opened in a spreadsheet: a value that the spreadsheet would
 * read as a formula gets a leading apostrophe. A leading + or - is only prefixed together with a call or link, so
 * "-1" or "+2.50 Level" stay as they are.
 */
export function csvSafeText(v: string): string {
  return /^[=@\t\r]/.test(v) || /^[+-].*[(!|=]/.test(v) ? `'${v}` : v;
}

/** A quoted CSV cell. Numbers are written as they are; text is kept from running as a formula. */
export function csvCell(v: string | number): string {
  const s = typeof v === 'number' ? String(v) : csvSafeText(v);
  return `"${s.replace(/"/g, '""')}"`;
}

export function csvLine(values: (string | number)[], sep = ','): string {
  return values.map(csvCell).join(sep);
}

export interface CsvFormat {
  /** Field separator: ',' for English Excel, ';' where the decimal mark is a comma (e.g. Hungarian Excel). */
  sep: ',' | ';';
  decimal: '.' | ',';
}

export const CSV_FORMAT_EN: CsvFormat = { sep: ',', decimal: '.' };
export const CSV_FORMAT_HU: CsvFormat = { sep: ';', decimal: ',' };

interface ClashCsvRow {
  index: number;
  severity: string;
  penetrationMm: number;
  status: string;
  modelAName: string;
  elementAName: string;
  elementAType: string;
  modelBName: string;
  elementBName: string;
  elementBType: string;
  groupAName?: string;
  groupBName?: string;
  storeyName: string;
  partial?: boolean;
}

interface ClashCsvLabels {
  clashCsv: Record<
    'headerIndex' | 'headerType' | 'headerPenetration' | 'headerStatus' | 'headerModelA' | 'headerElementA' | 'headerCategoryA' | 'headerModelB' | 'headerElementB' | 'headerCategoryB' | 'headerGroupA' | 'headerGroupB' | 'headerStorey' | 'headerNote' | 'partial',
    string
  >;
  clashSeverity: { hard: string; clearance: string };
}

/** The clash report as rows (header first): the same columns in the app, the command line and the MCP server. */
export function clashCsvRows(clashes: ClashCsvRow[], t: ClashCsvLabels, penetration: (mm: number) => number = (mm) => mm): (string | number)[][] {
  const h = t.clashCsv;
  const header = [h.headerIndex, h.headerType, h.headerPenetration, h.headerStatus, h.headerModelA, h.headerElementA, h.headerCategoryA, h.headerModelB, h.headerElementB, h.headerCategoryB, h.headerGroupA, h.headerGroupB, h.headerStorey, h.headerNote];
  const rows = clashes.map((c) => [
    c.index, c.severity === 'hard' ? t.clashSeverity.hard : t.clashSeverity.clearance, penetration(c.penetrationMm), String(c.status),
    c.modelAName, c.elementAName, c.elementAType, c.modelBName, c.elementBName, c.elementBType,
    c.groupAName ?? '', c.groupBName ?? '', c.storeyName, c.partial ? h.partial : '',
  ]);
  return [header, ...rows];
}

/** The clash report as the text of a CSV file. BOM so Excel reads UTF-8; CRLF line ends as in RFC 4180. */
export function clashCsvText(clashes: ClashCsvRow[], t: ClashCsvLabels, format: CsvFormat = CSV_FORMAT_EN, penetration?: (mm: number) => number): string {
  const cell = (v: string | number) => (typeof v === 'number' && format.decimal === ',' ? String(v).replace('.', ',') : v);
  return '\ufeff' + clashCsvRows(clashes, t, penetration).map((r) => csvLine(r.map(cell), format.sep)).join('\r\n');
}
