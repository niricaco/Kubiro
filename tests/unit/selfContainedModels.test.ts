// A model is opened from its own bytes only: textures or buffers the file names elsewhere are never requested. The
// model still opens (plain surfaces) and the user is told; a file whose geometry is elsewhere is refused with a reason.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DOMParser as LinkeDomParser } from 'linkedom';
import { strToU8, zipSync } from 'fflate';
import { MAX_3MF_UNPACKED_BYTES, parseMeshFile } from '../../src/engine/meshParser';
import { EMPTY_RESOURCE_URL, isEmbeddedUrl, selfContainedLoading } from '../../src/engine/selfContained';
import { zipUnpackedBound, zipUnpacksWithin, type ZipLister } from '../../src/utils/zipLimit';

const ELSEWHERE = 'http://127.0.0.1:9/elsewhere';

function glbWith(json: Record<string, unknown>, bin: Uint8Array): Uint8Array {
  let text = JSON.stringify(json);
  while (text.length % 4) text += ' ';
  const jb = new TextEncoder().encode(text);
  const out = new Uint8Array(12 + 8 + jb.length + 8 + bin.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, out.length, true);
  dv.setUint32(12, jb.length, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.set(jb, 20);
  dv.setUint32(20 + jb.length, bin.length, true);
  dv.setUint32(24 + jb.length, 0x004e4942, true);
  out.set(bin, 28 + jb.length);
  return out;
}

const tri = new Uint8Array(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
const baseGltf = () => ({
  asset: { version: '2.0' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ name: 'n', mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
  bufferViews: [{ buffer: 0, byteLength: tri.length }],
  buffers: [{ byteLength: tri.length }] as Record<string, unknown>[],
});

let fetched: string[];
let imageSrcs: string[];
const g = globalThis as unknown as Record<string, unknown>;
const saved: Record<string, unknown> = {};

beforeEach(() => {
  fetched = [];
  imageSrcs = [];
  for (const k of ['fetch', 'document', 'DOMParser', 'ProgressEvent', 'self']) saved[k] = g[k];
  // Node has no ProgressEvent; three's FileLoader needs it once a download is under way
  g.ProgressEvent = class {
    constructor(public type: string) {}
  };
  g.fetch = vi.fn(async (req: unknown) => {
    const url = typeof req === 'string' ? req : (req as { url: string }).url;
    fetched.push(url);
    // as a browser answers: the empty resource holds nothing, any other address would deliver its bytes
    return new Response((url === EMPTY_RESOURCE_URL ? new Uint8Array(0) : tri) as BodyInit, { status: 200 });
  });
  // what a browser gives three's ImageLoader: an <img> whose src assignment starts the request; the empty resource
  // is not a picture, so it fails at once, any other address would load
  g.document = {
    createElementNS: () => {
      const on: Record<string, (() => void)[]> = {};
      return {
        addEventListener(type: string, fn: () => void) {
          (on[type] ??= []).push(fn);
        },
        removeEventListener() {},
        set src(v: string) {
          imageSrcs.push(v);
          queueMicrotask(() => (on[v === EMPTY_RESOURCE_URL ? 'error' : 'load'] ?? []).forEach((fn) => fn()));
        },
      };
    },
  };
  g.DOMParser = LinkeDomParser;
  g.self = globalThis; // as in a browser (GLTFLoader reads self.URL before it loads an image)
});
afterEach(() => {
  for (const k of Object.keys(saved)) g[k] = saved[k];
});

const settle = () => new Promise((r) => setTimeout(r, 50));
type Opened = { notice?: string; elements: number; error?: string };
const open = async (bytes: Uint8Array, name: string): Promise<Opened> => {
  const res = await Promise.race([
    parseMeshFile(bytes, name, 0, null, false, 'en').then(
      (r): Opened => ({ notice: r.notice, elements: r.model.elementCount }),
      (e): Opened => ({ elements: 0, error: String((e as Error).message) }),
    ),
    new Promise<Opened>((r) => setTimeout(() => r({ elements: 0, error: 'timeout' }), 1500)),
  ]);
  await settle();
  return res;
};
/** Requests that would have left the file: anything that is not the file's own embedded data. */
const outside = () => [...fetched, ...imageSrcs].filter((u) => !isEmbeddedUrl(u));
const allEmpty = () => [...fetched, ...imageSrcs].every((u) => u === EMPTY_RESOURCE_URL || u.startsWith('blob:'));

describe('the loading manager used for model files', () => {
  it('lets embedded data through and replaces every other address with an empty resource', () => {
    const { manager, refused } = selfContainedLoading();
    expect(manager.resolveURL('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(manager.resolveURL('blob:null/1234')).toBe('blob:null/1234');
    for (const url of ['http://example.com/a.png', 'https://example.com/a.png', '//example.com/a.png', '\\\\server\\share\\a.png', 'file:///c:/a.png', 'file://server/share/a.png', 'textures/a.png', '../a.png', 'ftp://example.com/a', ' data:x']) {
      expect(manager.resolveURL(url), url).toBe(EMPTY_RESOURCE_URL);
    }
    expect(refused).toHaveLength(10);
  });
});

describe('a model file is opened from its own bytes only', () => {
  it('GLB whose geometry is in a separate file is refused with a reason, without asking for that file', async () => {
    const j = baseGltf();
    j.buffers.push({ byteLength: 36, uri: `${ELSEWHERE}/buffer.bin` });
    j.bufferViews[0].buffer = 1;
    const r = await open(glbWith(j, tri), 'model.glb');
    expect(outside()).toEqual([]);
    expect(allEmpty()).toBe(true);
    expect(r.error).toMatch(/separate file/);
  });

  it('GLB with a texture outside the file opens without it and says so', async () => {
    const j = baseGltf() as Record<string, unknown>;
    j.images = [{ uri: `${ELSEWHERE}/pixel.png` }];
    j.textures = [{ source: 0 }];
    j.materials = [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }];
    (j.meshes as { primitives: Record<string, unknown>[] }[])[0].primitives[0].material = 0;
    const r = await open(glbWith(j, tri), 'model.glb');
    expect(outside()).toEqual([]);
    expect(r.error).toBeUndefined();
    expect(r.elements).toBe(1);
    expect(r.notice).toMatch(/"model\.glb": 1 texture\(s\) or other resource\(s\) stored outside the file were not loaded/);
  });

  it('a self-contained GLB opens without any notice', async () => {
    const r = await open(glbWith(baseGltf(), tri), 'model.glb');
    expect(r.error).toBeUndefined();
    expect(r.elements).toBe(1);
    expect(r.notice).toBeUndefined();
    expect(outside()).toEqual([]);
  });

  it('binary glTF named .gltf with geometry in a separate file is refused the same way', async () => {
    const j = baseGltf();
    j.buffers.push({ byteLength: 36, uri: `${ELSEWHERE}/buffer.bin` });
    j.bufferViews[0].buffer = 1;
    const r = await open(glbWith(j, tri), 'model.gltf');
    expect(outside()).toEqual([]);
    expect(r.error).toMatch(/external files/);
  });

  it('COLLADA with a texture outside the file opens without it and says so', async () => {
    const dae = `<?xml version="1.0"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
 <asset><up_axis>Y_UP</up_axis></asset>
 <library_images><image id="img"><init_from>${ELSEWHERE}/dae.png</init_from></image></library_images>
 <library_effects><effect id="fx"><profile_COMMON>
  <newparam sid="surf"><surface type="2D"><init_from>img</init_from></surface></newparam>
  <newparam sid="samp"><sampler2D><source>surf</source></sampler2D></newparam>
  <technique sid="common"><phong><diffuse><texture texture="samp" texcoord="UV"/></diffuse></phong></technique>
 </profile_COMMON></effect></library_effects>
 <library_materials><material id="mat"><instance_effect url="#fx"/></material></library_materials>
 <library_geometries><geometry id="geo"><mesh>
  <source id="pos"><float_array id="pa" count="9">0 0 0 1 0 0 0 1 0</float_array>
   <technique_common><accessor source="#pa" count="3" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>
  <vertices id="v"><input semantic="POSITION" source="#pos"/></vertices>
  <triangles count="1" material="m"><input semantic="VERTEX" source="#v" offset="0"/><p>0 1 2</p></triangles>
 </mesh></geometry></library_geometries>
 <library_visual_scenes><visual_scene id="vs"><node id="n"><instance_geometry url="#geo">
  <bind_material><technique_common><instance_material symbol="m" target="#mat"/></technique_common></bind_material>
 </instance_geometry></node></visual_scene></library_visual_scenes>
 <scene><instance_visual_scene url="#vs"/></scene>
</COLLADA>`;
    const r = await open(new TextEncoder().encode(dae), 'model.dae');
    expect(outside()).toEqual([]);
    expect(r.error).toBeUndefined();
    expect(r.elements).toBeGreaterThan(0);
    expect(r.notice).toMatch(/stored outside the file were not loaded/);
  });

  it('VRML with a texture outside the file opens without it and says so', async () => {
    const wrl = `#VRML V2.0 utf8
Shape { appearance Appearance { texture ImageTexture { url "${ELSEWHERE}/vrml.png" } } geometry Box { size 1 1 1 } }
`;
    const r = await open(new TextEncoder().encode(wrl), 'model.wrl');
    expect(outside()).toEqual([]);
    expect(r.error).toBeUndefined();
    expect(r.elements).toBeGreaterThan(0);
    expect(r.notice).toMatch(/stored outside the file were not loaded/);
  });

  it('the notice is in Hungarian when the app is', async () => {
    const wrl = `#VRML V2.0 utf8
Shape { appearance Appearance { texture ImageTexture { url "${ELSEWHERE}/vrml.png" } } geometry Box { size 1 1 1 } }
`;
    const r = await parseMeshFile(new TextEncoder().encode(wrl), 'model.wrl', 0, null, false, 'hu');
    expect(r.notice).toMatch(/a fájlon kívül van/);
  });
});

describe('a 3MF file that would unpack to more than the limit', () => {
  // a zip whose directory records `declared` bytes for its one entry
  const zipDeclaring = (declared: number, real = new Uint8Array(1024)) => {
    const zip = zipSync({ '3D/3dmodel.model': real }, { level: 9 });
    const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    for (let i = 0; i + 4 <= zip.length; i++) {
      const sig = dv.getUint32(i, true);
      if (sig === 0x04034b50) dv.setUint32(i + 22, declared, true);
      if (sig === 0x02014b50) dv.setUint32(i + 24, declared, true);
    }
    return zip;
  };

  it('is refused before unpacking, with the file name and the limit in the message', async () => {
    const r = await open(zipDeclaring(MAX_3MF_UNPACKED_BYTES + 1), 'big.3mf');
    expect(r.error).toBe('"big.3mf" would unpack to more than 512 MB, so Kubiro did not open it.');
  });

  it('an entry that holds more than it records is cut at the recorded size, so the recorded sizes bound the memory', async () => {
    const { unzipSync } = await import('fflate');
    const zip = zipDeclaring(10, new Uint8Array(4 * 1024 * 1024));
    expect(zipUnpackedBound(zip)).toBe(10);
    expect(unzipSync(zip)['3D/3dmodel.model'].length).toBeLessThanOrEqual(10);
    // the copy of the unpacker that the 3MF loader itself uses behaves the same
    const bundled = (await import('three/addons/libs/fflate.module.js')) as unknown as { unzipSync: typeof unzipSync };
    expect(zipUnpackedBound(zip, bundled.unzipSync as ZipLister)).toBe(10);
    expect(bundled.unzipSync(zip)['3D/3dmodel.model'].length).toBeLessThanOrEqual(10);
  });

  it('a normal 3MF is within the limit and bytes that are not a zip are left to the loader', () => {
    expect(zipUnpacksWithin(zipSync({ '3D/3dmodel.model': strToU8('<model/>') }), MAX_3MF_UNPACKED_BYTES)).toBe(true);
    expect(zipUnpacksWithin(strToU8('not a zip'), 1)).toBe(true);
  });
});
