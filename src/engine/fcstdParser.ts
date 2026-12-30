import * as THREE from 'three';
import { strFromU8, unzipSync } from 'fflate';
import { cadSolidsToObject } from './occtConverter';
import { zipDirectory } from '../utils/zipLimit';

/**
 * FreeCAD documents (.FCStd): a zip with `Document.xml` (the objects and their properties) and one OpenCascade BREP file
 * per object that has a shape. Each shape file already holds the object's final position, so every object becomes one
 * element of the model (named by its Label, grouped by its kind and by the group it sits in), drawn through the same
 * OpenCascade reader as STEP / BREP files. The colours are in `GuiDocument.xml` and the binary lists it names. FreeCAD
 * works in millimetres.
 */

/** The most an FCStd file may unpack to. */
const MAX_UNPACKED_BYTES = 512 * 1024 * 1024;
/** The most entries the zip may have, and the most objects that are drawn; the rest of the objects are named as not shown. */
const MAX_ENTRIES = 100_000;
export const MAX_FCSTD_OBJECTS = 50_000;
/** The deepest nesting of groups that is followed. */
const MAX_GROUP_DEPTH = 32;
/** Kinds of object that only hold or describe others: they have nothing of their own to draw. */
const NO_SHAPE_OF_ITS_OWN = /^(App::(DocumentObjectGroup|Part|Origin|Line|Plane|Point|TextDocument|VarSet|Annotation\w*|MaterialObject\w*|FeaturePython|GeometryPython)|Spreadsheet::|Sketcher::|TechDraw::|Materials?::|Image::)/;
/** The most entries a list of face colours may have; a longer one is not used. */
const MAX_LOOK_ENTRIES = 1_000_000;

export interface FcstdObject {
  name: string;
  label: string;
  type: string;
  /** Arch/BIM objects carry an IFC class ("Wall"); empty otherwise. */
  ifcType: string;
  visible: boolean;
  shapeFile: string | null;
  parents: string[];
  /** Labels of every group above this one, the outermost first (nested groups); empty when it sits in none. */
  groupPath: string[];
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

/**
 * The properties in a piece of XML: what follows the opening tag of each `<Property name="...">`, by name (the first one
 * of a name counts). The file comes from anywhere, so the text is cut at the tags once and each piece is only looked at
 * from its start: a pattern searched through the whole text can take minutes on a file made for that.
 */
const propertiesOf = (xml: string): Map<string, string> => {
  const out = new Map<string, string>();
  for (const piece of xml.split('<Property name="').slice(1)) {
    const quote = piece.indexOf('"');
    const end = piece.indexOf('>', quote);
    if (quote < 0 || end < 0) continue;
    const name = unescapeXml(piece.slice(0, quote));
    if (!out.has(name)) out.set(name, piece.slice(end + 1).trimStart());
  }
  return out;
};

/** The attribute of the element a property value starts with: `attrOf('<String value="x"/>', 'String', 'value')` is "x". */
const attrOf = (value: string | undefined, element: string, name: string): string | undefined => {
  if (!value?.startsWith(`<${element}`)) return undefined;
  const at = value.slice(0, value.indexOf('>') + 1).indexOf(` ${name}="`);
  if (at < 0) return undefined;
  const from = at + name.length + 3;
  const to = value.indexOf('"', from);
  return to < 0 ? undefined : unescapeXml(value.slice(from, to));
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
    const v = attrOf(propertiesOf(part).get('Visibility'), 'Bool', 'value');
    if (v) guiVisible.set(name, v === 'true');
  }
  const out: FcstdObject[] = [];
  const parentOf = new Map<string, string[]>();
  for (const chunk of chunks) {
    const name = unescapeXml(chunk.slice(0, chunk.indexOf('"')));
    const props = propertiesOf(chunk);
    const label = attrOf(props.get('Label'), 'String', 'value') ?? name;
    const vis = attrOf(props.get('Visibility'), 'Bool', 'value');
    const shapeFile = attrOf(props.get('Shape'), 'Part', 'file') || null;
    const ifc = attrOf(props.get('IfcType'), 'String', 'value') ?? '';
    const members = props.get('Group');
    if (members?.startsWith('<LinkList')) {
      const end = members.indexOf('</LinkList>');
      for (const c of members.slice(0, Math.max(0, end)).split('<Link value="').slice(1)) {
        const k = unescapeXml(c.slice(0, Math.max(0, c.indexOf('"'))));
        const parents = parentOf.get(k);
        if (parents) parents.push(name);
        else parentOf.set(k, [name]);
      }
    }
    out.push({
      name,
      label,
      type: types.get(name) ?? '',
      ifcType: ifc === 'Undefined' || ifc === 'Not Applicable' ? '' : ifc,
      visible: vis ? vis === 'true' : guiVisible.get(name) ?? true,
      shapeFile,
      parents: [],
      groupPath: [],
      parentNames: [],
    });
  }
  const labelOf = new Map(out.map((o) => [o.name, o.label]));
  for (const o of out) {
    o.parentNames = parentOf.get(o.name) ?? [];
    o.parents = o.parentNames.map((p) => labelOf.get(p) ?? p);
  }
  // the groups above an object, through its first parent each time; a file may name groups in a circle, so every group
  // is passed once and the walk has an end
  for (const o of out) {
    const seen = new Set<string>([o.name]);
    for (let p: string | undefined = o.parentNames[0]; p !== undefined && !seen.has(p) && seen.size <= MAX_GROUP_DEPTH; p = parentOf.get(p)?.[0]) {
      seen.add(p);
      o.groupPath.unshift(labelOf.get(p) ?? p);
    }
  }
  return out;
}

