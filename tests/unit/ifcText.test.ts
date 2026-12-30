import { describe, expect, it, vi } from 'vitest';
import * as WebIFC from 'web-ifc';
import { buildPropertySetLookup, getIfcApi, parseIfcFile } from '../../src/engine/ifcParser';
import { createRoundBodyTest, readElementHeader, readPropertySetsFromText } from '../../src/engine/ifcText';
import { argAt, decodeStepString, indexStepFile, createStepIndexer, refListAt, stringAt, typeAt } from '../../src/engine/stepText';
import { buildSampleIfcModels } from '../../src/engine/sampleIfcModels';
import type { IfcPropertySetInfo } from '../../src/types/bim';
import { readFileSync } from 'node:fs';

/** Names and texts only: the raw values (`data`) come from the file text alone, propertyData.test.ts checks them. */
const texts = (sets: IfcPropertySetInfo[] | undefined) => sets?.map((s) => ({ name: s.name, properties: s.properties.map(({ data: _data, ...shown }) => shown) }));

const enc = (s: string) => new TextEncoder().encode(s);
const HEAD = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('p.ifc','2026-01-01T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
`;
const TAIL = `ENDSEC;
END-ISO-10303-21;
`;

// every kind of property value, awkward strings and layout a real export can contain
const TRICKY = `${HEAD}#1=IFCPROPERTYSINGLEVALUE('Label',$,IFCLABEL('plain'),$);
#2=IFCPROPERTYSINGLEVALUE('Quote',$,IFCLABEL('it''s; #9=here'),$);
#3=IFCPROPERTYSINGLEVALUE('X2',$,IFCLABEL('T\\X2\\0171\\X0\\zv\\X2\\00E9\\X0\\delem'),$);
#4=IFCPROPERTYSINGLEVALUE('X',$,IFCLABEL('caf\\X\\E9 \\S\\i'),$);
#5=IFCPROPERTYSINGLEVALUE('Bool',$,IFCBOOLEAN(.T.),$);
#6=IFCPROPERTYSINGLEVALUE('BoolF',$,IFCBOOLEAN(.F.),$);
#8=IFCPROPERTYSINGLEVALUE('Real',$,IFCREAL(1.23456789),$);
#9=IFCPROPERTYSINGLEVALUE('RealInt',$,IFCREAL(3.),$);
#10=IFCPROPERTYSINGLEVALUE('Int',$,IFCINTEGER(42),$);
#11=IFCPROPERTYSINGLEVALUE('Exp',$,IFCLENGTHMEASURE(1.5E-3),$);
#12=IFCPROPERTYSINGLEVALUE('Null',$,$,$);
#13=IFCPROPERTYSINGLEVALUE('Backslash',$,IFCTEXT('a\\\\b'),$);
#16=IFCPROPERTYBOUNDEDVALUE('Bounded',$,IFCREAL(9.5),IFCREAL(1.5),$,$);
#17=IFCPROPERTYSINGLEVALUE('',$,IFCLABEL('noname'),$);
#18=IFCPROPERTYSINGLEVALUE('Utf8 árvíztűrő',$,IFCLABEL('tükörfúrógép'),$);
#19=IFCPROPERTYSINGLEVALUE('Neg',$,IFCREAL(-0.5),$);
#20=IFCPROPERTYSINGLEVALUE('Ident',$,IFCIDENTIFIER('ID-1'),$);
#21=IFCPROPERTYSINGLEVALUE( 'Spaces' , $ , IFCLABEL( 'sp aced' ) , $ ) ;
#22=IFCPROPERTYSINGLEVALUE('Multi',$,
  IFCLABEL('line'),$);
