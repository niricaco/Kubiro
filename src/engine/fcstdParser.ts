import * as THREE from 'three';
import { strFromU8, unzipSync } from 'fflate';
import { cadSolidsToObject } from './occtConverter';

/**
 * FreeCAD documents (.FCStd): a zip with `Document.xml` (the objects and their properties) and one OpenCascade BREP file
 * per object that has a shape. Each shape file already holds the object's final position, so every object becomes one
 * element of the model (named by its Label, grouped by its kind and by the group it sits in), drawn through the same
 * OpenCascade reader as STEP / BREP files. The colours are in `GuiDocument.xml` and the binary lists it names. FreeCAD
 * works in millimetres.
 */

/** The most an FCStd file may unpack to. */
const MAX_UNPACKED_BYTES = 512 * 1024 * 1024;

export interface FcstdObject {
  name: string;
  label: string;
  type: string;
  /** Arch/BIM objects carry an IFC class ("Wall"); empty otherwise. */
  ifcType: string;
  visible: boolean;
  shapeFile: string | null;
  parents: string[];
  /** Internal names of the objects whose Group holds this one. */
  parentNames: string[];
}

/** The look of an object: one entry, or one per face of its shape. Colours are 0xRRGGBB, transparency is 0 ... 1. */
export type FcstdLook = { color: number; transparency: number }[];

const unescapeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()] ?? '';
  });

const attr = (s: string, re: RegExp): string | undefined => {
  const m = re.exec(s);
  return m ? unescapeXml(m[1]) : undefined;
};

/** The objects of a Document.xml (FreeCAD 0.19 ... 1.x). Exported for tests. */
export function readFcstdObjects(documentXml: string, guiXml = ''): FcstdObject[] {
  const types = new Map<string, string>();
  for (const m of documentXml.matchAll(/<Object type="([^"]*)" name="([^"]*)"/g)) types.set(unescapeXml(m[2]), unescapeXml(m[1]));
  const dataStart = documentXml.indexOf('<ObjectData');
  if (dataStart < 0) return [];
  const chunks = documentXml.slice(dataStart).split('<Object name="').slice(1);
  // older files keep Visibility in the view provider list instead
  const guiVisible = new Map<string, boolean>();
  for (const part of guiXml.split('<ViewProvider name="').slice(1)) {
    const name = unescapeXml(part.slice(0, part.indexOf('"')));
    const v = /name="Visibility"[^>]*>\s*<Bool value="(\w+)"/.exec(part);
    if (v) guiVisible.set(name, v[1] === 'true');
  }
  const out: FcstdObject[] = [];
  const parentOf = new Map<string, string[]>();
  for (const chunk of chunks) {
    const name = unescapeXml(chunk.slice(0, chunk.indexOf('"')));
    const label = attr(chunk, /name="Label"[^>]*>\s*<String value="([^"]*)"/) ?? name;
    const vis = /name="Visibility"[^>]*>\s*<Bool value="(\w+)"/.exec(chunk);
    const shapeFile = attr(chunk, /name="Shape"[^>]*>\s*<Part[^>]*\bfile="([^"]+)"/) ?? null;
    const ifc = attr(chunk, /name="IfcType"[^>]*>\s*<String value="([^"]*)"/) ?? '';
    for (const l of chunk.matchAll(/name="Group"[^>]*>\s*<LinkList[^>]*>([\s\S]*?)<\/LinkList>/g)) {
      for (const c of l[1].matchAll(/<Link value="([^"]*)"/g)) {
        const k = unescapeXml(c[1]);
        parentOf.set(k, [...(parentOf.get(k) ?? []), name]);
      }
    }
    out.push({
      name,
      label,
      type: types.get(name) ?? '',
      ifcType: ifc === 'Undefined' || ifc === 'Not Applicable' ? '' : ifc,
      visible: vis ? vis[1] === 'true' : guiVisible.get(name) ?? true,
      shapeFile,
      parents: [],
      parentNames: [],
    });
  }
  const labelOf = new Map(out.map((o) => [o.name, o.label]));
  for (const o of out) {
    o.parentNames = parentOf.get(o.name) ?? [];
    o.parents = o.parentNames.map((p) => labelOf.get(p) ?? p);
  }
  return out;
}

/**
 * The colours of the objects, by internal name. FreeCAD 1.x keeps a list of materials (`ShapeAppearance`); older files
 * have one `ShapeColor` and, when faces were coloured one by one, a list in `DiffuseColor`. Exported for tests.
 */
export function readFcstdLooks(guiXml: string, files: Record<string, Uint8Array>): Map<string, FcstdLook> {
  const looks = new Map<string, FcstdLook>();
  /** The numbers of a binary list: a count, then `size` bytes for each entry. Null when the file is missing or cut short. */
  const list = (file: string | undefined, size: number): { view: DataView; count: number } | null => {
    const bytes = file ? files[file] : undefined;
    if (!bytes || bytes.byteLength < 4) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = view.getUint32(0, true);
    return count > 0 && 4 + count * size <= bytes.byteLength ? { view, count } : null;
  };
  for (const part of guiXml.split('<ViewProvider name="').slice(1)) {
    const name = unescapeXml(part.slice(0, part.indexOf('"')));
    const percent = Number(attr(part, /name="Transparency"[^>]*>\s*<Integer value="(\d+)"/) ?? 0);
    const transparency = Math.min(1, percent / 100);
    // a material: ambient, diffuse, specular and emissive colour, shininess, transparency (texts follow after all of them)
    const materials = list(attr(part, /name="ShapeAppearance"[^>]*>\s*<MaterialList[^>]*\bfile="([^"]+)"/), 24);
    if (materials) {
      looks.set(name, Array.from({ length: materials.count }, (_, i) => {
        const own = materials.view.getFloat32(4 + i * 24 + 20, true);
        return { color: materials.view.getUint32(4 + i * 24 + 4, true) >>> 8, transparency: own >= 0 && own <= 1 ? own : transparency };
      }));
      continue;
    }
    const colors = list(attr(part, /name="DiffuseColor"[^>]*>\s*<ColorList[^>]*\bfile="([^"]+)"/), 4);
    if (colors) {
      looks.set(name, Array.from({ length: colors.count }, (_, i) => ({ color: colors.view.getUint32(4 + i * 4, true) >>> 8, transparency })));
      continue;
    }
    const one = attr(part, /name="ShapeColor"[^>]*>\s*<PropertyColor value="(\d+)"/);
    if (one !== undefined) looks.set(name, [{ color: Number(one) >>> 8, transparency }]);
  }
  return looks;
}

