// Generates tests/fixtures/red-box.glb: a 2 x 1 x 1 m box with a plain red material (own-generated, no third-party data).
import fs from 'node:fs';
import { unzipSync, zipSync } from 'fflate';
import { buildE57 } from './e57Writer.mjs';
const P = [[0,0,0],[2,0,0],[2,1,0],[0,1,0],[0,0,1],[2,0,1],[2,1,1],[0,1,1]];
const I = [0,2,1,0,3,2, 4,5,6,4,6,7, 0,1,5,0,5,4, 2,3,7,2,7,6, 1,2,6,1,6,5, 3,0,4,3,4,7];
const pos = Buffer.alloc(P.length * 12);
P.forEach((v, i) => v.forEach((c, k) => pos.writeFloatLE(c, i * 12 + k * 4)));
const idx = Buffer.alloc(I.length * 2);
I.forEach((v, i) => idx.writeUInt16LE(v, i * 2));
const bin = Buffer.concat([pos, idx, Buffer.alloc((4 - ((pos.length + idx.length) % 4)) % 4)]);
const json = {
  asset: { version: '2.0' },
  scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'RedBox' }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
  materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.8, 0.1, 0.1, 1] } }],
  accessors: [
    { bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [0,0,0], max: [2,1,1] },
    { bufferView: 1, componentType: 5123, count: I.length, type: 'SCALAR' },
  ],
  bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.length }, { buffer: 0, byteOffset: pos.length, byteLength: idx.length }],
  buffers: [{ byteLength: bin.length }],
};
let j = Buffer.from(JSON.stringify(json));
j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 0x20)]);
const head = Buffer.alloc(12);
head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + j.length + 8 + bin.length, 8);
const ch = (len, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.write(type, 4, 'latin1'); return b; };
fs.mkdirSync('tests/fixtures', { recursive: true });
fs.writeFileSync('tests/fixtures/red-box.glb', Buffer.concat([head, ch(j.length, 'JSON'), j, ch(bin.length, 'BIN\0'), bin]));
console.log('wrote tests/fixtures/red-box.glb');

// tests/fixtures/annotated.dxf: own-generated 2D drawing with the entity kinds a plan usually has
// (text, mtext, point, hatch, solid without Z, dimension block, block insert with attribute).
const g = (code, v) => `${code}\n${v}\n`;
const dxf = [];
const add = (...pairs) => pairs.forEach(([c, v]) => dxf.push(g(c, v)));
add([0, 'SECTION'], [2, 'HEADER'], [9, '$INSUNITS'], [70, 4], [0, 'ENDSEC']);
add([0, 'SECTION'], [2, 'TABLES'], [0, 'TABLE'], [2, 'LAYER'], [70, 2],
  [0, 'LAYER'], [2, 'PLAN'], [70, 0], [62, 3], [6, 'CONTINUOUS'],
  [0, 'LAYER'], [2, 'NOTES'], [70, 0], [62, 1], [6, 'CONTINUOUS'], [0, 'ENDTAB'], [0, 'ENDSEC']);
add([0, 'SECTION'], [2, 'BLOCKS']);
add([0, 'BLOCK'], [8, 0], [2, 'SPR'], [70, 0], [10, 0], [20, 0], [30, 0], [3, 'SPR'],
  [0, 'CIRCLE'], [8, 0], [10, 0], [20, 0], [30, 0], [40, 100],
  [0, 'ATTDEF'], [8, 0], [10, 150], [20, 0], [30, 0], [40, 80], [1, 'K'], [3, 'Prompt'], [2, 'TAG'], [70, 0],
  [0, 'ENDBLK'], [8, 0]);
add([0, 'BLOCK'], [8, 0], [2, '*D1'], [70, 1], [10, 0], [20, 0], [30, 0], [3, '*D1'],
  [0, 'LINE'], [8, 'NOTES'], [10, 0], [20, 3000], [30, 0], [11, 2000], [21, 3000], [31, 0],
  [0, 'MTEXT'], [8, 'NOTES'], [10, 1000], [20, 3050], [30, 0], [40, 120], [71, 1], [1, '2000'],
  [0, 'ENDBLK'], [8, 0]);
add([0, 'ENDSEC']);
add([0, 'SECTION'], [2, 'ENTITIES']);
add([0, 'LWPOLYLINE'], [8, 'PLAN'], [90, 4], [70, 1], [10, 0], [20, 0], [10, 2000], [20, 0], [10, 2000], [20, 1500], [10, 0], [20, 1500]);
add([0, 'SOLID'], [8, 'PLAN'], [10, 100], [20, 100], [11, 400], [21, 100], [12, 100], [22, 300], [13, 400], [23, 300]);
add([0, 'TEXT'], [8, 'NOTES'], [10, 100], [20, 1700], [30, 0], [40, 150], [1, 'ROOM 101']);
add([0, 'MTEXT'], [8, 'NOTES'], [10, 1000], [20, 2400], [30, 0], [40, 100], [71, 1], [1, 'Line one\\PLine two']);
add([0, 'POINT'], [8, 'PLAN'], [10, 500], [20, 700], [30, 0]);
add([0, 'HATCH'], [8, 'PLAN'], [10, 0], [20, 0], [30, 0], [210, 0], [220, 0], [230, 1], [2, 'SOLID'], [70, 1], [71, 0], [91, 1],
  [92, 1], [93, 3],
  [72, 1], [10, 1200], [20, 200], [11, 1800], [21, 200],
  [72, 1], [10, 1800], [20, 200], [11, 1500], [21, 600],
  [72, 1], [10, 1500], [20, 600], [11, 1200], [21, 200],
  [97, 0], [75, 0], [76, 1], [98, 0]);