#23=IFCPROPERTYSINGLEVALUE('Big',$,IFCINTEGER(123456789012),$);
#24=IFCPROPERTYSINGLEVALUE('X4',$,IFCLABEL('\\X4\\0001F600\\X0\\ ok'),$);
#25=IFCPROPERTYSINGLEVALUE('EnumVal',$,IFCLABEL(.NOTDEFINED.),$);
#26=IFCPROPERTYSINGLEVALUE('Tiny',$,IFCREAL(0.0004),$);
#27=IFCPROPERTYSINGLEVALUE('BareNum',$,12.5,$);
#28=IFCPROPERTYSINGLEVALUE('BareStr',$,'bare',$);
/* a comment; with 'a quote and #99=IFCWALL( inside */
#29=IFCPROPERTYSINGLEVALUE('AfterComment',$,IFCLABEL('ok'),$); #30=IFCPROPERTYSINGLEVALUE('SameLine',$,IFCLABEL('two on a line'),$);
#40=IFCQUANTITYLENGTH('Len',$,$,12.3456);
#41=IFCQUANTITYAREA('Area',$,$,7.);
#42=IFCQUANTITYVOLUME('Vol',$,$,0.125);
#43=IFCQUANTITYWEIGHT('Weight',$,$,100.5);
#44=IFCQUANTITYCOUNT('Count',$,$,3);
#50=IFCPROPERTYSET('g1',$,'Pset_A',$,(#1,#2,#3,#4,#5,#6,#8,#9,#10,#11,#12,#13,#16,#17,#18,#19,#20,#21,#22,#23,#24,#25,#26,#27,#28,#29,#30,#999));
#51=IFCELEMENTQUANTITY('g2',$,'Qto_A',$,$,(#40,#41,#42,#43,#44));
#52=IFCPROPERTYSET('g3',$,$,$,(#1));
#53=IFCPROPERTYSET('g4',$,'Empty',$,());
#60=IFCRELDEFINESBYPROPERTIES('r1',$,$,$,(#100,#101),#50);
#61=IFCRELDEFINESBYPROPERTIES('r2',$,$,$,(#100),#51);
#62=IFCRELDEFINESBYPROPERTIES('r3',$,$,$,(#101),#52);
#63=IFCRELDEFINESBYPROPERTIES('r4',$,$,$,(#101),#53);
#64=IFCRELDEFINESBYPROPERTIES('r5',$,$,$,(#101),#777);
#100=IFCWALL('3YvctVUKr0kugbFTf53O9L',$,'Wall ''A''',$,'Type X',$,$,$,$);
#101=IFCBEAM('3ZvctVUKr0kugbFTf53O9L',$,$,$,$,$,$,$,$);
${TAIL}`;

async function open(buffer: Uint8Array) {
  const api = await getIfcApi();
  const modelID = api.OpenModel(buffer, { COORDINATE_TO_ORIGIN: false });
  return { api, modelID };
}

describe('STEP text reader', () => {
  it('finds every instance line, whatever strings, comments and line layout hide', () => {
    const ix = indexStepFile(enc(TRICKY));
    expect([...ix.ids]).not.toContain(99);
    expect([...ix.ids]).toContain(30);
    expect(ix.count).toBe(TRICKY.split('\n').filter((l) => /^#\d+=/.test(l)).length + 1);
    expect(typeAt(ix.buffer, ix.offsetOf(100))).toBe('IFCWALL');
    expect(ix.offsetOf(99)).toBe(-1);
    expect(ix.offsetOf(5_000_000)).toBe(-1);
  });
  it('gives the same index in one pass and in small pieces', () => {
    const buf = enc(TRICKY);
    const whole = indexStepFile(buf);
    const piecewise = createStepIndexer(buf);
    let rounds = 0;
    while (!piecewise.advance(37)) rounds++;
    const pieces = piecewise.finish();
    expect(rounds).toBeGreaterThan(20);
    expect([...pieces.ids]).toEqual([...whole.ids]);
    expect([...pieces.offsets]).toEqual([...whole.offsets]);
  });
  it('indexes files with far-apart instance ids', () => {
    const ix = indexStepFile(enc(`${HEAD}#5=IFCWALL('a',$,'W',$,$,$,$,$,$);\n#4000000000=IFCBEAM('b',$,'B',$,$,$,$,$,$);\n${TAIL}`));
    expect(typeAt(ix.buffer, ix.offsetOf(4000000000))).toBe('IFCBEAM');
    expect(stringAt(ix.buffer, argAt(ix.buffer, ix.offsetOf(5), 2))).toBe('W');
  });
  it('reads arguments by position and decodes the string directives', () => {
    const ix = indexStepFile(enc(TRICKY));
    const b = ix.buffer;
    expect(stringAt(b, argAt(b, ix.offsetOf(100), 2))).toBe("Wall 'A'");
    expect(stringAt(b, argAt(b, ix.offsetOf(101), 2))).toBeNull();
    expect(argAt(b, ix.offsetOf(101), 20)).toBe(-1);
    const refs: number[] = [];
    expect(refListAt(b, argAt(b, ix.offsetOf(60), 4), refs)).toBe(true);
    expect(refs).toEqual([100, 101]);
    expect(decodeStepString('T\\X2\\01710171\\X0\\z \\S\\i \\X\\E9 \\\\ \\PA\\x')).toBe('Tűűz é é \\ x');
  });
});

