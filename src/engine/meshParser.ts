import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js';
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
// the copy of the unpacker the 3MF loader uses: the size check reads the zip exactly as the loader will
import { unzipSync as unzip3mf } from 'three/addons/libs/fflate.module.js';
import {
  ElementMesh,
  IfcElementRecord,
  IfcPropertyItem, IfcPropertySetInfo, LinkedDataStatus,
  LoadedIfcModel,
  ModelBatchEntry,
} from '../types/bim';
import { hasChroma } from '../utils/colorDecision';
import { MODEL_TINT_PALETTE } from '../utils/ifcCategories';
import { Language } from '../i18n/LanguageContext';
import { en } from '../i18n/en';
import { hu } from '../i18n/hu';
import { buildBatchesForPlacements, PendingPlacement } from './ifcParser';
import { selfContainedLoading } from './selfContained';
import { zipUnpacksWithin, type ZipLister } from '../utils/zipLimit';

/** The most a 3MF file (a zip) may unpack to: far above any real model, below what stops the app. */
export const MAX_3MF_UNPACKED_BYTES = 512 * 1024 * 1024;


// Average colour (linear) of a texture, cached per texture. Null if unreadable.
const _texAvgCache = new Map<string, THREE.Color | null>();
function textureAverageColor(tex: THREE.Texture): THREE.Color | null {
  const cached = _texAvgCache.get(tex.uuid);
  if (cached !== undefined) return cached;
  let result: THREE.Color | null = null;
  try {
    const img = tex.image as CanvasImageSource | undefined;
    if (img && typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      // 16×16 sample instead of 1×1: a single downscaled pixel is only accurate for small textures.
      const SIZE = 16;
      c.width = SIZE;
      c.height = SIZE;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, SIZE, SIZE);
        const d = ctx.getImageData(0, 0, SIZE, SIZE).data;
        let r = 0, g = 0, b = 0;
        const n = SIZE * SIZE;
        for (let i = 0; i < d.length; i += 4) {
          r += d[i];
          g += d[i + 1];
          b += d[i + 2];
        }
        // Pixels are sRGB; three colours are stored linear
        result = new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace);
      }
    }
  } catch {
    result = null;
  }
  _texAvgCache.set(tex.uuid, result);
  return result;
}

// Average vertex colour (COLOR_0) of a geometry, or null if absent.
function vertexAverageColor(geom: THREE.BufferGeometry): THREE.Color | null {
  const col = geom.getAttribute('color');
  if (!col || col.count === 0) return null;
  const step = Math.max(1, Math.floor(col.count / 2000));
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < col.count; i += step) {
    r += col.getX(i);
    g += col.getY(i);
    b += col.getZ(i);
    n++;
  }
  return new THREE.Color(r / n, g / n, b / n);
}

// For multi-material meshes pick the material covering the most indices.
function dominantMaterial(m: THREE.Mesh): THREE.Material | undefined {
  if (!Array.isArray(m.material)) return m.material;
  const mats = m.material;
  const groups = m.geometry.groups;
  if (!groups || groups.length === 0) return mats[0];
  const counts = new Map<number, number>();
  for (const gr of groups) {
    counts.set(gr.materialIndex ?? 0, (counts.get(gr.materialIndex ?? 0) ?? 0) + gr.count);
  }
  let best = 0, bestCount = -1;
  for (const [k, v] of counts) {
    if (v > bestCount && mats[k]) { best = k; bestCount = v; }
  }
  return mats[best] ?? mats[0];
}

function sanitizeGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry | null {
  const pos = source.getAttribute('position');
  if (!pos || pos.count === 0) return null;

  const posArray = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    posArray[i * 3] = pos.getX(i);
    posArray[i * 3 + 1] = pos.getY(i);
    posArray[i * 3 + 2] = pos.getZ(i);
  }

  const clean = new THREE.BufferGeometry();
  clean.setAttribute('position', new THREE.BufferAttribute(posArray, 3));

  let norm = source.getAttribute('normal');
  if (norm) {
    const normArray = new Float32Array(norm.count * 3);
    for (let i = 0; i < norm.count; i++) {
      normArray[i * 3] = norm.getX(i);
      normArray[i * 3 + 1] = norm.getY(i);
      normArray[i * 3 + 2] = norm.getZ(i);
    }
    clean.setAttribute('normal', new THREE.BufferAttribute(normArray, 3));
  }

  if (source.index) {
    const idx = source.index;
    const idxArray = idx.count > 65535 ? new Uint32Array(idx.count) : new Uint16Array(idx.count);
    for (let i = 0; i < idx.count; i++) {
      idxArray[i] = idx.getX(i);
    }
    clean.setIndex(new THREE.BufferAttribute(idxArray, 1));
  } else {
    const count = pos.count;
    const idxArray = count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
    for (let i = 0; i < count; i++) {
      idxArray[i] = i;
    }
    clean.setIndex(new THREE.BufferAttribute(idxArray, 1));
  }

  // Meshes without normals (e.g. glTF without NORMAL): compute them once the index exists, otherwise the
  // triangles are read in the wrong order and the surface renders black.
  if (!norm) clean.computeVertexNormals();

  clean.computeBoundingBox();
  clean.computeBoundingSphere();
  return clean;
}

/**
 * Removes the triangles that have a corner with a non-finite coordinate (NaN, infinity) from these meshes and returns
 * how many there were. One such vertex would turn the model's bounds, and so the camera, into NaN. A mesh left with no
 * triangle is removed from its parent.
 */
export function dropInvalidTriangles(meshes: THREE.Mesh[]): number {
  let dropped = 0;
  for (const m of meshes) {
    const g = m.geometry;
    const pos = g.getAttribute('position');
    if (!pos) continue;
    let ok = true;
    for (let i = 0; i < pos.count && ok; i++) ok = Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i));
    if (ok) continue;
    const valid = (i: number) => Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i));
    const index = g.getIndex();
    const triCount = Math.floor((index ? index.count : pos.count) / 3);
    const kept: number[] = [];
    for (let t = 0; t < triCount; t++) {
      const a = index ? index.getX(3 * t) : 3 * t;
      const b = index ? index.getX(3 * t + 1) : 3 * t + 1;
      const c = index ? index.getX(3 * t + 2) : 3 * t + 2;
      if (valid(a) && valid(b) && valid(c)) kept.push(a, b, c);
      else dropped++;
    }
    // the vertices stay (other attributes keep their indices), the index now lists only the whole triangles
    g.setIndex(kept);
    // vertices left unused with NaN would still count in a bounding box: move them onto a vertex the mesh keeps (not to
    // the origin, which would stretch the bounds of a far-away, georeferenced model all the way to 0,0,0)
    const used = new Uint8Array(pos.count);
    for (const i of kept) used[i] = 1;
    const at = kept.length > 0 ? kept[0] : -1;
    const [px, py, pz] = at >= 0 ? [pos.getX(at), pos.getY(at), pos.getZ(at)] : [0, 0, 0];
    for (let i = 0; i < pos.count; i++) if (!used[i] && !valid(i)) pos.setXYZ(i, px, py, pz);
    pos.needsUpdate = true;
    g.computeBoundingBox();
    g.computeBoundingSphere();
    if (kept.length === 0) m.removeFromParent();
  }
  return dropped;
}