add([0, 'INSERT'], [8, 'PLAN'], [2, 'SPR'], [10, 1000], [20, 800], [30, 0], [66, 1],
  [0, 'ATTRIB'], [8, 'PLAN'], [10, 1150], [20, 800], [30, 0], [40, 80], [1, 'S1'], [2, 'TAG'], [70, 0],
  [0, 'SEQEND'], [8, 'PLAN']);
add([0, 'DIMENSION'], [8, 'NOTES'], [2, '*D1'], [10, 0], [20, 3000], [30, 0], [11, 1000], [21, 3050], [31, 0], [70, 1], [13, 0], [23, 2900], [33, 0], [14, 2000], [24, 2900], [34, 0]);
add([0, 'ENDSEC'], [0, 'EOF']);
fs.writeFileSync('tests/fixtures/annotated.dxf', dxf.join(''));
console.log('wrote tests/fixtures/annotated.dxf');

// tests/fixtures/stray.dxf: a 10 x 10 m grid of lines (mm) plus two stray lines ~700 km away.
const sd = [];
const sadd = (...pairs) => pairs.forEach(([c, v]) => sd.push(g(c, v)));
sadd([0, 'SECTION'], [2, 'ENTITIES']);
for (let i = 0; i <= 20; i++) {
  sadd([0, 'LINE'], [8, 'PLAN'], [10, i * 500], [20, 0], [30, 0], [11, i * 500], [21, 10000], [31, 0]);
  sadd([0, 'LINE'], [8, 'PLAN'], [10, 0], [20, i * 500], [30, 0], [11, 10000], [21, i * 500], [31, 0]);
}
for (let i = 0; i < 400; i++) sadd([0, 'LINE'], [8, 'PLAN'], [10, 100 + i * 20], [20, 5000], [30, 0], [11, 110 + i * 20], [21, 5100], [31, 0]);
sadd([0, 'LINE'], [8, 'PLAN'], [10, 0], [20, 0], [30, 0], [11, 686000000], [21, 686000000], [31, 0]);
sadd([0, 'LINE'], [8, 'PLAN'], [10, 5], [20, 5], [30, 0], [11, 6.8e8], [21, 1000], [31, 0]);
sadd([0, 'ENDSEC'], [0, 'EOF']);
fs.writeFileSync('tests/fixtures/stray.dxf', sd.join(''));
console.log('wrote tests/fixtures/stray.dxf');

