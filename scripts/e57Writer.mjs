// A small E57 (ASTM E2807) writer for test files: one or more scans, points as float or scaled integer coordinates or
// spherical coordinates, optional colour, intensity and invalid-state flag, a pose per scan, any number of data packets.
// The byte streams are cut into packets at arbitrary byte positions, so values run from one packet into the next, as
// they do in files from real scanners.

const PAGE = 1024;
const PAYLOAD = PAGE - 4;

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0x82f63b78 : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();
const crc32c = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** logical position (no checksums) -> physical position */
const phys = (l) => Math.floor(l / PAYLOAD) * PAGE + (l % PAYLOAD);

class BitWriter {
  constructor() {
    this.bytes = [];
    this.cur = 0;
    this.n = 0;
  }
  write(value, bits) {
    let v = value;
    let left = bits;
    while (left > 0) {
      const take = Math.min(left, 8 - this.n);
      const part = v % 2 ** take;
      this.cur |= part << this.n;
      this.n += take;
      v = Math.floor(v / 2 ** take);
      left -= take;
      if (this.n === 8) {
        this.bytes.push(this.cur);
        this.cur = 0;
        this.n = 0;
      }
    }
  }
  finish() {
    if (this.n > 0) this.bytes.push(this.cur);
    return Uint8Array.from(this.bytes);
  }
}

const bitsFor = (min, max) => (max > min ? Math.ceil(Math.log2(max - min + 1)) : 0);

/**
 * scans: [{ name, points: [{ x, y, z, r, g, b, intensity, invalid }], coords: 'float64' | 'float32' | 'scaled' | 'spherical',
 *           scale (for 'scaled', default 0.001), color: bool, intensity: bool, invalid: bool, pose: { q: [w,x,y,z], t: [x,y,z] },
 *           packets (default 3), colorMax (default 255) }]
 */