export async function parseMeshFile(
  buffer: Uint8Array,
  fileName: string,
  modelIndex: number,
  sharedOffset: THREE.Vector3 | null,
  alignToSharedOrigin: boolean,
  lang: Language = 'en',
  options?: { loaderExt?: string; object?: THREE.Object3D }
): Promise<{ model: LoadedIfcModel; modelOffset: THREE.Vector3; notice?: string }> {
  const t = lang === 'hu' ? hu : en;
  const sourceExt = fileName.split('.').pop()?.toLowerCase() || '';
  // loaderExt lets converted formats (e.g. .skp -> GLB) reuse a loader
  const ext = options?.loaderExt ?? sourceExt;
  const tintColor = MODEL_TINT_PALETTE[modelIndex % MODEL_TINT_PALETTE.length];
  const modelId = `mesh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const group = new THREE.Group();
  group.name = fileName;
  group.userData = { modelId, fileName };

  let loadedObject: THREE.Object3D | null = null;
  const arrayBuffer = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength
  ) as ArrayBuffer;

  // only what is inside the file is loaded: textures or buffers the file names elsewhere are refused and reported
  const { manager, refused } = selfContainedLoading();

  if (options?.object) {
    // already converted (STEP / IGES / BREP)
    loadedObject = options.object;
  } else if (ext === 'gltf' || ext === 'glb') {
    if (ext === 'gltf') {
      try {
        const text = new TextDecoder().decode(buffer);
        const json = JSON.parse(text);
        if (Array.isArray(json.buffers)) {
          for (const b of json.buffers) {
            if (b.uri && typeof b.uri === 'string' && !b.uri.startsWith('data:')) {
              throw new Error(t.error.gltfExternal);
            }
          }
        }
        if (Array.isArray(json.images)) {
          for (const img of json.images) {
            if (img.uri && typeof img.uri === 'string' && !img.uri.startsWith('data:')) {
              throw new Error(t.error.gltfExternal);
            }
          }
        }
      } catch (err) {
        if (err instanceof Error && err.message === t.error.gltfExternal) {
          throw err;
        }
      }
    }

    try {
      const loader = new GLTFLoader(manager);
      const gltf = await loader.parseAsync(arrayBuffer, '');
      loadedObject = gltf.scene;
    } catch (err) {
      if (ext === 'gltf') {
        throw new Error(t.error.gltfExternal);
      }
      // geometry kept in a separate file: the model cannot be shown from this file alone
      if (refused.length > 0) throw new Error(t.error.meshExternalData.replace('{file}', fileName));
      throw err;
    }
  } else if (ext === 'obj') {
    const text = new TextDecoder().decode(buffer);
    const loader = new OBJLoader(manager);
    loadedObject = loader.parse(text);
  } else if (ext === 'stl') {
    const loader = new STLLoader(manager);
    const geom = loader.parse(arrayBuffer);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.45,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geom, mat);
    loadedObject = mesh;
  } else if (ext === 'fbx') {
    const loader = new FBXLoader(manager);
    loadedObject = loader.parse(arrayBuffer, '');
  } else if (ext === '3mf') {
    if (!zipUnpacksWithin(buffer, MAX_3MF_UNPACKED_BYTES, unzip3mf as ZipLister)) {
      throw new Error(t.error.archiveTooLarge.replace('{file}', fileName).replace('{mb}', String(MAX_3MF_UNPACKED_BYTES / (1024 * 1024))));
    }
    const loader = new ThreeMFLoader(manager);
    const threeMime = loader.parse(arrayBuffer);
    loadedObject = threeMime;
  } else if (ext === 'ply') {
    const { PLYLoader } = await import('three/addons/loaders/PLYLoader.js');
    const geom = new PLYLoader(manager).parse(arrayBuffer);
    if (!geom.getAttribute('normal') && geom.index) geom.computeVertexNormals();
    const hasColors = !!geom.getAttribute('color');
    loadedObject = new THREE.Mesh(
      geom,
      new THREE.MeshStandardMaterial({
        color: hasColors ? 0xffffff : 0x94a3b8,
        vertexColors: hasColors,
        roughness: 0.5,
        metalness: 0.1,
        side: THREE.DoubleSide,
      })
    );
  } else if (ext === '3ds') {
    const { TDSLoader } = await import('three/addons/loaders/TDSLoader.js');
    loadedObject = new TDSLoader(manager).parse(arrayBuffer, '');
  } else if (ext === 'wrl' || ext === 'vrml') {
    const { VRMLLoader } = await import('three/addons/loaders/VRMLLoader.js');
    const text = new TextDecoder().decode(buffer);
    loadedObject = new VRMLLoader(manager).parse(text, '');
    // a VRML Background node becomes a huge sky/ground sphere around the scene: not part of the model
    const sky: THREE.Object3D[] = [];
    loadedObject.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
      if ((o as THREE.Mesh).isMesh && mat && !Array.isArray(mat) && mat.side === THREE.BackSide && mat.depthTest === false) sky.push(o);
    });
    for (const o of sky) o.removeFromParent();
  } else if (ext === 'svg') {
    const { SVGLoader } = await import('three/addons/loaders/SVGLoader.js');
    const data = new SVGLoader(manager).parse(new TextDecoder().decode(buffer));
    const group2d = new THREE.Group();
    // paint order: later paths sit a hair above earlier ones, so overlapping shapes don't z-fight
    const painted: THREE.Mesh[] = [];
    // SVG y points down: flip it so the drawing is not mirrored; lay it flat (XZ plane, like a plan)
    for (const path of data.paths) {
      const color = new THREE.Color(path.color);
      const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
      for (const shape of SVGLoader.createShapes(path)) {
        const g = new THREE.ShapeGeometry(shape);
        const mesh = new THREE.Mesh(g, mat);
        mesh.name = (path.userData as { node?: { id?: string } } | undefined)?.node?.id || 'svg-shape';
        group2d.add(mesh);
        painted.push(mesh);
      }
      const style = (path.userData as { style?: Record<string, unknown> } | undefined)?.style;
      const stroke = style?.stroke as string | undefined;
      if (stroke && stroke !== 'none') {
        const smat = new THREE.MeshBasicMaterial({ color: new THREE.Color(stroke), side: THREE.DoubleSide });
        for (const sub of path.subPaths) {
          const g = SVGLoader.pointsToStroke(sub.getPoints(), style as unknown as Parameters<typeof SVGLoader.pointsToStroke>[1], 12, 0.001);
          if (g && g.getAttribute('position')?.count) {
            const sm = new THREE.Mesh(g, smat);
            group2d.add(sm);
            painted.push(sm);
          }
        }
      }
    }
    const box2d = new THREE.Box3().setFromObject(group2d);
    const diag = box2d.isEmpty() ? 1 : box2d.getSize(new THREE.Vector3()).length() || 1;
    const step = (diag * 0.01) / Math.max(1, painted.length);
    painted.forEach((m, i) => (m.position.z = i * step));
    // 1 SVG user unit = 1 mm (the real unit is not known); y flipped so the drawing is not mirrored, laid flat
    group2d.scale.set(0.001, -0.001, 0.001);
    group2d.rotation.x = -Math.PI / 2;
    loadedObject = group2d;
  } else if (ext === 'dae') {
    const text = new TextDecoder().decode(buffer);
    const loader = new ColladaLoader(manager);
    const collada = loader.parse(text, '');
    if (collada && collada.scene) {
      loadedObject = collada.scene;
    }
  }

  if (!loadedObject) {
    throw new Error(`${t.error.openIfcFailed} ${fileName}`);
  }

  const rawMeshes: THREE.Mesh[] = [];
  loadedObject.traverse((node) => {
    if ((node as THREE.Mesh).isMesh) {
      const m = node as THREE.Mesh;
      if (
        m.geometry &&
        m.geometry.getAttribute('position') &&
        m.geometry.getAttribute('position').count > 0
      ) {
        rawMeshes.push(m);
      }
    }
  });

  const invalidTriangles = dropInvalidTriangles(rawMeshes);
  for (let i = rawMeshes.length - 1; i >= 0; i--) {
    const idx = rawMeshes[i].geometry.getIndex();
    if (invalidTriangles > 0 && idx && idx.count === 0) rawMeshes.splice(i, 1);
  }
  if (rawMeshes.length === 0) {
    throw new Error(`${t.error.openIfcFailed} ${fileName}`);
  }

  // 1. Initial bounding box check for unit scaling (mm -> m)
  loadedObject.updateMatrixWorld(true);
  const initialBox = new THREE.Box3();
  for (const m of rawMeshes) {
    m.updateMatrixWorld(true);
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    if (m.geometry.boundingBox) {
      initialBox.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld));
    }
  }

  const initialSize = new THREE.Vector3();
  initialBox.getSize(initialSize);
  const isMillimeters =
    initialSize.x > 2000 || initialSize.y > 2000 || initialSize.z > 2000;

  if (isMillimeters) {
    loadedObject.scale.multiplyScalar(0.001);
    loadedObject.updateMatrixWorld(true);
  }

  // 2. Compute scaled bounding box & world centering offset
  const scaledBox = new THREE.Box3();
  for (const m of rawMeshes) {
    m.updateMatrixWorld(true);
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    if (m.geometry.boundingBox) {
      scaledBox.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld));
    }
  }

  let ownOffset = new THREE.Vector3(0, 0, 0);
  if (!scaledBox.isEmpty()) {
    const center = new THREE.Vector3();
    scaledBox.getCenter(center);
    ownOffset.set(-center.x, -scaledBox.min.y, -center.z);
  }

  let appliedOffset: THREE.Vector3;
  if (alignToSharedOrigin && sharedOffset) {
    const anchorAfterShared = ownOffset.clone().negate().add(sharedOffset);
    if (anchorAfterShared.length() <= 2500) {
      appliedOffset = sharedOffset.clone();
    } else {
      appliedOffset = ownOffset;
    }
  } else {
    appliedOffset = ownOffset;
  }

  // 3. Prepare placements, collision meshes and elements
  const elements = new Map<number, IfcElementRecord>();
  const opaquePlacements: PendingPlacement[] = [];
  const transparentPlacements: PendingPlacement[] = [];
  const modelWorldBox = new THREE.Box3();
  let totalTriangles = 0;
  let expressCounter = 1;

  const fallbackColor = new THREE.Color(0x94a3b8);
  const defaultStoreyName = lang === 'hu' ? '3D Modell' : '3D Model';
  const baseTypeName =
    sourceExt === 'skp'
      ? 'SketchUp'
      : ext.toUpperCase() === 'GLTF' || ext.toUpperCase() === 'GLB'
        ? 'IfcMesh'
        : `Ifc${ext.toUpperCase()}`;
  const typeSet = new Set<string>();
  const storeyCounts = new Map<string, number>();

  // the name the file gives a node (GLTFLoader keeps it in userData and changes the node's own: "Pump 1" -> "Pump_1")
  const nodeName = (o: THREE.Object3D): string => (typeof o.userData?.name === 'string' && o.userData.name ? o.userData.name : o.name);
  // named nodes above a node, outermost first, without the file's root; shared by all children of one node
  const namesAbove = new Map<THREE.Object3D, readonly string[]>();
  const parentsOf = (o: THREE.Object3D): readonly string[] => {
    const p = o.parent;
    if (!p || o === loadedObject || p === loadedObject) return [];
    let names = namesAbove.get(p);
    if (!names) {
      const own = nodeName(p);
      names = own ? [...parentsOf(p), own] : parentsOf(p);
      namesAbove.set(p, names);
    }
    return names;
  };

  // Objects that share one geometry (instances, linked copies) also share its cleaned copy and its place in the batches:
  // a shape drawn a thousand times is in the memory once. Nothing changes it after this point.
  const cleaned = new Map<THREE.BufferGeometry, THREE.BufferGeometry | null>();
  const cleanOf = (source: THREE.BufferGeometry): THREE.BufferGeometry | null => {
    let clean = cleaned.get(source);
    if (clean === undefined) {
      clean = sanitizeGeometry(source);
      cleaned.set(source, clean);
    }
    return clean;
  };

  for (const m of rawMeshes) {
    const cleanGeom = cleanOf(m.geometry);
    if (!cleanGeom) continue;

    const expressID = expressCounter++;
    // product / assembly tree (STEP): direct parent assembly = category, top-level assembly = level
    const asmPath = (m.userData?.assemblyPath as string[] | undefined) ?? [];
    // glTF extras.category (e.g. "IfcPipeSegment" from a module's export) names the element's type
    const extrasCategory = [m.userData?.category, m.parent?.userData?.category].find(
      (c): c is string => typeof c === 'string' && c.trim().length > 0 && c.length <= 80,
    );
    const typeName = asmPath.length ? asmPath[asmPath.length - 1] : (extrasCategory?.trim() ?? baseTypeName);
    const storeyName = asmPath.length > 1 ? asmPath[0] : defaultStoreyName;
    typeSet.add(typeName);
    storeyCounts.set(storeyName, (storeyCounts.get(storeyName) ?? 0) + 1);
    const finalMatrix = m.matrixWorld.clone();
    finalMatrix.elements[12] += appliedOffset.x;
    finalMatrix.elements[13] += appliedOffset.y;
    finalMatrix.elements[14] += appliedOffset.z;

    let r = fallbackColor.r;
    let g = fallbackColor.g;
    let b = fallbackColor.b;
    let a = 1.0;
    let isTransparent = false;
    let hasMatColor = false;

    const mat = dominantMaterial(m);
    if (mat) {
      const matWithColor = mat as unknown as { color?: THREE.Color; opacity?: number; transparent?: boolean };
      if (matWithColor.color && typeof matWithColor.color.r === 'number') {
        r = matWithColor.color.r;
        g = matWithColor.color.g;
        b = matWithColor.color.b;
        // Neutral white/grey material colours count as "uncoloured" (same rule as IFC)
        hasMatColor = hasChroma(r, g, b);
      }
      // Texture-driven colour: use the texture's average, multiplied with the material colour
      const map = (mat as THREE.MeshStandardMaterial).map;
      if (!hasMatColor && map) {
        const avg = textureAverageColor(map);
        if (avg) {
          r *= avg.r;
          g *= avg.g;
          b *= avg.b;
          hasMatColor = hasChroma(r, g, b);
        }
      }
      if (typeof matWithColor.opacity === 'number') {
        a = matWithColor.opacity;
      }
      if (matWithColor.transparent && a < 1.0) {
        isTransparent = true;
      }
    }

    // Vertex colours (COLOR_0) win when the material itself carries no colour
    if (!hasMatColor) {
      const vc = vertexAverageColor(m.geometry);
      if (vc) {
        r = vc.r;
        g = vc.g;
        b = vc.b;
        hasMatColor = hasChroma(r, g, b);
      }
    }

    const idx = cleanGeom.getIndex();
    const tris = idx
      ? Math.floor(idx.count / 3)
      : Math.floor(cleanGeom.getAttribute('position').count / 3);
    totalTriangles += tris;

    const elemBox = cleanGeom.boundingBox!.clone().applyMatrix4(finalMatrix);
    modelWorldBox.union(elemBox);

    const elemName = m.name || `${sourceExt.toUpperCase()} Mesh #${expressID}`;
    // numbered in the order of the file, so the same file gives the same ids every time it is opened (BCF and modules name elements by it)
    const globalId = `mesh_${expressID}`;

    const sourceName = nodeName(m);

    const clashMesh: ElementMesh = { geometry: cleanGeom, matrixWorld: finalMatrix };

    const props: IfcPropertyItem[] = [
      { name: lang === 'hu' ? 'Fájlnév' : 'File Name', value: fileName },
      { name: lang === 'hu' ? 'Formátum' : 'Format', value: sourceExt.toUpperCase() },
      { name: lang === 'hu' ? 'Háromszögek' : 'Triangles', value: String(tris) },
    ];
    if (asmPath.length) {
      props.push({ name: lang === 'hu' ? 'Szerelvény' : 'Assembly', value: asmPath.join(' › ') });
    }
    if (isMillimeters) {
      props.push({
        name: lang === 'hu' ? 'Mértékegység' : 'Unit',
        value: 'mm → m (auto)',
      });
    }

    // a reader that hands over a ready object may give its parts property sets and materials and mark them as hidden; what a mesh file itself
    // writes into userData (glTF extras) is not taken for that
    const own = options?.object ? (m.userData as { propertySets?: IfcPropertySetInfo[]; materials?: string[]; hiddenInFile?: boolean }) : undefined;

    elements.set(expressID, {
      id: `${modelId}:${expressID}`,
      modelId,
      expressID,
      ifcType: typeName,
      name: elemName,
      parents: asmPath.length ? asmPath : parentsOf(m),
      ...(sourceName && sourceName !== elemName ? { sourceName } : {}),
      globalId,
      storeyId: null,
      storeyName,
      meshes: [clashMesh],
      renderInstances: [],
      worldBox: elemBox,
      propertySets: [
        {
          name: lang === 'hu' ? 'Mesh tulajdonságok' : 'Mesh Properties',
          properties: props,
        },
        ...(own?.propertySets ?? []),
      ],
      ...(own?.materials?.length ? { materials: own.materials } : {}),
      ...(own?.hiddenInFile ? { hiddenInFile: true as const } : {}),
    });

    const placement: PendingPlacement = {
      expressID,
      geometry: cleanGeom,
      matrix: finalMatrix,
      r,
      g,
      b,
      a,
      hasColor: hasMatColor,
      isTransparent,
      mesh: clashMesh,
    };

    if (isTransparent) {
      transparentPlacements.push(placement);
    } else {
      opaquePlacements.push(placement);
    }
  }

  // 4. Build BatchedMeshes into group and fill model.batches
  const batches: ModelBatchEntry[] = [];
  if (opaquePlacements.length > 0) {
    await buildBatchesForPlacements(
      opaquePlacements,
      false,
      modelId,
      elements,
      group,
      batches,
      50,
      25,
      undefined,
      lang
    );
  }
  if (transparentPlacements.length > 0) {
    await buildBatchesForPlacements(
      transparentPlacements,
      true,
      modelId,
      elements,
      group,
      batches,
      75,
      25,
      undefined,
      lang
    );
  }

  const model: LoadedIfcModel = {
    id: modelId,
    fileName,
    fileSize: buffer.byteLength,
    schema: sourceExt.toUpperCase(),
    visible: true,
    opacity: 1,
    tintColor,
    useTintColor: false,
    elementCount: elements.size,
    triangleCount: totalTriangles,
    group,
    worldBox: modelWorldBox,
    batches,
    elements,
    types: [...typeSet],
    storeys: [...storeyCounts].map(([name, count]) => ({ name, elevation: 0, count })),
    rawBuffer: buffer.byteLength <= 64 * 1024 * 1024 ? buffer : undefined,
    ...(options?.object?.userData?.materialStatus ? { materialStatus: options.object.userData.materialStatus as LinkedDataStatus } : {}),
    ...(sourceExt === 'glb' || sourceExt === 'gltf' ? { lengthUnit: 1 } : {}), // the glTF specification says metres
  };

  const notices: string[] = [];
  if (invalidTriangles > 0) notices.push(t.error.meshInvalid.replace('{file}', fileName).replace('{n}', invalidTriangles.toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-US')));
  if (refused.length > 0) notices.push(t.error.meshExternalSkipped.replace('{file}', fileName).replace('{n}', String(new Set(refused).size)));
  // a reader that hands over a ready object names the parts of the file it could not draw
  for (const [names, message] of [
    [options?.object?.userData?.notShown, t.error.partsNotShown],
    [options?.object?.userData?.hiddenLeftOut, t.error.hiddenPartsNotLoaded],
  ] as const) {
    if (!Array.isArray(names) || names.length === 0) continue;
    const first = names.slice(0, 5).map((n) => String(n).slice(0, 60)).join(', ') + (names.length > 5 ? ', …' : '');
    notices.push(message.replace('{file}', () => fileName).replace('{n}', String(names.length)).replace('{names}', () => first));
  }
  return { model, modelOffset: appliedOffset, notice: notices.length ? notices.join(' ') : undefined };
}