// ---- Mesh fixtures for the "every format" e2e tests: two unit boxes, own-generated ----
const boxVerts = (ox) => [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]].map(([x, y, z]) => [x + ox, y, z]);
const boxTris = [0,2,1,0,3,2, 4,5,6,4,6,7, 0,1,5,0,5,4, 2,3,7,2,7,6, 1,2,6,1,6,5, 3,0,4,3,4,7];
// OBJ with two named objects
{
  let out = '# two boxes\n';
  let base = 1;
  for (const [name, ox] of [['BoxA', 0], ['BoxB', 2]]) {
    out += `o ${name}\n`;
    for (const v of boxVerts(ox)) out += `v ${v.join(' ')}\n`;
    for (let i = 0; i < boxTris.length; i += 3) out += `f ${boxTris[i] + base} ${boxTris[i + 1] + base} ${boxTris[i + 2] + base}\n`;
    base += 8;
  }
  fs.writeFileSync('tests/fixtures/two-boxes.obj', out);
}
// ASCII STL (one solid)
{
  let out = 'solid box\n';
  const v = boxVerts(0);
  for (let i = 0; i < boxTris.length; i += 3) {
    out += 'facet normal 0 0 0\nouter loop\n';
    for (let k = 0; k < 3; k++) out += `vertex ${v[boxTris[i + k]].join(' ')}\n`;
    out += 'endloop\nendfacet\n';
  }
  out += 'endsolid box\n';
  fs.writeFileSync('tests/fixtures/box.stl', out);
}
// COLLADA with two geometry nodes
{
  const geo = (id, ox) => {
    const v = boxVerts(ox).flat().join(' ');
    return `<geometry id="${id}" name="${id}"><mesh>
<source id="${id}-pos"><float_array id="${id}-pos-arr" count="24">${v}</float_array><technique_common><accessor source="#${id}-pos-arr" count="8" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
<vertices id="${id}-vtx"><input semantic="POSITION" source="#${id}-pos"/></vertices>
<triangles count="12"><input semantic="VERTEX" source="#${id}-vtx" offset="0"/><p>${boxTris.join(' ')}</p></triangles></mesh></geometry>`;
  };
  const node = (id) => `<node id="n-${id}" name="${id}"><instance_geometry url="#${id}"/></node>`;
  const dae = `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1"><asset><up_axis>Y_UP</up_axis></asset>
<library_geometries>${geo('BoxA', 0)}${geo('BoxB', 2)}</library_geometries>
<library_visual_scenes><visual_scene id="S">${node('BoxA')}${node('BoxB')}</visual_scene></library_visual_scenes>
<scene><instance_visual_scene url="#S"/></scene></COLLADA>`;
  fs.writeFileSync('tests/fixtures/two-boxes.dae', dae);
}
// 3MF (zip, stored): two objects
{
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const zip = (files) => {
    const parts = []; const central = []; let off = 0;
    for (const [name, text] of files) {
      const data = Buffer.from(text); const nm = Buffer.from(name); const crc = crc32(data);
      const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14);
      lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
      parts.push(lh, nm, data);
      const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(crc, 16);
      ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
      central.push(ch, nm); off += 30 + nm.length + data.length;
    }
    const cd = Buffer.concat(central); const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
    return Buffer.concat([...parts, cd, end]);
  };
  const obj = (id, ox) => {
    const v = boxVerts(ox).map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join('');
    let t = ''; for (let i = 0; i < boxTris.length; i += 3) t += `<triangle v1="${boxTris[i]}" v2="${boxTris[i + 1]}" v3="${boxTris[i + 2]}"/>`;
    return `<object id="${id}" type="model" name="Box${id}"><mesh><vertices>${v}</vertices><triangles>${t}</triangles></mesh></object>`;
  };
  const model = `<?xml version="1.0" encoding="UTF-8"?><model unit="meter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>${obj(1, 0)}${obj(2, 2)}</resources><build><item objectid="1"/><item objectid="2"/></build></model>`;
  const ct = `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;
  fs.writeFileSync('tests/fixtures/two-boxes.3mf', zip([['[Content_Types].xml', ct], ['_rels/.rels', rels], ['3D/3dmodel.model', model]]));
}
console.log('wrote mesh fixtures (obj, stl, dae, 3mf)');

// ---- STEP fixture: a 2 x 1 x 1 m box as a faceted-free analytic B-rep (AP214), own-generated ----
{
  let n = 0;
  const L = [];
  const add = (s) => { n++; L.push(`#${n}=${s};`); return n; };
  const ref = (i) => `#${i}`;
  const pt = (x, y, z) => add(`CARTESIAN_POINT('',(${x}.,${y}.,${z}.))`);
  const dir = (x, y, z) => add(`DIRECTION('',(${x}.,${y}.,${z}.))`);
  const V = [[0,0,0],[2,0,0],[2,1,0],[0,1,0],[0,0,1],[2,0,1],[2,1,1],[0,1,1]];
  const vp = V.map((v) => pt(...v));
  const vv = vp.map((p) => add(`VERTEX_POINT('',${ref(p)})`));
  const edgesDef = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
  const edges = edgesDef.map(([a, b]) => {
    const p0 = V[a]; const p1 = V[b];
    const d = [p1[0]-p0[0], p1[1]-p0[1], p1[2]-p0[2]];
    const len = Math.hypot(...d);
    const line = add(`LINE('',${ref(vp[a])},${ref(add(`VECTOR('',${ref(dir(...d.map((c) => c / len)))},${len}.)`))})`);
    return add(`EDGE_CURVE('',${ref(vv[a])},${ref(vv[b])},${ref(line)},.T.)`);
  });
  // faces as edge loops (edge index, forward?)
  const faces = [
    { o: [0,0,0], nrm: [0,0,-1], loop: [[0,1],[1,1],[2,1],[3,1]], ax: [1,0,0] },
    { o: [0,0,1], nrm: [0,0,1], loop: [[4,1],[5,1],[6,1],[7,1]], ax: [1,0,0] },
    { o: [0,0,0], nrm: [0,-1,0], loop: [[0,1],[9,1],[4,0],[8,0]], ax: [1,0,0] },
    { o: [0,1,0], nrm: [0,1,0], loop: [[2,1],[11,1],[6,0],[10,0]], ax: [1,0,0] },
    { o: [0,0,0], nrm: [-1,0,0], loop: [[3,1],[8,1],[7,0],[11,0]], ax: [0,1,0] },
    { o: [2,0,0], nrm: [1,0,0], loop: [[1,1],[10,1],[5,0],[9,0]], ax: [0,1,0] },
  ];
  const fids = faces.map((f) => {
    const place = add(`AXIS2_PLACEMENT_3D('',${ref(pt(...f.o))},${ref(dir(...f.nrm))},${ref(dir(...f.ax))})`);
    const plane = add(`PLANE('',${ref(place)})`);
    const oes = f.loop.map(([e, fw]) => add(`ORIENTED_EDGE('',*,*,${ref(edges[e])},${fw ? '.T.' : '.F.'})`));
    const loop = add(`EDGE_LOOP('',(${oes.map(ref).join(',')}))`);
    const bound = add(`FACE_OUTER_BOUND('',${ref(loop)},.T.)`);
    return add(`ADVANCED_FACE('',(${ref(bound)}),${ref(plane)},.T.)`);
  });
  const shell = add(`CLOSED_SHELL('',(${fids.map(ref).join(',')}))`);
  const solid = add(`MANIFOLD_SOLID_BREP('Box',${ref(shell)})`);
  const ctx = add(`( GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNIT_ASSIGNED_CONTEXT((${ref(add("( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT($,.METRE.) )"))},${ref(add("( NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.) )"))},${ref(add("( NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT() )"))})) REPRESENTATION_CONTEXT('ctx','3D') )`);
  const rep = add(`ADVANCED_BREP_SHAPE_REPRESENTATION('Box',(${ref(solid)}),${ref(ctx)})`);
  const app = add(`APPLICATION_CONTEXT('automotive design')`);
  add(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${ref(app)})`);
  const pctx = add(`PRODUCT_CONTEXT('',${ref(app)},'mechanical')`);
  const prod = add(`PRODUCT('Box','Box','',(${ref(pctx)}))`);
  const pdf = add(`PRODUCT_DEFINITION_FORMATION('','',${ref(prod)})`);
  const pdc = add(`PRODUCT_DEFINITION_CONTEXT('part definition',${ref(app)},'design')`);
  const pd = add(`PRODUCT_DEFINITION('design','',${ref(pdf)},${ref(pdc)})`);
  const pds = add(`PRODUCT_DEFINITION_SHAPE('','',${ref(pd)})`);
  add(`SHAPE_DEFINITION_REPRESENTATION(${ref(pds)},${ref(rep)})`);
  const out = `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('box'),'2;1');\nFILE_NAME('box.step','2026-01-01',(''),(''),'','','');\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));\nENDSEC;\nDATA;\n${L.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
  fs.writeFileSync('tests/fixtures/box.step', out);
  console.log('wrote tests/fixtures/box.step');
}

