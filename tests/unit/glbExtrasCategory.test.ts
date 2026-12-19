import { describe, expect, it } from 'vitest';
import { parseMeshFile } from '../../src/engine/meshParser';

// A GLB with two one-triangle nodes; the first carries extras.category, the second none.
function glb(): Uint8Array {
  const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const bin = new Uint8Array(pos.buffer);
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0, 1] }],
    nodes: [
      { name: 'P1 DN65 branch', mesh: 0, extras: { category: 'IfcPipeSegment', id: 'P1' } },
      { name: 'plain', mesh: 0, translation: [3, 0, 0] },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
    bufferViews: [{ buffer: 0, byteLength: bin.length }],
    buffers: [{ byteLength: bin.length }],
  };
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

describe('GLB extras.category', () => {
  it('names the element type; elements without it stay IfcMesh', async () => {
    const { model } = await parseMeshFile(glb(), 'net.glb', 0, null, false, 'en');
    const types = [...model.elements.values()].map((e) => e.ifcType).sort();
    expect(types).toEqual(['IfcMesh', 'IfcPipeSegment']);
  });
});
