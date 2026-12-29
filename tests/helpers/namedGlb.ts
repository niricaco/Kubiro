/** A glTF node of the test model: a box of the given size at the given place, or a group of other nodes. */
export interface TestNode {
  name?: string;
  at?: [number, number, number];
  size?: [number, number, number];
  /** Becomes extras.category: the element's type / layer. */
  category?: string;
  children?: TestNode[];
}

const CORNERS = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
const FACES = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 6, 2, 3, 7, 6, 0, 7, 3, 0, 4, 7, 1, 2, 6, 1, 6, 5];

/** A .glb file with boxes in a tree of named nodes. */
export function namedGlb(roots: TestNode[]): Buffer {
  const bin = Buffer.concat([
    Buffer.from(new Float32Array(CORNERS.flat()).buffer),
    Buffer.from(new Uint16Array(FACES).buffer),
  ]);
  const nodes: Record<string, unknown>[] = [];
  const add = (n: TestNode): number => {
    const i = nodes.push({}) - 1;
    nodes[i] = {
      ...(n.name ? { name: n.name } : {}),
      ...(n.at ? { translation: n.at } : {}),
      ...(n.size ? { mesh: 0, scale: n.size } : {}),
      ...(n.category ? { extras: { category: n.category } } : {}),
      ...(n.children ? { children: n.children.map(add) } : {}),
    };
    return i;
  };
  const scene = { nodes: roots.map(add) };
  const json = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [scene],
    nodes,
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 96 },
      { buffer: 0, byteOffset: 96, byteLength: 72 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 8, type: "VEC3", min: [0, 0, 0], max: [1, 1, 1] },
      { bufferView: 1, componentType: 5123, count: 36, type: "SCALAR" },
    ],
  };
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const chunk = (length: number, type: number) => {
    const b = Buffer.alloc(8);
    b.writeUInt32LE(length, 0);
    b.writeUInt32LE(type, 4);
    return b;
  };
  const head = Buffer.alloc(12);
  head.write("glTF");
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + text.length + bin.length, 8);
  return Buffer.concat([head, chunk(text.length, 0x4e4f534a), text, chunk(bin.length, 0x004e4942), bin]);
}