// ---- tests/fixtures/plan.pdf: tiny vector PDF with one optional-content layer ("Walls"), a line and text ----
{
  const objs = [];
  const content = '/OC /L1 BDC\n1 0 0 RG 2 w\n50 50 m 250 50 l 250 150 l S\nEMC\n0 0 1 RG 1 w\n50 200 m 250 200 l S\nBT /F1 18 Tf 60 100 Td (ROOM 101) Tj ET\n';
  objs.push('<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [6 0 R] /D << /Order [6 0 R] /ON [6 0 R] >> >> >>');
  objs.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 250] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> /Properties << /L1 6 0 R >> >> >>');
  objs.push(`<< /Length ${content.length} >>\nstream\n${content}endstream`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  objs.push('<< /Type /OCG /Name (Walls) >>');
  let out = '%PDF-1.5\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  fs.writeFileSync('tests/fixtures/plan.pdf', out, 'latin1');
  console.log('wrote tests/fixtures/plan.pdf');
}

// ---- tests/fixtures/spec.pdf: two-page text document (specification style), no drawing ----
{
  const lines = [];
  for (let i = 0; i < 24; i++) lines.push(`Clause ${i + 1}: The sprinkler system shall comply with the specification section ${i + 1}.`);
  const pageContent = (title) => {
    let c = `BT /F1 16 Tf 40 780 Td (${title}) Tj ET\n`;
    lines.forEach((l, i) => { c += `BT /F1 10 Tf 40 ${750 - i * 24} Td (${l}) Tj ET\n`; });
    return c;
  };
  const c1 = pageContent('Technical specification - part one');
  const c2 = pageContent('Technical specification - part two');
  const objs = [];
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push('<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>');
  objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Resources << /Font << /F1 7 0 R >> >> >>');
  objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >>');
  objs.push(`<< /Length ${c1.length} >>\nstream\n${c1}endstream`);
  objs.push(`<< /Length ${c2.length} >>\nstream\n${c2}endstream`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  let out = '%PDF-1.5\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  fs.writeFileSync('tests/fixtures/spec.pdf', out, 'latin1');
  console.log('wrote tests/fixtures/spec.pdf');
}

// tests/fixtures/box.ply / box.wrl / plan.svg: own-generated minimal files (2 x 1 x 1 m box, 2D plan sketch)
{
  const v = [[0,0,0],[2,0,0],[2,1,0],[0,1,0],[0,0,1],[2,0,1],[2,1,1],[0,1,1]];
  const f = [[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]];
  fs.writeFileSync('tests/fixtures/box.ply', `ply\nformat ascii 1.0\nelement vertex 8\nproperty float x\nproperty float y\nproperty float z\nelement face 12\nproperty list uchar int vertex_indices\nend_header\n${v.map((p) => p.join(' ')).join('\n')}\n${f.map((q) => `3 ${q.join(' ')}`).join('\n')}\n`);
  fs.writeFileSync('tests/fixtures/box.wrl', `#VRML V2.0 utf8\nShape {\n  appearance Appearance { material Material { diffuseColor 0.8 0.2 0.2 } }\n  geometry IndexedFaceSet {\n    coord Coordinate { point [ ${v.map((p) => p.join(' ')).join(', ')} ] }\n    coordIndex [ ${f.map((q) => `${q.join(',')},-1`).join(', ')} ]\n  }\n}\n`);
  fs.writeFileSync('tests/fixtures/plan.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="3000" viewBox="0 0 4000 3000"><rect x="200" y="200" width="3000" height="2000" fill="#cbd5e1" stroke="#0f172a" stroke-width="40"/><rect x="800" y="600" width="1200" height="800" fill="#f59e0b"/></svg>\n`);
  console.log('wrote box.ply, box.wrl, plan.svg');
}

// Point clouds (own-generated): a 10 x 10 m floor (class 2) and a 2 x 2 x 2 m box (class 6), as LAS 1.2 (format 3, RGB),
// plus the same points as XYZ (x y z), PTS (count line + intensity + RGB), PLY (points only) and PCD (ascii).
{
  const pts = [];
  for (let i = 0; i < 100; i++) for (let j = 0; j < 100; j++) pts.push([i * 0.1, j * 0.1, 0, 2, [150, 110, 60]]);
  for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) for (const [z, f] of [[0, 0], [2, 0]]) pts.push([4 + i * 0.1, 4 + j * 0.1, 0.1 + z + f, 6, [230, 120, 60]]);
  for (let i = 0; i < 20; i++) for (let k = 0; k < 20; k++) for (const [y] of [[4], [6]]) pts.push([4 + i * 0.1, y, 0.1 + k * 0.1, 6, [230, 120, 60]]);
  for (let j = 0; j < 20; j++) for (let k = 0; k < 20; k++) for (const [x] of [[4], [6]]) pts.push([x, 4 + j * 0.1, 0.1 + k * 0.1, 6, [230, 120, 60]]);
  const n = pts.length;
  const head = Buffer.alloc(227);
  head.write('LASF', 0, 'ascii');
  head.writeUInt8(1, 24); head.writeUInt8(2, 25);
  head.writeUInt16LE(227, 94); head.writeUInt32LE(227, 96); head.writeUInt32LE(0, 100);
  head.writeUInt8(3, 104); head.writeUInt16LE(34, 105); head.writeUInt32LE(n, 107);
  for (let k = 0; k < 3; k++) { head.writeDoubleLE(0.001, 131 + 8 * k); head.writeDoubleLE(k === 0 ? 500000 : k === 1 ? 5000000 : 100, 155 + 8 * k); }
  const body = Buffer.alloc(n * 34);
  pts.forEach(([x, y, z, c, [r, g, b]], i) => {
    const o = i * 34;
    body.writeInt32LE(Math.round(x / 0.001), o); body.writeInt32LE(Math.round(y / 0.001), o + 4); body.writeInt32LE(Math.round(z / 0.001), o + 8);
    body.writeUInt16LE(100 + (i % 50), o + 12); body.writeUInt8(c, o + 15);
    body.writeUInt16LE(r * 257, o + 28); body.writeUInt16LE(g * 257, o + 30); body.writeUInt16LE(b * 257, o + 32);
  });
  fs.writeFileSync('tests/fixtures/room.las', Buffer.concat([head, body]));
  fs.writeFileSync('tests/fixtures/room.xyz', pts.map(([x, y, z]) => `${x.toFixed(3)} ${y.toFixed(3)} ${z.toFixed(3)}`).join('\n') + '\n');
  fs.writeFileSync('tests/fixtures/room.pts', `${n}\n` + pts.map(([x, y, z, , [r, g, b]], i) => `${x.toFixed(3)} ${y.toFixed(3)} ${z.toFixed(3)} ${100 + (i % 50)} ${r} ${g} ${b}`).join('\n') + '\n');
  fs.writeFileSync('tests/fixtures/room.ply', `ply\nformat ascii 1.0\nelement vertex ${n}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n` + pts.map(([x, y, z, , [r, g, b]]) => `${x.toFixed(3)} ${y.toFixed(3)} ${z.toFixed(3)} ${r} ${g} ${b}`).join('\n') + '\n');
  fs.writeFileSync('tests/fixtures/room.pcd', `# .PCD v0.7\nVERSION 0.7\nFIELDS x y z\nSIZE 4 4 4\nTYPE F F F\nCOUNT 1 1 1\nWIDTH ${n}\nHEIGHT 1\nVIEWPOINT 0 0 0 1 0 0 0\nPOINTS ${n}\nDATA ascii\n` + pts.map(([x, y, z]) => `${x.toFixed(3)} ${y.toFixed(3)} ${z.toFixed(3)}`).join('\n') + '\n');
  // the same room as an E57 file: millimetre integers, colour and intensity, in 4 data packets
  fs.writeFileSync('tests/fixtures/room.e57', buildE57([{
    points: pts.map(([x, y, z, , [r, g, b]], i) => ({ x, y, z, r, g, b, intensity: (100 + (i % 50)) / 150 })),
    coords: 'scaled', scale: 0.001, color: true, intensity: true, packets: 4,
  }]));
  console.log('wrote room.las/.xyz/.pts/.ply/.pcd/.e57', n, 'points');
}

// ---- STEP assembly fixture: "Fence" assembly -> "Post" (x2) and "Rail" parts, own-generated (AP214) ----
{
  let n = 0;
  const L = [];
  const add = (s) => { n++; L.push(`#${n}=${s};`); return n; };
  const ref = (i) => `#${i}`;
  const pt = (x, y, z) => add(`CARTESIAN_POINT('',(${x}.,${y}.,${z}.))`);
  const dir = (x, y, z) => add(`DIRECTION('',(${x}.,${y}.,${z}.))`);
  const edgesDef = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
  const app = add(`APPLICATION_CONTEXT('automotive design')`);
  add(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${ref(app)})`);
  const pctx = add(`PRODUCT_CONTEXT('',${ref(app)},'mechanical')`);
  const pdc = add(`PRODUCT_DEFINITION_CONTEXT('part definition',${ref(app)},'design')`);
  const ctx = add(`( GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNIT_ASSIGNED_CONTEXT((${ref(add("( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT($,.METRE.) )"))},${ref(add("( NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.) )"))},${ref(add("( NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT() )"))})) REPRESENTATION_CONTEXT('ctx','3D') )`);
  const product = (name) => {
    const prod = add(`PRODUCT('${name}','${name}','',(${ref(pctx)}))`);
    const pdf = add(`PRODUCT_DEFINITION_FORMATION('','',${ref(prod)})`);
    const pd = add(`PRODUCT_DEFINITION('design','',${ref(pdf)},${ref(pdc)})`);
    const pds = add(`PRODUCT_DEFINITION_SHAPE('','',${ref(pd)})`);
    return { pd, pds };
  };
  const box = (name, o, s) => {
    const V = [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]].map(([x, y, z]) => [o[0] + x * s[0], o[1] + y * s[1], o[2] + z * s[2]]);
    const vp = V.map((v) => pt(...v));
    const vv = vp.map((p) => add(`VERTEX_POINT('',${ref(p)})`));
    const edges = edgesDef.map(([a, b]) => {
      const d = [V[b][0]-V[a][0], V[b][1]-V[a][1], V[b][2]-V[a][2]];
      const len = Math.hypot(...d);
      const line = add(`LINE('',${ref(vp[a])},${ref(add(`VECTOR('',${ref(dir(...d.map((c) => c / len)))},${len}.)`))})`);
      return add(`EDGE_CURVE('',${ref(vv[a])},${ref(vv[b])},${ref(line)},.T.)`);
    });
    const faces = [
      { o: V[0], nrm: [0,0,-1], loop: [[0,1],[1,1],[2,1],[3,1]], ax: [1,0,0] },
      { o: V[4], nrm: [0,0,1], loop: [[4,1],[5,1],[6,1],[7,1]], ax: [1,0,0] },
      { o: V[0], nrm: [0,-1,0], loop: [[0,1],[9,1],[4,0],[8,0]], ax: [1,0,0] },
      { o: V[3], nrm: [0,1,0], loop: [[2,1],[11,1],[6,0],[10,0]], ax: [1,0,0] },
      { o: V[0], nrm: [-1,0,0], loop: [[3,1],[8,1],[7,0],[11,0]], ax: [0,1,0] },
      { o: V[1], nrm: [1,0,0], loop: [[1,1],[10,1],[5,0],[9,0]], ax: [0,1,0] },
    ];
    const fids = faces.map((f) => {
      const place = add(`AXIS2_PLACEMENT_3D('',${ref(pt(...f.o))},${ref(dir(...f.nrm))},${ref(dir(...f.ax))})`);
      const plane = add(`PLANE('',${ref(place)})`);
      const oes = f.loop.map(([e, fw]) => add(`ORIENTED_EDGE('',*,*,${ref(edges[e])},${fw ? '.T.' : '.F.'})`));
      const loop = add(`EDGE_LOOP('',(${oes.map(ref).join(',')}))`);
      const bound = add(`FACE_OUTER_BOUND('',${ref(loop)},.T.)`);
      return add(`ADVANCED_FACE('',(${ref(bound)}),${ref(plane)},.T.)`);
    });
    const shell = add(`CLOSED_SHELL('',(${fids.map(ref).join(',')}))`);
    const solid = add(`MANIFOLD_SOLID_BREP('${name}',${ref(shell)})`);
    const axis = add(`AXIS2_PLACEMENT_3D('',${ref(pt(0, 0, 0))},${ref(dir(0, 0, 1))},${ref(dir(1, 0, 0))})`);
    const rep = add(`ADVANCED_BREP_SHAPE_REPRESENTATION('${name}',(${ref(solid)},${ref(axis)}),${ref(ctx)})`);
    const p = product(name);
    add(`SHAPE_DEFINITION_REPRESENTATION(${ref(p.pds)},${ref(rep)})`);
    return { ...p, rep, axis };
  };
  const fence = product('Fence');
  const post = box('Post', [0, 0, 0], [0.1, 0.1, 1.2]);
  const rail = box('Rail', [0.1, 0.03, 0.9], [1.8, 0.04, 0.05]);
  const post2 = box('Post', [1.9, 0, 0], [0.1, 0.1, 1.2]);
  const fAxis = add(`AXIS2_PLACEMENT_3D('',${ref(pt(0, 0, 0))},${ref(dir(0, 0, 1))},${ref(dir(1, 0, 0))})`);
  const fRep = add(`SHAPE_REPRESENTATION('Fence',(${ref(fAxis)}),${ref(ctx)})`);
  add(`SHAPE_DEFINITION_REPRESENTATION(${ref(fence.pds)},${ref(fRep)})`);
  [post, rail, post2].forEach((c, i) => {
    const nauo = add(`NEXT_ASSEMBLY_USAGE_OCCURRENCE('${i + 1}','${['Post', 'Rail', 'Post'][i]}','',${ref(fence.pd)},${ref(c.pd)},$)`);
    const tr = add(`ITEM_DEFINED_TRANSFORMATION('','',${ref(c.axis)},${ref(fAxis)})`);
    const rel = add(`( REPRESENTATION_RELATIONSHIP('','',${ref(c.rep)},${ref(fRep)}) REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION(${ref(tr)}) SHAPE_REPRESENTATION_RELATIONSHIP() )`);
    const pdsN = add(`PRODUCT_DEFINITION_SHAPE('','',${ref(nauo)})`);
    add(`CONTEXT_DEPENDENT_SHAPE_REPRESENTATION(${ref(rel)},${ref(pdsN)})`);
  });
  const out = `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('assembly'),'2;1');\nFILE_NAME('assembly.step','2026-01-01',(''),(''),'','','');\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));\nENDSEC;\nDATA;\n${L.join('\n')}\nENDSEC;\nEND-ISO-10303-21;\n`;
  fs.writeFileSync('tests/fixtures/assembly.step', out);
  console.log('wrote tests/fixtures/assembly.step');
}

// ---- tests/fixtures/revision-a.dxf, revision-b.dxf: two versions of one small plan (drawing comparison) ----
// B is A drawn 0.6 / -0.4 units off, with one wall removed, two walls added and two texts changed.
{
  const plan = (lines, texts) => {
    const d = [];
    const put = (...pairs) => pairs.forEach(([c, v]) => d.push(`${c}\n${v}\n`));
    put([0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, 'AC1015'], [9, '$INSUNITS'], [70, 6], [0, 'ENDSEC']);
    put([0, 'SECTION'], [2, 'TABLES'], [0, 'TABLE'], [2, 'LAYER'], [70, 1], [0, 'LAYER'], [2, 'WALLS'], [70, 0], [62, 7], [6, 'CONTINUOUS'], [0, 'ENDTAB'], [0, 'ENDSEC']);
    put([0, 'SECTION'], [2, 'ENTITIES']);
    for (const [x0, y0, x1, y1] of lines) put([0, 'LINE'], [8, 'WALLS'], [10, x0], [20, y0], [30, 0], [11, x1], [21, y1], [31, 0]);
    for (const [s, x, y] of texts) put([0, 'TEXT'], [8, 'WALLS'], [10, x], [20, y], [30, 0], [40, 0.4], [1, s]);
    put([0, 'ENDSEC'], [0, 'EOF']);
    return d.join('');
  };
  const base = [[0, 0, 12, 0], [12, 0, 12, 8], [12, 8, 0, 8], [0, 8, 0, 0], [5, 0, 5, 5], [5, 5, 8, 5], [8, 5, 8, 8], [1, 6, 4, 6], [9, 1, 11, 3], [9, 3, 11, 1]];
  const rev = [...base.filter((l) => l.join() !== '1,6,4,6'), [6, 2, 6, 4], [1, 2, 4, 2]];
  const move = (ls, dx, dy) => ls.map(([a, b, c, e]) => [+(a + dx).toFixed(2), +(b + dy).toFixed(2), +(c + dx).toFixed(2), +(e + dy).toFixed(2)]);
  fs.writeFileSync('tests/fixtures/revision-a.dxf', plan(base, [['DN50', 1, 1.5], ['ROOM 101', 2, 4], ['Rev A', 10, 0.5]]));
  fs.writeFileSync('tests/fixtures/revision-b.dxf', plan(move(rev, 0.6, -0.4), [['DN65', 1.6, 1.1], ['ROOM 101', 2.6, 3.6], ['Rev B', 10.6, 0.1]]));
  console.log('wrote tests/fixtures/revision-a.dxf and revision-b.dxf');
}

// ---- tests/fixtures/plan-rev.pdf: a revision of plan.pdf (drawn 6 pt off, one line added, the room renumbered) ----
{
  const objs = [];
  const content = '/OC /L1 BDC\n1 0 0 RG 2 w\n56 46 m 256 46 l 256 146 l S\nEMC\n0 0 1 RG 1 w\n56 196 m 256 196 l S\n0 0.5 0 RG 1 w\n56 120 m 256 120 l S\nBT /F1 18 Tf 66 96 Td (ROOM 102) Tj ET\n';
  objs.push('<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [6 0 R] /D << /Order [6 0 R] /ON [6 0 R] >> >> >>');
  objs.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 250] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> /Properties << /L1 6 0 R >> >> >>');
  objs.push(`<< /Length ${content.length} >>\nstream\n${content}endstream`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  objs.push('<< /Type /OCG /Name (Walls) >>');
  let out = '%PDF-1.5\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  fs.writeFileSync('tests/fixtures/plan-rev.pdf', out, 'latin1');
  console.log('wrote tests/fixtures/plan-rev.pdf');
}

// ---- tests/fixtures/coloured-parts.FCStd: the boxes of two-parts.FCStd with colours, in the layouts FreeCAD writes ----
{
  const src = unzipSync(new Uint8Array(fs.readFileSync('tests/fixtures/two-parts.FCStd')));
  const rgba = (c) => ((c << 8) | 0xff) >>> 0;
  const u32 = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeUInt32LE(x, i * 4)); return b; };
  /** FreeCAD 1.x: count, then ambient, diffuse, specular, emissive, shininess, transparency; three empty texts for each. */
  const materials = (list) => Buffer.concat([u32(list.length), ...list.map(([c, t]) => {
    const f = Buffer.alloc(8); f.writeFloatLE(0.9, 0); f.writeFloatLE(t, 4);
    return Buffer.concat([u32(rgba(0x555555), rgba(c), rgba(0x888888), rgba(0)), f]);
  }), Buffer.alloc(12 * list.length)]);
  const prop = (name, type, value) => `<Property name="${name}" type="App::${type}">${value}</Property>`;
  const objects = [
    // name, label, shape, view properties. "Faces": the two large faces (top and bottom) are green, the narrow ones red.
    ['Faces', 'Green plate', 'Box', prop('ShapeAppearance', 'PropertyMaterialList', '<MaterialList file="ShapeAppearance" version="3"/>')],
    ['Glass', 'Blue glass', 'Box001', prop('ShapeAppearance', 'PropertyMaterialList', '<MaterialList file="ShapeAppearance1" version="3"/>')],
    ['Old', 'Old orange', 'Box002', prop('ShapeColor', 'PropertyColor', `<PropertyColor value="${(0xff8000 << 8) >>> 0}"/>`) + prop('Transparency', 'PropertyPercent', '<Integer value="25"/>')],
    ['OldFaces', 'Old faces', 'Box', prop('DiffuseColor', 'PropertyColorList', '<ColorList file="DiffuseColor"/>') + prop('ShapeColor', 'PropertyColor', '<PropertyColor value="3435973632"/>')],
    ['Plain', 'No colour', 'Box001', ''],
  ];
  const doc = `<?xml version='1.0' encoding='utf-8'?>\n<!-- Synthetic FreeCAD-style test document made for Kubiro's tests -->\n<Document SchemaVersion="4"><Objects Count="${objects.length}">${objects.map(([n], i) => `<Object type="Part::Feature" name="${n}" id="${i + 1}"/>`).join('')}</Objects><ObjectData Count="${objects.length}">${objects.map(([n, l, s]) => `<Object name="${n}"><Properties Count="3">${prop('Label', 'PropertyString', `<String value="${l}"/>`)}${prop('Visibility', 'PropertyBool', '<Bool value="true"/>')}<Property name="Shape" type="Part::PropertyPartShape"><Part file="${s}.Shape.brp"/></Property></Properties></Object>`).join('')}</ObjectData></Document>\n`;
  const gui = `<?xml version='1.0' encoding='utf-8'?>\n<Document SchemaVersion="1"><ViewProviderData Count="${objects.length}">${objects.map(([n, , , p]) => `<ViewProvider name="${n}" expanded="0"><Properties>${p}</Properties></ViewProvider>`).join('')}</ViewProviderData></Document>\n`;
  const red = 0xff0000, green = 0x00aa00;
  const zip = zipSync({
    'Document.xml': Buffer.from(doc), 'GuiDocument.xml': Buffer.from(gui),
    ...Object.fromEntries(['Box', 'Box001', 'Box002'].map((n) => [`${n}.Shape.brp`, src[`${n}.Shape.brp`]])),
    ShapeAppearance: materials([red, red, red, red, green, green].map((c) => [c, 0])),
    ShapeAppearance1: materials([[0x0080ff, 0.6]]),
    DiffuseColor: u32(6, ...[green, green, green, green, 0xffff00, 0xffff00].map((c) => (c << 8) >>> 0)),
  }, { mtime: new Date(2026, 0, 1) });
  fs.writeFileSync('tests/fixtures/coloured-parts.FCStd', zip);
  console.log('wrote tests/fixtures/coloured-parts.FCStd');
}
