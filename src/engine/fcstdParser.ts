import * as THREE from 'three';
import { strFromU8, unzipSync } from 'fflate';
import { cadSolidsToObject } from './occtConverter';
import { zipDirectory } from '../utils/zipLimit';
import type { IfcPropertySetInfo } from '../types/bim';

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
/** The most triangles that drawing a shape again (linked copies, objects sharing a shape) may add; the rest is named as not shown. */
export const MAX_FCSTD_COPY_TRIANGLES = 10_000_000;
/** A copy further from the origin than this (millimetres), or scaled beyond it, is not drawn: it would spoil the size of the whole model. */
const MAX_COPY_REACH = 1e9;
/** The longest label that is kept. */
const MAX_LABEL = 200;
/** How many copies of copies are followed. */
const MAX_LINK_DEPTH = 16;
/** The deepest nesting of groups that is followed. */
const MAX_GROUP_DEPTH = 32;
/** Kinds of object that only hold or describe others: they have nothing of their own to draw. */
const NO_SHAPE_OF_ITS_OWN = /^(App::(DocumentObjectGroup|Part|LinkElement|Origin|Line|Plane|Point|TextDocument|VarSet|Annotation\w*|MaterialObject\w*|FeaturePython|GeometryPython)|Spreadsheet::|Sketcher::|TechDraw::|Materials?::|Image::)/;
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
  /** Position and turn of the object, as 16 numbers of a matrix in column order (millimetres); absent when not stored. */
  placement?: number[];
  /** A linked copy (App::Link, App::LinkElement): what it copies and how. */
  link?: {
    /** Internal name of the copied object; empty when it is in another file. */
    target: string;
    /** True when the copy also follows the position of the copied object. */
    transform: boolean;
    scale: [number, number, number];
    /** Internal names of the copies of a row (an array that shows its elements). */
    elements: string[];
    /** The number of copies an array has; 0 for a single copy. */
    count: number;
  };
  /** The properties FreeCAD shows for the object, by group. */
  propertySets: IfcPropertySetInfo[];
  /** Internal names of the objects this one is made from (the operands of a cut, the base of a wall). */
  uses: string[];
  /** Label of the material the object is linked to (Arch objects). */
  material?: string;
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

/** The value of an attribute in an opening tag (`tag` ends before its `>`). */
const tagAttr = (tag: string, name: string): string => {
  const at = tag.indexOf(` ${name}="`);
  if (at < 0) return '';
  const from = at + name.length + 3;
  return unescapeXml(tag.slice(from, Math.max(from, tag.indexOf('"', from))));
};

/** As propertiesOf, with the kind, the group and the status each opening tag tells. */
const rawPropertiesOf = (xml: string): Map<string, RawProperty> => {
  const out = new Map<string, RawProperty>();
  for (const piece of xml.split('<Property name="').slice(1)) {
    const quote = piece.indexOf('"');
    const end = piece.indexOf('>', quote);
    if (quote < 0 || end < 0) continue;
    const name = unescapeXml(piece.slice(0, quote));
    if (out.has(name)) continue;
    const tag = piece.slice(quote + 1, end);
    const hidden = (Number(tagAttr(tag, 'status')) & HIDDEN_PROPERTY) !== 0 || tagAttr(tag, 'hide') === '1';
    out.set(name, { name, kind: tagAttr(tag, 'type'), group: tagAttr(tag, 'group'), hidden, value: piece.slice(end + 1).trimStart() });
  }
  return out;
};

/**
 * The properties in a piece of XML: what follows the opening tag of each `<Property name="...">`, by name (the first one
 * of a name counts). The file comes from anywhere, so the text is cut at the tags once and each piece is only looked at
 * from its start: a pattern searched through the whole text can take minutes on a file made for that.
 */