type FaceRange = { first: number; last: number };

/** Colours the meshes of one object. A mesh has one colour here: with coloured faces, the one that covers the most area. */
function applyLook(meshes: THREE.Mesh[], look: FcstdLook): void {
  const facesOf = (m: THREE.Mesh) => (m.geometry.userData.brepFaces ?? []) as FaceRange[];
  // a list that does not fit the shape says nothing about its faces: FreeCAD then uses the first colour, too
  const perFace = look.length > 1 && meshes.reduce((n, m) => n + facesOf(m).length, 0) === look.length;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let next = 0;
  for (const m of meshes) {
    let best = look[0];
    if (perFace) {
      const pos = m.geometry.getAttribute('position');
      const index = m.geometry.getIndex()!;
      const areas = new Map<string, number>();
      let most = -1;
      for (const f of facesOf(m)) {
        const own = look[next++];
        const key = `${own.color}/${own.transparency}`;
        let area = areas.get(key) ?? 0;
        for (let t = f.first; t <= f.last; t++) {
          a.fromBufferAttribute(pos, index.getX(3 * t));
          b.fromBufferAttribute(pos, index.getX(3 * t + 1)).sub(a);
          c.fromBufferAttribute(pos, index.getX(3 * t + 2)).sub(a);
          area += b.cross(c).length() / 2;
        }
        areas.set(key, area);
        if (area > most) {
          most = area;
          best = own;
        }
      }
    }
    const mat = m.material as THREE.MeshStandardMaterial;
    mat.color.setHex(best.color);
    // an object made fully transparent in FreeCAD still shows its edges there: keep a trace of it
    mat.opacity = Math.max(0.1, 1 - best.transparency);
    mat.transparent = mat.opacity < 1;
  }
}

/** "Part::FeaturePython" -> "Feature", "PartDesign::Pad" -> "Pad": the kind of object, as the layer name. */
const kindOf = (o: FcstdObject): string => {
  if (o.ifcType) return o.ifcType;
  const t = o.type.split('::').pop() || 'Shape';
  return t.replace(/Python$/, '') || 'Shape';
};

/**
 * Loads the shapes of an .FCStd file into one three.js group (metres, Y up). Only objects that are shown in FreeCAD
 * are loaded (a Body's own features and sketches are hidden there); if none is marked as shown, every object with a
 * shape is loaded.
 */
export async function fcstdToObject(buffer: Uint8Array): Promise<THREE.Group> {
  let total = 0;
  unzipSync(buffer, { filter: (f) => ((total += f.originalSize), false) });
  if (total > MAX_UNPACKED_BYTES) throw new Error('This FreeCAD file is too large to open.');
  const files = unzipSync(buffer);
  const doc = files['Document.xml'];
  if (!doc) throw new Error('This is not a FreeCAD document (Document.xml is missing).');
  const gui = files['GuiDocument.xml'] ? strFromU8(files['GuiDocument.xml']) : '';
  const all = readFcstdObjects(strFromU8(doc), gui);
  const looks = readFcstdLooks(gui, files);
  const withShape = all.filter((o) => o.shapeFile && (files[o.shapeFile]?.byteLength ?? 0) > 0);
  if (withShape.length === 0) throw new Error('No solid geometry found in this file');
  // a PartDesign Body draws its Tip: the Tip is also marked as shown, and drawing both would put two copies in one place
  const bodies = new Set(withShape.filter((o) => o.type === 'PartDesign::Body').map((o) => o.name));
  const shown = withShape.filter((o) => o.visible && !o.parentNames.some((p) => bodies.has(p)));
  const chosen = shown.length > 0 ? shown : withShape;

  const group = new THREE.Group();
  let loaded = 0;
  for (const o of chosen) {
    let part: THREE.Group;
    try {
      part = await cadSolidsToObject(files[o.shapeFile!], 'brp');
    } catch {
      continue; // an object whose shape cannot be read (a sketch, an empty result) does not stop the others
    }
    loaded++;
    const level = o.parents[0];
    const kind = kindOf(o);
    const meshes = part.children.filter((c): c is THREE.Mesh => (c as THREE.Mesh).isMesh);
    const look = looks.get(o.name);
    if (look) applyLook(meshes, look);
    meshes.forEach((m, i) => {
      m.name = meshes.length > 1 ? `${o.label} ${i + 1}` : o.label;
      m.userData.assemblyPath = level ? [level, kind] : [kind];
      m.userData.freecadObject = o.name;
    });
    // the part group carries the Z-up to Y-up rotation of the reader: keep it on each mesh
    part.updateMatrixWorld(true);
    for (const m of meshes) {
      m.applyMatrix4(part.matrixWorld);
      group.add(m);
    }
  }
  if (loaded === 0) throw new Error('No solid geometry found in this file');
  // FreeCAD works in millimetres
  group.scale.multiplyScalar(0.001);
  group.updateMatrixWorld(true);
  return group;
}