/**
 * The colours of the objects, by internal name. FreeCAD 1.x keeps a list of materials (`ShapeAppearance`); older files
 * have one `ShapeColor` and, when faces were coloured one by one, a list in `DiffuseColor`. Objects that name the same list
 * share what was read from it. Exported for tests.
 */
export function readFcstdLooks(guiXml: string, files: Record<string, Uint8Array>): Map<string, FcstdLook> {
  const looks = new Map<string, FcstdLook>();
  /** The numbers of a binary list: a count, then `size` bytes for each entry. Null when the file is missing or cut short. */
  const list = (file: string | undefined, size: number): { view: DataView; count: number } | null => {
    const bytes = file ? files[file] : undefined;
    if (!bytes || bytes.byteLength < 4) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = view.getUint32(0, true);
    return count > 0 && count <= MAX_LOOK_ENTRIES && 4 + count * size <= bytes.byteLength ? { view, count } : null;
  };
  const shared = new Map<string, FcstdLook>();
  const once = (key: string, read: () => FcstdLook): FcstdLook => {
    const known = shared.get(key);
    if (known) return known;
    const look = read();
    shared.set(key, look);
    return look;
  };
  for (const part of guiXml.split('<ViewProvider name="').slice(1)) {
    const name = unescapeXml(part.slice(0, part.indexOf('"')));
    const props = propertiesOf(part);
    const percent = Number(attrOf(props.get('Transparency'), 'Integer', 'value') ?? 0);
    const transparency = percent > 0 ? Math.min(1, percent / 100) : 0;
    // a material: ambient, diffuse, specular and emissive colour, shininess, transparency (texts follow after all of them)
    const materialFile = attrOf(props.get('ShapeAppearance'), 'MaterialList', 'file');
    const materials = list(materialFile, 24);
    if (materials) {
      looks.set(name, once(`m ${transparency} ${materialFile}`, () => Array.from({ length: materials.count }, (_, i) => {
        const own = materials.view.getFloat32(4 + i * 24 + 20, true);
        return { color: materials.view.getUint32(4 + i * 24 + 4, true) >>> 8, transparency: own >= 0 && own <= 1 ? own : transparency };
      })));
      continue;
    }
    const colorFile = attrOf(props.get('DiffuseColor'), 'ColorList', 'file');
    const colors = list(colorFile, 4);
    if (colors) {
      looks.set(name, once(`c ${transparency} ${colorFile}`, () => Array.from({ length: colors.count }, (_, i) => ({ color: colors.view.getUint32(4 + i * 4, true) >>> 8, transparency }))));
      continue;
    }
    const one = attrOf(props.get('ShapeColor'), 'PropertyColor', 'value');
    if (one !== undefined && /^\d{1,10}$/.test(one)) looks.set(name, [{ color: Number(one) >>> 8, transparency }]);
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
export async function fcstdToObject(buffer: Uint8Array, maxObjects = MAX_FCSTD_OBJECTS): Promise<THREE.Group> {
  const directory = zipDirectory(buffer);
  if (directory.bytes > MAX_UNPACKED_BYTES || directory.entries > MAX_ENTRIES) throw new Error('This FreeCAD file is too large to open.');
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
  const wanted = shown.length > 0 ? shown : withShape;
  const chosen = wanted.slice(0, maxObjects);

  const group = new THREE.Group();
  // What FreeCAD shows and this reader cannot draw is named, so the caller can tell the user: linked copies (App::Link)
  // and other objects whose shape is not stored in the file, and shapes that hold no surface or cannot be read.
  const notShown: string[] = wanted.slice(maxObjects).map((o) => o.label);
  const within = new Set(wanted.map((o) => o.name));
  if (shown.length > 0) {
    for (const o of all) {
      if (!o.visible || within.has(o.name) || NO_SHAPE_OF_ITS_OWN.test(o.type)) continue;
      if (o.parentNames.some((p) => bodies.has(p))) continue;
      // a shape that is stored and empty has nothing in it to show
      if (o.shapeFile && files[o.shapeFile]) continue;
      notShown.push(o.label);
    }
  }
  const parts = new Map<string, THREE.Group | null>();
  let loaded = 0;
  let lastBreath = performance.now();
  for (const o of chosen) {
    // a file with thousands of parts takes seconds: let the page draw and answer in between
    if (performance.now() - lastBreath > 50) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      lastBreath = performance.now();
    }
    // a shape file is read once, however many objects name it: the others get the same triangles with a look of their own
    let part = parts.get(o.shapeFile!);
    if (part === undefined) {
      try {
        part = await cadSolidsToObject(files[o.shapeFile!], 'brp');
        part.updateMatrixWorld(true);
      } catch {
        part = null;
      }
      parts.set(o.shapeFile!, part);
    }
    if (!part) {
      // an object whose shape cannot be read does not stop the others. When no object is marked as shown, every stored
      // shape is tried, and the sketches among them (lines only) are not counted as missing
      if (shown.length > 0 || !o.type.startsWith('Sketcher::')) notShown.push(o.label);
      continue;
    }
    loaded++;
    const kind = kindOf(o);
    const meshes = part.children
      .filter((c): c is THREE.Mesh => (c as THREE.Mesh).isMesh)
      .map((c) => new THREE.Mesh(c.geometry, (c.material as THREE.Material).clone()));
    const look = looks.get(o.name);
    if (look) applyLook(meshes, look);
    meshes.forEach((m, i) => {
      m.name = meshes.length > 1 ? `${o.label} ${i + 1}` : o.label;
      m.userData.assemblyPath = [...o.groupPath, kind];
      m.userData.freecadObject = o.name;
    });
    // the part group carries the Z-up to Y-up rotation of the reader: keep it on each mesh
    for (const m of meshes) {
      m.applyMatrix4(part.matrixWorld);
      group.add(m);
    }
  }
  if (loaded === 0) throw new Error('No solid geometry found in this file');
  if (notShown.length > 0) group.userData.notShown = notShown;
  // FreeCAD works in millimetres
  group.scale.multiplyScalar(0.001);
  group.updateMatrixWorld(true);
  return group;
}