describe('IFC properties read from the file text', () => {
  const lookups = async (buffer: Uint8Array) => {
    const { api, modelID } = await open(buffer);
    const viaApi = await buildPropertySetLookup(api, modelID, undefined, 'en');
    const ix = indexStepFile(buffer);
    expect(ix.count).toBe(api.GetAllLines(modelID).size());
    const viaText = (await readPropertySetsFromText(ix, 'en')).byElement;
    api.CloseModel(modelID);
    return { viaApi, viaText, ix };
  };

  it('match what web-ifc returns line by line, for every kind of value', async () => {
    const { viaApi, viaText } = await lookups(enc(TRICKY));
    expect([...viaText.keys()].sort()).toEqual([...viaApi.keys()].sort());
    expect(texts(viaText.get(100))).toEqual(viaApi.get(100));
    expect(texts(viaText.get(101))).toEqual(viaApi.get(101));
    const a = viaText.get(100)![0].properties;
    const val = (n: string) => a.find((p) => p.name === n)?.value;
    expect(val('Quote')).toBe("it's; #9=here");
    expect(val('X2')).toBe('Tűzvédelem');
    expect(val('Bool')).toBe('Yes');
    expect(val('Real')).toBe('1.235');
    expect(val('RealInt')).toBe('3');
    expect(val('Null')).toBe('—');
    expect(val('Utf8 árvíztűrő')).toBe('tükörfúrógép');
    expect(val('SameLine')).toBe('two on a line');
    expect(texts(viaText.get(100))![1]).toEqual({ name: 'Qto_A', properties: [
      { name: 'Len', value: '12.346' }, { name: 'Area', value: '7' }, { name: 'Vol', value: '0.125' }, { name: 'Weight', value: '100.500' }, { name: 'Count', value: '3' },
    ] });
  });

  it('show list, enumerated and three-valued properties as text (web-ifc objects used to leak into the panel)', async () => {
    const src = `${HEAD}#1=IFCPROPERTYENUMERATEDVALUE('Enum',$,(IFCLABEL('A'),IFCLABEL('B')),$);
#2=IFCPROPERTYLISTVALUE('List',$,(IFCLABEL('one'),IFCREAL(2.5)),$);
#3=IFCPROPERTYSINGLEVALUE('Logical',$,IFCLOGICAL(.U.),$);
#4=IFCQUANTITYTIME('Time',$,$,60.);
#5=IFCPROPERTYSET('g',$,'P',$,(#1,#2,#3));
#6=IFCELEMENTQUANTITY('q',$,'Q',$,$,(#4));
#7=IFCRELDEFINESBYPROPERTIES('r',$,$,$,(#9),#5);
#8=IFCRELDEFINESBYPROPERTIES('s',$,$,$,(#9),#6);
#9=IFCWALL('w',$,'W',$,$,$,$,$,$);
${TAIL}`;
    const ix = indexStepFile(enc(src));
    const sets = (await readPropertySetsFromText(ix, 'en')).byElement.get(9)!;
    expect(texts(sets)![0].properties).toEqual([{ name: 'Enum', value: 'A, B' }, { name: 'List', value: 'one, 2.500' }, { name: 'Logical', value: 'Unknown' }]);
    expect(texts(sets)![1].properties).toEqual([{ name: 'Time', value: '60' }]);
  });

  it('match web-ifc on the sample project and on the fixtures', async () => {
    const buffers: Uint8Array[] = buildSampleIfcModels().map((s) => s.buffer);
    for (const f of ['storeys.ifc', 'geo.ifc', 'geo_mm.ifc']) buffers.push(new Uint8Array(readFileSync(`tests/fixtures/${f}`)));
    let sets = 0;
    for (const buffer of buffers) {
      const { viaApi, viaText } = await lookups(buffer);
      expect([...viaText.keys()].sort((x, y) => x - y)).toEqual([...viaApi.keys()].sort((x, y) => x - y));
      for (const [id, list] of viaApi) expect(texts(viaText.get(id))).toEqual(list);
      sets += viaApi.size;
    }
    expect(sets).toBeGreaterThan(20);
  });

  it('store identical properties and identical sets once', async () => {
    let src = HEAD;
    let id = 1;
    const walls: number[] = [];
    for (let i = 0; i < 50; i++) {
      const p1 = id++, p2 = id++, ps = id++, w = id++, r = id++;
      src += `#${p1}=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('REI60'),$);\n#${p2}=IFCPROPERTYSINGLEVALUE('Mark',$,IFCLABEL('M${i % 2}'),$);\n`;
      src += `#${ps}=IFCPROPERTYSET('g${i}',$,'Pset_WallCommon',$,(#${p1},#${p2}));\n#${w}=IFCWALL('w${i}',$,'W${i}',$,$,$,$,$,$);\n#${r}=IFCRELDEFINESBYPROPERTIES('r${i}',$,$,$,(#${w}),#${ps});\n`;
      walls.push(w);
    }
    const by = (await readPropertySetsFromText(indexStepFile(enc(src + TAIL)), 'en')).byElement;
    const distinctSets = new Set(walls.map((w) => by.get(w)![0]));
    const distinctItems = new Set(walls.flatMap((w) => by.get(w)![0].properties));
    expect(distinctSets.size).toBe(2);
    expect(distinctItems.size).toBe(3);
  });

  it('element name, GlobalId and class match web-ifc', async () => {
    for (const s of buildSampleIfcModels()) {
      const { api, modelID } = await open(s.buffer);
      const ix = indexStepFile(s.buffer);
      const ids: number[] = [];
      api.StreamAllMeshes(modelID, (m) => ids.push(m.expressID));
      expect(ids.length).toBeGreaterThan(3);
      for (const id of ids) {
        const line = api.GetLine(modelID, id, false);
        const h = readElementHeader(ix, id)!;
        expect(h.name).toBe(String(line.Name?.value ?? ''));
        expect(h.globalId).toBe(String(line.GlobalId?.value ?? ''));
        expect(api.GetNameFromTypeCode(api.GetTypeCodeFromName(h.type))).toBe(api.GetNameFromTypeCode(api.GetLineType(modelID, id)));
      }
      api.CloseModel(modelID);
    }
  });
});