export function buildE57(scans) {
  const logical = [new Uint8Array(48)]; // chunks of the logical stream, the first is the header (written last)
  let len = 48; // header
  const push = (u8) => {
    logical.push(u8);
    len += u8.length;
  };
  const sections = [];
  for (const s of scans) {
    const pts = s.points;
    const coords = s.coords ?? 'float64';
    const scale = s.scale ?? 0.001;
    const fields = []; // { name, xml, write(bw, p) }
    const axes = coords === 'spherical' ? ['sphericalRange', 'sphericalAzimuth', 'sphericalElevation'] : ['cartesianX', 'cartesianY', 'cartesianZ'];
    const val = (p, i) => (coords === 'spherical' ? p.spherical[i] : [p.x, p.y, p.z][i]);
    axes.forEach((name, i) => {
      if (coords === 'float64' || coords === 'spherical') {
        fields.push({ name, xml: `<${name} type="Float" precision="double"/>`, write: (bw, p) => { const b = Buffer.alloc(8); b.writeDoubleLE(val(p, i)); for (const x of b) bw.write(x, 8); } });
      } else if (coords === 'float32') {
        fields.push({ name, xml: `<${name} type="Float" precision="single"/>`, write: (bw, p) => { const b = Buffer.alloc(4); b.writeFloatLE(val(p, i)); for (const x of b) bw.write(x, 8); } });
      } else {
        const vs = pts.map((p) => Math.round(val(p, i) / scale));
        const min = Math.min(...vs);
        const max = Math.max(...vs);
        const bits = bitsFor(min, max);
        fields.push({ name, xml: `<${name} type="ScaledInteger" minimum="${min}" maximum="${max}" scale="${scale}" offset="0"/>`, write: (bw, p) => bw.write(Math.round(val(p, i) / scale) - min, bits) });
      }
    });
    if (s.invalid) fields.push({ name: 'cartesianInvalidState', xml: '<cartesianInvalidState type="Integer" minimum="0" maximum="2"/>', write: (bw, p) => bw.write(p.invalid ? 1 : 0, 2) });
    const cmax = s.colorMax ?? 255;
    if (s.color) {
      for (const [n, k] of [['colorRed', 'r'], ['colorGreen', 'g'], ['colorBlue', 'b']]) {
        const bits = bitsFor(0, cmax);
        fields.push({ name: n, xml: `<${n} type="Integer" minimum="0" maximum="${cmax}"/>`, write: (bw, p) => bw.write(p[k], bits) });
      }
    }
    if (s.intensity) fields.push({ name: 'intensity', xml: '<intensity type="Float" precision="single" minimum="0" maximum="1"/>', write: (bw, p) => { const b = Buffer.alloc(4); b.writeFloatLE(p.intensity); for (const x of b) bw.write(x, 8); } });
    const streams = fields.map((f) => {
      const bw = new BitWriter();
      for (const p of pts) f.write(bw, p);
      return bw.finish();
    });
    const nPackets = Math.max(1, s.packets ?? 3);
    const packets = [];
    for (let j = 0; j < nPackets; j++) {
      const parts = streams.map((st) => st.subarray(Math.floor((j * st.length) / nPackets), Math.floor(((j + 1) * st.length) / nPackets)));
      let size = 6 + 2 * parts.length + parts.reduce((a, b) => a + b.length, 0);
      const padded = Math.ceil(size / 4) * 4;
      const pk = new Uint8Array(padded);
      const dv = new DataView(pk.buffer);
      pk[0] = 1;
      dv.setUint16(2, padded - 1, true);
      dv.setUint16(4, parts.length, true);
      let o = 6;
      parts.forEach((p) => { dv.setUint16(o, p.length, true); o += 2; });
      parts.forEach((p) => { pk.set(p, o); o += p.length; });
      packets.push(pk);
    }
    const body = packets.reduce((a, b) => a + b.length, 0);
    const start = len;
    const header = new Uint8Array(32);
    const hv = new DataView(header.buffer);
    header[0] = 1;
    hv.setBigUint64(8, BigInt(32 + body), true);
    hv.setBigUint64(16, BigInt(phys(start + 32)), true);
    push(header);
    for (const pk of packets) push(pk);
    sections.push({ s, fields, start, count: pts.length });
  }
  const f = (n) => String(n);
  let xml = '<?xml version="1.0" encoding="UTF-8"?><e57Root type="Structure" xmlns="http://www.astm.org/COMMITTEE/E57/2010-e57-v1.0"><formatName type="String"><![CDATA[ASTM E57 3D Imaging Data File]]></formatName><data3D type="Vector" allowHeterogeneousChildren="1">';
  for (const { s, fields, start, count } of sections) {
    xml += `<vectorChild type="Structure"><name type="String"><![CDATA[${s.name ?? 'scan'}]]></name>`;
    if (s.pose) {
      const [w, x, y, z] = s.pose.q;
      const [tx, ty, tz] = s.pose.t;
      xml += `<pose type="Structure"><rotation type="Structure"><w type="Float">${f(w)}</w><x type="Float">${f(x)}</x><y type="Float">${f(y)}</y><z type="Float">${f(z)}</z></rotation><translation type="Structure"><x type="Float">${f(tx)}</x><y type="Float">${f(ty)}</y><z type="Float">${f(tz)}</z></translation></pose>`;
    }
    if (s.color) {
      const m = s.colorMax ?? 255;
      xml += `<colorLimits type="Structure"><colorRedMinimum type="Integer">0</colorRedMinimum><colorRedMaximum type="Integer">${m}</colorRedMaximum><colorGreenMinimum type="Integer">0</colorGreenMinimum><colorGreenMaximum type="Integer">${m}</colorGreenMaximum><colorBlueMinimum type="Integer">0</colorBlueMinimum><colorBlueMaximum type="Integer">${m}</colorBlueMaximum></colorLimits>`;
    }
    if (s.intensity) xml += '<intensityLimits type="Structure"><intensityMinimum type="Float">0</intensityMinimum><intensityMaximum type="Float">1</intensityMaximum></intensityLimits>';
    xml += `<points type="CompressedVector" fileOffset="${phys(start)}" recordCount="${count}"><prototype type="Structure">${fields.map((x) => x.xml).join('')}</prototype><codecs type="Vector" allowHeterogeneousChildren="1"/></points></vectorChild>`;
  }
  xml += '</data3D></e57Root>';
  while (len % 4) push(new Uint8Array(1));
  const xmlBytes = new TextEncoder().encode(xml);
  const xmlLogical = len;
  push(xmlBytes);
  const total = len;
  // the logical stream -> pages of 1020 bytes + 4 byte checksum
  const flat = new Uint8Array(total);
  let o = 0;
  for (const c of logical) { flat.set(c, o); o += c.length; }
  const pages = Math.ceil(total / PAYLOAD);
  const out = new Uint8Array(pages * PAGE);
  for (let p = 0; p < pages; p++) {
    const chunk = flat.subarray(p * PAYLOAD, Math.min(total, (p + 1) * PAYLOAD));
    out.set(chunk, p * PAGE);
    new DataView(out.buffer).setUint32(p * PAGE + PAYLOAD, crc32c(out.subarray(p * PAGE, p * PAGE + PAYLOAD)), false);
  }
  const hd = new DataView(out.buffer);
  out.set(new TextEncoder().encode('ASTM-E57'), 0);
  hd.setUint32(8, 1, true);
  hd.setUint32(12, 0, true);
  hd.setBigUint64(16, BigInt(out.length), true);
  hd.setBigUint64(24, BigInt(phys(xmlLogical)), true); // XML physical offset
  hd.setBigUint64(32, BigInt(xmlBytes.length), true); // XML logical length
  hd.setBigUint64(40, BigInt(PAGE), true);
  return out;
}