const propertiesOf = (xml: string): Map<string, string> => {
  const out = new Map<string, string>();
  for (const [name, p] of rawPropertiesOf(xml)) out.set(name, p.value);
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

/** A number written in the file; anything that is not a finite number becomes the fallback. */
const numberOf = (text: string | undefined, fallback: number): number => {
  const n = text === undefined || text.length > 40 ? NaN : Number(text);
  return Number.isFinite(n) ? n : fallback;
};

/** The matrix of a `<PropertyPlacement Px Py Pz Q0 Q1 Q2 Q3>` value (the quaternion is x, y, z, w). */
const placementOf = (value: string | undefined): number[] | undefined => {
  if (!value?.startsWith('<PropertyPlacement')) return undefined;
  const n = (name: string, fallback: number) => numberOf(attrOf(value, 'PropertyPlacement', name), fallback);
  const q = new THREE.Quaternion(n('Q0', 0), n('Q1', 0), n('Q2', 0), n('Q3', 1));
  if (q.lengthSq() < 1e-12) q.set(0, 0, 0, 1);
  return new THREE.Matrix4().compose(new THREE.Vector3(n('Px', 0), n('Py', 0), n('Pz', 0)), q.normalize(), new THREE.Vector3(1, 1, 1)).toArray();
};

/** The objects a list of properties points at, except the members of a group and the material. */
const usesOf = (raw: Iterable<RawProperty>): string[] => {
  const out = new Set<string>();
  for (const p of raw) {
    if (p.name === 'Group' || p.name === 'Material' || !/^App::PropertyLink/.test(p.kind)) continue;
    const one = attrOf(p.value, 'Link', 'value') ?? attrOf(p.value, 'LinkSub', 'value');
    if (one) out.add(one);
    for (const name of linkListOf(p.value)) out.add(name);
  }
  return [...out];
};

/** The text of a `<PropertyEnumeration>` value; undefined when the file only has a number whose meaning it does not tell. */
const enumOf = (value: string | undefined): string | undefined => {
  const index = numberOf(attrOf(value, 'Integer', 'value'), -1);
  if (!value || index < 0) return undefined;
  const list = value.indexOf('<CustomEnumList');
  if (list < 0) return undefined;
  let at = list;
  for (let i = 0; i <= index; i++) {
    at = value.indexOf('<Enum value="', at + 1);
    if (at < 0) return undefined;
  }
  const from = at + '<Enum value="'.length;
  const to = value.indexOf('"', from);
  return to < 0 ? undefined : unescapeXml(value.slice(from, to));
};

/** The unit FreeCAD stores a kind of property in. */
const UNIT_OF: Record<string, string> = {
  Length: 'mm', Distance: 'mm', Angle: '°', Area: 'mm²', Volume: 'mm³', Mass: 'kg', Percent: '%', Pressure: 'kPa', Temperature: 'K', Time: 's',
};
/** What says how FreeCAD works with the object, not what the object is. */
const INNER_PROPERTY = /^(Label2?|Visibility|Placement|Shape|Proxy|ExpressionEngine|Attach\w*|Map(Mode|Reversed|PathParameter)|IfcType|IfcData|IfcProperties|Material|Group|Link\w*|Element\w*|Scale\w*|_\w*|MoveBase|MoveWithHost|Refine)$/;
/** The status bit of a property that FreeCAD keeps out of its own property list. */
const HIDDEN_PROPERTY = 8;
const MAX_PROPERTIES = 200;
const MAX_VALUE = 500;

/** One property of an object: its name, the kind and the group from its opening tag, and what follows the tag. */
interface RawProperty {
  name: string;
  kind: string;
  group: string;
  hidden: boolean;
  value: string;
}

/** A property as text, with its unit; undefined for an empty one and for kinds that have no text (links, shapes, lists of numbers). */
const textOfProperty = (p: RawProperty): string | undefined => {
  const kind = /^App::Property(\w+)$/.exec(p.kind)?.[1] ?? '';
  const base = kind.replace(/Constraint$/, '');
  if (base === 'Enumeration') return enumOf(p.value);
  if (base === 'Bool') return attrOf(p.value, 'Bool', 'value');
  if (base === 'String') return attrOf(p.value, 'String', 'value') || undefined;
  if (base === 'StringList') {
    if (!p.value.startsWith('<StringList')) return undefined;
    const end = p.value.indexOf('</StringList>');
    const items: string[] = [];
    let length = 0;
    for (const c of p.value.slice(0, Math.max(0, end)).split('<String value="', 200).slice(1)) {
      const item = unescapeXml(c.slice(0, Math.max(0, c.indexOf('"'))));
      items.push(item);
      if ((length += item.length) > MAX_VALUE) break;
    }
    return items.join('; ') || undefined;
  }
  const raw = attrOf(p.value, 'Float', 'value') ?? attrOf(p.value, 'Integer', 'value');
  const n = numberOf(raw, NaN);
  if (!Number.isFinite(n)) return undefined;
  const unit = UNIT_OF[base];
  // FreeCAD writes sixteen digits: 199999.9999999999417923 is 200000
  return `${Number(n.toPrecision(10))}${unit ? (unit === '°' ? unit : ` ${unit}`) : ''}`;
};

/** The properties FreeCAD shows for an object, by its groups; the IFC properties of Arch objects under their own sets. */
const propertySetsOf = (raw: Iterable<RawProperty>): IfcPropertySetInfo[] => {
  const sets = new Map<string, IfcPropertySetInfo>();
  let left = MAX_PROPERTIES;
  const add = (set: string, name: string, value: string) => {
    if (left-- <= 0) return;
    const title = set.slice(0, MAX_LABEL);
    let into = sets.get(title);
    if (!into) sets.set(title, (into = { name: title, properties: [] }));
    into.properties.push({ name: name.slice(0, MAX_LABEL), value: value.length > MAX_VALUE ? `${value.slice(0, MAX_VALUE)}…` : value });
  };
  for (const p of raw) {
    if (left <= 0) break;
    if (p.name === 'IfcProperties' && p.value.startsWith('<Map')) {
      // `<Item key="FireRating" value="Pset_WallCommon;;IfcLabel;;REI 60"/>`
      const end = p.value.indexOf('</Map>');
      for (const c of p.value.slice(0, Math.max(0, end)).split('<Item key="', MAX_PROPERTIES + 1).slice(1)) {
        const quote = c.indexOf('"');
        const at = c.indexOf(' value="', quote);
        if (quote < 0 || at < 0) continue;
        const from = at + ' value="'.length;
        const parts = unescapeXml(c.slice(from, Math.max(from, c.indexOf('"', from)))).split(';;');
        const value = parts.length > 2 ? parts.slice(2).join(';;') : parts[parts.length - 1];
        if (value) add(parts.length > 2 && parts[0] ? parts[0] : 'IFC', unescapeXml(c.slice(0, quote)), value);
      }
      continue;
    }
    if (p.hidden || INNER_PROPERTY.test(p.name)) continue;
    const value = textOfProperty(p);
    if (value !== undefined) add(p.group ? `FreeCAD – ${p.group}` : 'FreeCAD', p.name, value);
  }
  return [...sets.values()];
};

/** The names in a `<LinkList>` value. */
const linkListOf = (value: string | undefined): string[] => {
  if (!value?.startsWith('<LinkList')) return [];
  const end = value.indexOf('</LinkList>');
  return value
    .slice(0, Math.max(0, end))
    .split('<Link value="')
    .slice(1)
    .map((c) => unescapeXml(c.slice(0, Math.max(0, c.indexOf('"')))));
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
  const materialOf = new Map<string, string>();
  for (const chunk of chunks) {
    const name = unescapeXml(chunk.slice(0, chunk.indexOf('"')));
    const raw = rawPropertiesOf(chunk);
    const props = new Map([...raw].map(([k, p]) => [k, p.value]));
    const label = (attrOf(props.get('Label'), 'String', 'value') ?? name).slice(0, MAX_LABEL);
    const vis = attrOf(props.get('Visibility'), 'Bool', 'value');
    const shapeFile = attrOf(props.get('Shape'), 'Part', 'file') || null;
    const ifc = attrOf(props.get('IfcType'), 'String', 'value') ?? enumOf(props.get('IfcType')) ?? '';
    for (const k of linkListOf(props.get('Group'))) {
      const parents = parentOf.get(k);
      if (parents) parents.push(name);
      else parentOf.set(k, [name]);
    }
    const type = types.get(name) ?? '';
    let link: FcstdObject['link'];
    if (type === 'App::Link' || type === 'App::LinkElement') {
      const to = props.get('LinkedObject');
      // a copy of an object in another file names that file: there is nothing of it in this one
      const outside = (attrOf(to, 'XLink', 'file') ?? '') !== '';
      const scale = props.get('ScaleVector');
      const s = (axis: string) => numberOf(attrOf(scale, 'PropertyVector', axis), 1);
      link = {
        target: outside ? '' : attrOf(to, 'XLink', 'name') ?? attrOf(to, 'Link', 'value') ?? '',
        transform: attrOf(props.get('LinkTransform'), 'Bool', 'value') === 'true',
        scale: [s('valueX'), s('valueY'), s('valueZ')],
        elements: linkListOf(props.get('ElementList')),
        count: Math.max(0, Math.floor(numberOf(attrOf(props.get('ElementCount'), 'Integer', 'value'), 0))),
      };
    }
    const placement = placementOf(props.get('Placement'));
    out.push({
      name,
      label,
      type,
      ifcType: ifc === 'Undefined' || ifc === 'Not Applicable' ? '' : ifc.slice(0, MAX_LABEL),
      visible: vis ? vis === 'true' : guiVisible.get(name) ?? true,
      shapeFile,
      parents: [],
      groupPath: [],
      parentNames: [],
      ...(placement ? { placement } : {}),
      ...(link ? { link } : {}),
      // a copy has the properties of what it copies
      propertySets: link ? [] : propertySetsOf(raw.values()),
      uses: link ? [] : usesOf(raw.values()),
    });
    const material = attrOf(props.get('Material'), 'Link', 'value');
    if (material) materialOf.set(name, material);
  }
  const labelOf = new Map(out.map((o) => [o.name, o.label]));
  for (const o of out) {
    o.parentNames = parentOf.get(o.name) ?? [];
    o.parents = o.parentNames.map((p) => labelOf.get(p) ?? p);
    const material = materialOf.get(o.name);
    if (material) o.material = (labelOf.get(material) ?? material).slice(0, MAX_LABEL);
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

/** One drawing of a shape file: whose shape it is, and where it goes (FreeCAD's millimetres, Z up). */
export interface FcstdCopy {
  file: string;
  /** Internal name of the object the shape file belongs to. */
  owner: string;
  matrix: THREE.Matrix4;
}

/**
 * Works out where the objects of a document are drawn. An object with a shape file is drawn as stored: the file already
 * holds its position. A linked copy (App::Link) draws the shape of what it copies at its own position; unless it is set to
 * follow the copied object (LinkTransform), the position of that object does not count. A row of copies (an array that
 * shows its elements) draws each of its elements. Checked against the shapes FreeCAD itself gives for such objects.
 * `copiesOf` answers null for what cannot be drawn: a copy of something in another file or of a folder, an array that
 * keeps its copies in a list, copies nested too deep or in a circle, or more work than `budget` steps.
 */
export function fcstdPlacer(objects: FcstdObject[], hasShape: (o: FcstdObject) => boolean, budget: number) {
  const byName = new Map(objects.map((o) => [o.name, o]));
  let steps = 0;
  const moved = (copies: FcstdCopy[] | null, by: THREE.Matrix4): FcstdCopy[] | null => {
    if (!copies || (steps += copies.length) > budget) return null;
    return copies.map((c) => ({ ...c, matrix: by.clone().multiply(c.matrix) }));
  };
  const placementOfObject = (o: FcstdObject) => (o.placement ? new THREE.Matrix4().fromArray(o.placement) : new THREE.Matrix4());
  /** The object without its own position. */
  const local = (o: FcstdObject, depth: number): FcstdCopy[] | null => {
    if (++steps > budget) return null;
    if (!o.link) return hasShape(o) ? [{ file: o.shapeFile!, owner: o.name, matrix: placementOfObject(o).invert() }] : null;
    if (depth >= MAX_LINK_DEPTH) return null;
    if (o.link.elements.length > 0) {
      const all: FcstdCopy[] = [];
      for (const name of o.link.elements) {
        const element = byName.get(name);
        const copies = element?.link ? world(element, depth + 1) : null;
        if (!copies) return null;
        all.push(...copies);
      }
      return all;
    }
    if (o.link.count > 0) return null;
    const target = byName.get(o.link.target);
    if (!target) return null;
    const base = o.link.transform ? world(target, depth + 1) : local(target, depth + 1);
    const [x, y, z] = o.link.scale;
    return x === 1 && y === 1 && z === 1 ? base : moved(base, new THREE.Matrix4().makeScale(x, y, z));
  };
  const world = (o: FcstdObject, depth: number): FcstdCopy[] | null => {
    if (!o.link) return hasShape(o) ? [{ file: o.shapeFile!, owner: o.name, matrix: new THREE.Matrix4() }] : null;
    return moved(local(o, depth), placementOfObject(o));
  };
  return { copiesOf: (o: FcstdObject) => world(o, 0) };
}

/** "Part::FeaturePython" -> "Feature", "PartDesign::Pad" -> "Pad": the kind of object, as the layer name. */
const kindOf = (o: FcstdObject): string => {
  if (o.ifcType) return o.ifcType;
  const t = o.type.split('::').pop() || 'Shape';
  return t.replace(/Python$/, '').slice(0, MAX_LABEL) || 'Shape';
};

/**
 * Loads the shapes of an .FCStd file into one three.js group (metres, Y up). Objects FreeCAD hides are marked with
 * `userData.hiddenInFile`; the steps another object is made from (operands, the features of a Body) are left out. If no
 * object is marked as shown, every object with a shape is loaded as shown.
 */
export async function fcstdToObject(buffer: Uint8Array, maxObjects = MAX_FCSTD_OBJECTS, maxCopyTriangles = MAX_FCSTD_COPY_TRIANGLES): Promise<THREE.Group> {
  const directory = zipDirectory(buffer);
  if (directory.bytes > MAX_UNPACKED_BYTES || directory.entries > MAX_ENTRIES) throw new Error('This FreeCAD file is too large to open.');
  const files = unzipSync(buffer);
  const doc = files['Document.xml'];
  if (!doc) throw new Error('This is not a FreeCAD document (Document.xml is missing).');
  const gui = files['GuiDocument.xml'] ? strFromU8(files['GuiDocument.xml']) : '';
  const all = readFcstdObjects(strFromU8(doc), gui);
  const looks = readFcstdLooks(gui, files);
  const hasShape = (o: FcstdObject) => !!o.shapeFile && (files[o.shapeFile]?.byteLength ?? 0) > 0;
  const withShape = all.filter((o) => !o.link && hasShape(o));
  if (withShape.length === 0) throw new Error('No solid geometry found in this file');
  // a PartDesign Body draws its Tip: the Tip is also marked as shown, and drawing both would put two copies in one place
  const bodies = new Set(withShape.filter((o) => o.type === 'PartDesign::Body').map((o) => o.name));
  const shown = withShape.filter((o) => o.visible && !o.parentNames.some((p) => bodies.has(p)));
  // linked copies that are shown; the elements of a row are drawn by their row
  const copies = all.filter((o) => o.type === 'App::Link' && o.visible);
  // Objects FreeCAD hides start hidden here, too, and can be switched on in the tree. Left out are the steps another
  // object is made from (the operands of a cut, the features of a Body): what they became is drawn.
  const steps = new Set(all.flatMap((o) => o.uses));
  const hiddenOnes =
    shown.length > 0 ? all.filter((o) => !o.visible && !steps.has(o.name) && !NO_SHAPE_OF_ITS_OWN.test(o.type) && !o.parentNames.some((p) => bodies.has(p))) : [];
  const hidden = hiddenOnes.filter((o) => o.type === 'App::Link' || hasShape(o));
  const startsHidden = new Set(hidden);
  // the shown ones first, so that the limits are used up by them
  const wanted = [...(shown.length > 0 ? shown : withShape), ...copies, ...hidden];
  const placer = fcstdPlacer(all, hasShape, 4 * maxObjects);

  const group = new THREE.Group();
  // What FreeCAD shows and this reader cannot draw is named, so the caller can tell the user: copies of what is not in
  // the file, other objects whose shape is not stored, and shapes that hold no surface or cannot be read.
  const notShown: string[] = [];
  // the same for the objects FreeCAD hides: they are missing in the tree
  const hiddenLeftOut = hiddenOnes.filter((o) => o.type !== 'App::Link' && o.shapeFile && !files[o.shapeFile]).map((o) => o.label);
  const leftOut = (o: FcstdObject) => (startsHidden.has(o) ? hiddenLeftOut : notShown).push(o.label);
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
  const byName = new Map(all.map((o) => [o.name, o]));
  const parts = new Map<string, THREE.Group | null>();
  const used = new Set<string>();
  let copyTriangles = 0;
  let loaded = 0;
  let drawn = 0;
  let lastBreath = performance.now();
  for (const o of wanted) {
    const places = placer.copiesOf(o);
    // over the limit of drawn objects, the rest is named; so is a copy placed or scaled out of all proportion
    const sound = places?.every((p) => p.matrix.elements.every((v) => Number.isFinite(v) && Math.abs(v) <= MAX_COPY_REACH));
    if (!places || !sound || drawn + places.length > maxObjects) {
      leftOut(o);
      continue;
    }
    const kind = kindOf(o);
    const meshes: THREE.Mesh[] = [];
    let unreadable = false;
    let tooMuch = false;
    let added = 0;
    const here = new Set<string>();
    for (const place of places) {
      // a file with thousands of parts takes seconds: let the page draw and answer in between
      if (performance.now() - lastBreath > 50) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        lastBreath = performance.now();
      }
      // a shape file is read once, however many objects name it: the others get the same triangles with a look of their own
      let part = parts.get(place.file);
      if (part === undefined) {
        try {
          part = await cadSolidsToObject(files[place.file], 'brp');
          part.updateMatrixWorld(true);
        } catch {
          part = null;
        }
        parts.set(place.file, part);
      }
      if (!part) {
        unreadable = true;
        break;
      }
      const solids = part.children.filter((c): c is THREE.Mesh => (c as THREE.Mesh).isMesh);
      // every drawing of a shape after the first costs its triangles again without costing the file anything
      if (used.has(place.file) || here.has(place.file)) {
        added += solids.reduce((n, c) => n + (c.geometry.getIndex()?.count ?? 0) / 3, 0);
        if (copyTriangles + added > maxCopyTriangles) {
          tooMuch = true;
          break;
        }
      }
      here.add(place.file);
      const own = solids.map((c) => new THREE.Mesh(c.geometry, (c.material as THREE.Material).clone()));
      const owner = byName.get(place.owner);
      if (owner) {
        for (const m of own) {
          if (owner.propertySets.length > 0) m.userData.propertySets = owner.propertySets;
          if (owner.material) m.userData.materials = [owner.material];
        }
      }
      const look = looks.get(o.name) ?? looks.get(place.owner);
      if (look) applyLook(own, look);
      // the place is in FreeCAD's axes; the part group carries the Z-up to Y-up rotation of the reader
      const matrix = part.matrixWorld.clone().multiply(place.matrix);
      for (const m of own) m.applyMatrix4(matrix);
      meshes.push(...own);
    }
    if (tooMuch) {
      leftOut(o);
      continue;
    }
    if (unreadable) {
      // an object whose shape cannot be read does not stop the others. Among hidden objects, and when no object is marked
      // as shown and every stored shape is tried, sketches (lines only) are not counted as missing
      if ((shown.length > 0 && !startsHidden.has(o)) || !o.type.startsWith('Sketcher::')) leftOut(o);
      continue;
    }
    loaded++;
    drawn += places.length;
    copyTriangles += added;
    for (const place of places) used.add(place.file);
    meshes.forEach((m, i) => {
      m.name = meshes.length > 1 ? `${o.label} ${i + 1}` : o.label;
      m.userData.assemblyPath = [...o.groupPath, kind];
      m.userData.freecadObject = o.name;
      if (startsHidden.has(o)) m.userData.hiddenInFile = true;
      group.add(m);
    });
  }
  if (loaded === 0) throw new Error('No solid geometry found in this file');
  if (notShown.length > 0) group.userData.notShown = notShown;
  if (hiddenLeftOut.length > 0) group.userData.hiddenLeftOut = hiddenLeftOut;
  group.userData.materialStatus = all.some((o) => o.material) ? 'read' : 'none';
  // FreeCAD works in millimetres
  group.scale.multiplyScalar(0.001);
  group.updateMatrixWorld(true);
  return group;
}