describe('strings that are not what the standard says', () => {
  it('a broken character code is kept as text or replaced, never an error', () => {
    // parseInt would read "-0000001" as -1, and String.fromCodePoint(-1) throws
    expect(() => decodeStepString('a\\X4\\-0000001\\X0\\b')).not.toThrow();
    expect(decodeStepString('a\\X4\\-0000001\\X0\\b')).toBe('a\\X4\\-0000001\\X0\\b'); // kept as written
    expect(decodeStepString('a\\X4\\00110000\\X0\\b')).toBe('a\ufffdb'); // beyond Unicode
    expect(decodeStepString('a\\X4\\0000D800\\X0\\b')).toBe('a\ufffdb'); // half a surrogate pair
    expect(decodeStepString('a\\X4\\0001F600\\X0\\b')).toBe('a\u{1F600}b');
    expect(decodeStepString('a\\X2\\+0E9\\X0\\b')).toMatch(/^a.*b$/);
    expect(decodeStepString('a\\X2\\ 0E9\\X0\\b')).toMatch(/^a.*b$/);
    expect(decodeStepString('a\\X\\-1b')).toBe('a\\X\\-1b');
    expect(decodeStepString('a\\X\\E')).toBe('a\\X\\E');
    expect(decodeStepString('a\\X2\\00E9')).toBe('a\u00e9'); // not closed
  });
  it('a file with such a value in a property and in an element name opens, with everything else as before', async () => {
    const sample = buildSampleIfcModels()[0];
    const clean = await parseIfcFile(sample.buffer, sample.fileName, 0, null, false);
    const text = new TextDecoder().decode(sample.buffer);
    const bad = "a\\X4\\-0000001\\X0\\b";
    let props = 0;
    const broken = text
      .replace(/(IFCPROPERTYSINGLEVALUE\('[^']*',\$,IFC(?:LABEL|TEXT|IDENTIFIER)\(')[^']*'/g, (m, head) => (props++ < 3 ? `${head}${bad}'` : m))
      .replace(/(=IFCWALL[A-Z]*\('[^']*',#\d+,')[^']*'/, `$1${bad}'`);
    expect(props).toBeGreaterThan(0);
    expect(broken).not.toBe(text);
    const { model } = await parseIfcFile(enc(broken), sample.fileName, 0, null, false);
    expect(model.elements.size).toBe(clean.model.elements.size);
    const values = [...model.elements.values()].flatMap((e) => e.propertySets.flatMap((ps) => ps.properties.map((p) => p.value)));
    const cleanValues = [...clean.model.elements.values()].flatMap((e) => e.propertySets.flatMap((ps) => ps.properties.map((p) => p.value)));
    expect(values.length).toBe(cleanValues.length);
    expect(values.some((v) => /^a.*b$/.test(v))).toBe(true);
    expect(values.filter((v, i) => v === cleanValues[i]).length).toBeGreaterThan(values.length * 0.5);
  });
  it('bytes that are not UTF-8 are read as Latin-1 instead of replacement characters', () => {
    const bytes = enc(`${HEAD}#1=IFCWALL('g',$,'F_l',$,$,$,$,$,$);\n${TAIL}`);
    bytes[bytes.lastIndexOf(95)] = 0xe9; // the "_" becomes a lone 0xE9: "é" in Latin-1, invalid as UTF-8
    const ix = indexStepFile(bytes);
    expect(readElementHeader(ix, 1)?.name).toBe('F\u00e9l');
  });
});

describe('lines that are not closed', () => {
  // `(` without its `)`: the engine takes the `;` as the end of the instance, and so must the text reader. It used to read
  // on to the end of the file for every such line (600 KB: 5 s without a pause, 5 MB: minutes).
  const broken = (n: number) => {
    let src = HEAD;
    for (let i = 0; i < n; i++) {
      const p = 4 * i + 10;
      src += `#${p}=IFCPROPERTYSINGLEVALUE('N${i}',$,IFCLABEL('v'),$;\n#${p + 1}=IFCPROPERTYSET('g',$,'P',$,(#${p};\n`;
      src += `#${p + 2}=IFCRELDEFINESBYPROPERTIES('r',$,$,$,(#1),#${p + 1});\n#${p + 3}=IFCWALL('w',$;\n`;
    }
    return enc(src + TAIL);
  };
  it('are read up to their own semicolon', async () => {
    const buf = broken(4000);
    const t0 = performance.now();
    const ix = indexStepFile(buf);
    const sets = (await readPropertySetsFromText(ix, 'en')).byElement.get(1)!;
    const round = createRoundBodyTest(ix);
    for (const id of ix.ids) {
      readElementHeader(ix, id);
      round(id);
    }
    expect(performance.now() - t0).toBeLessThan(1500); // 40 ms here; more than 10 s when every line is read to the end of the file
    expect(sets.length).toBe(4000);
    expect(texts(sets)![7]).toEqual({ name: 'P', properties: [{ name: 'N7', value: 'v' }] });
    expect(readElementHeader(ix, 13)).toEqual({ type: 'IFCWALL', globalId: 'w', name: '', objectType: '' });
  });
  it('one shape shared by many elements is looked at once', () => {
    let src = `${HEAD}#1=IFCPRODUCTDEFINITIONSHAPE($,$,(${'#2,'.repeat(20000)}#2));\n#2=IFCSHAPEREPRESENTATION($,'Axis','x',(#3));\n`;
    for (let i = 0; i < 4000; i++) src += `#${i + 10}=IFCWALL('g',$,'n',$,$,$,#1,$,$);\n`;
    const ix = indexStepFile(enc(src + TAIL));
    const round = createRoundBodyTest(ix);
    const t0 = performance.now();
    for (const id of ix.ids) expect(round(id)).toBe(false);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});

describe('values the standard allows but few exporters write', () => {
  it('match web-ifc: a comment after a number, a binary value, a code page', async () => {
    const buf = enc(`${HEAD}#1=IFCPROPERTYSINGLEVALUE('Comment',$,IFCREAL(1.5/* mm */),$);
#2=IFCPROPERTYSINGLEVALUE('Binary',$,IFCBINARY("0AF"),$);
#3=IFCPROPERTYSINGLEVALUE('Cyrillic',$,IFCLABEL('\\PE\\\\S\\i'),$);
#4=IFCQUANTITYLENGTH('Len',$,$,2.25E+01 /* m */);
#5=IFCPROPERTYSET('g',$,'P',$,(#1,#2,#3));
#6=IFCELEMENTQUANTITY('q',$,'Q',$,$,(#4));
#7=IFCRELDEFINESBYPROPERTIES('r',$,$,$,(#9),#5);
#8=IFCRELDEFINESBYPROPERTIES('s',$,$,$,(#9),#6);
#9=IFCWALL('w',$,'W',$,$,$,$,$,$);
${TAIL}`);
    const { api, modelID } = await open(buf);
    const viaApi = (await buildPropertySetLookup(api, modelID, undefined, 'en')).get(9);
    api.CloseModel(modelID);
    const viaText = (await readPropertySetsFromText(indexStepFile(buf), 'en')).byElement.get(9);
    expect(texts(viaText)).toEqual(viaApi);
    expect(viaText!.flatMap((s) => s.properties.map((p) => p.value))).toEqual(['1.500', '0AF', '\u0449', '22.500']);
  });
  it('the code page counts from where it is given: Hungarian letters of ISO 8859-2', () => {
    expect(decodeStepString('\\S\\u \\PB\\\\S\\u \\S\\{ \\S\\i')).toBe('\u00f5 \u0151 \u0171 \u00e9');
  });
  it('reads a code page the runtime does not have as Latin-1', () => {
    vi.stubGlobal('TextDecoder', class { constructor() { throw new RangeError('no such encoding'); } });
    try {
      expect(decodeStepString('\\PG\\\\S\\i')).toBe('\u00e9'); // a page no other test asks for: decoders are kept
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('IFC geometry asked for in blocks', () => {
  it('loads exactly the elements one StreamAllMeshes call gives, with their names and property sets', async () => {
    for (const s of buildSampleIfcModels()) {
      const { api, modelID } = await open(s.buffer);
      const expected: number[] = [];
      api.StreamAllMeshes(modelID, (m: WebIFC.FlatMesh) => {
        let tri = 0;
        for (let i = 0; i < m.geometries.size(); i++) tri += 1;
        if (tri > 0) expected.push(m.expressID);
      });
      const names = new Map(expected.map((id) => [id, String(api.GetLine(modelID, id, false).Name?.value ?? '')]));
      api.CloseModel(modelID);
      const { model } = await parseIfcFile(s.buffer, s.fileName, 0, null, false);
      expect([...model.elements.keys()].sort((a, b) => a - b)).toEqual(expected.sort((a, b) => a - b));
      for (const el of model.elements.values()) {
        if (names.get(el.expressID)) expect(el.name).toBe(names.get(el.expressID));
        expect(el.ifcType).toMatch(/^Ifc[A-Z]/);
        expect(el.worldBox.isEmpty()).toBe(false);
      }
      expect([...model.elements.values()].some((e) => e.propertySets.length > 0)).toBe(true);
    }
  });
});
