import * as THREE from 'three';
import { strFromU8, unzipSync } from 'fflate';
import { cadSolidsToObject } from './occtConverter';

/**
 * FreeCAD documents (.FCStd): a zip with `Document.xml` (the objects and their properties) and one OpenCascade BREP file
 * per object that has a shape. Each shape file already holds the object's final position, so every object becomes one
 * element of the model (named by its Label, grouped by its kind and by the group it sits in), drawn through the same
 * OpenCascade reader as STEP / BREP files. FreeCAD works in millimetres.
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
  const all = readFcstdObjects(strFromU8(doc), files['GuiDocument.xml'] ? strFromU8(files['GuiDocument.xml']) : '');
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
