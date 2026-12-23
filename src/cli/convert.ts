// Format conversion for the command line: any format Kubiro opens -> glTF / GLB / OBJ / STL / PLY.
// Built from the shared model (element meshes, drawing lines, points), so it works the same for every input format.
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { PLYExporter } from 'three/addons/exporters/PLYExporter.js';
import type { LoadedIfcModel } from '../types/bim';
import { toBufferGeometry } from '../engine/batchGeometry';

export const CONVERT_TARGETS = ['glb', 'gltf', 'obj', 'stl', 'ply'] as const;
export type ConvertTarget = (typeof CONVERT_TARGETS)[number];

/**
 * One scene with every model: one node per element (named after the element, IFC GlobalId and category in extras),
 * drawing lines and point clouds as they are. Coordinates are the model's own (metres), Y-up as glTF expects.
 */
export function buildExportScene(models: LoadedIfcModel[]): { scene: THREE.Scene; meshes: number; lines: number; points: number } {
  const scene = new THREE.Scene();
  let meshes = 0;
  let lines = 0;
  let points = 0;
  const materials = new Map<number, THREE.MeshStandardMaterial>();
  const materialFor = (hex: number) => {
    let m = materials.get(hex);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.6, metalness: 0, side: THREE.DoubleSide });
      materials.set(hex, m);
    }
    return m;
  };
  for (const model of models) {
    const o = model.originOffset ?? [0, 0, 0];
    const unshift = new THREE.Matrix4().makeTranslation(-o[0], -o[1], -o[2]);
    const root = new THREE.Group();
    root.name = model.fileName;
    model.group.updateMatrixWorld(true);
    for (const el of model.elements.values()) {
      if (el.meshes.length === 0) continue;
      const node = new THREE.Group();
      node.name = el.name || `${el.ifcType} ${el.expressID}`;
      node.userData = { id: el.expressID, category: el.ifcType, ...(el.globalId ? { globalId: el.globalId } : {}), ...(el.storeyName ? { level: el.storeyName } : {}) };
      el.meshes.forEach((src, i) => {
        (src as Partial<THREE.Object3D>).updateWorldMatrix?.(true, false);
        const geom = toBufferGeometry(src.geometry);
        geom.applyMatrix4(new THREE.Matrix4().multiplyMatrices(unshift, src.matrixWorld));
        const hex = el.renderInstances[i]?.baseColorHex ?? el.renderInstances[0]?.baseColorHex ?? 0x9ca3af;
        node.add(new THREE.Mesh(geom, materialFor(hex)));
        meshes++;
      });
      root.add(node);
    }
    // drawing lines (DWG/DXF) and point clouds live directly in the model group
    model.group.traverse((obj) => {
      const isLines = (obj as THREE.LineSegments).isLineSegments;
      const isPoints = (obj as THREE.Points).isPoints;
      if (!isLines && !isPoints) return;
      const src = obj as THREE.LineSegments | THREE.Points;
      const geom = src.geometry.clone();
      geom.applyMatrix4(new THREE.Matrix4().multiplyMatrices(unshift, src.matrixWorld));
      const hasColor = !!geom.getAttribute('color');
      const copy = isLines
        ? new THREE.LineSegments(geom, new THREE.LineBasicMaterial({ vertexColors: hasColor, color: hasColor ? 0xffffff : 0x334155 }))
        : new THREE.Points(geom, new THREE.PointsMaterial({ vertexColors: hasColor, size: 1, sizeAttenuation: false }));
      copy.name = src.name || (isLines ? 'lines' : 'points');
      root.add(copy);
      if (isLines) lines++;
      else points++;
    });
    scene.add(root);
  }
  scene.updateMatrixWorld(true);
  return { scene, meshes, lines, points };
}

/** glTF is Y-up; STL and PLY are read as Z-up by most CAD and print tools. */
function zUp(scene: THREE.Scene): THREE.Scene {
  const wrap = new THREE.Scene();
  const g = new THREE.Group();
  g.rotation.x = Math.PI / 2;
  for (const c of [...scene.children]) g.add(c);
  wrap.add(g);
  wrap.updateMatrixWorld(true);
  return wrap;
}

export async function convertModels(models: LoadedIfcModel[], target: ConvertTarget): Promise<{ data: Uint8Array; meshes: number; lines: number; points: number }> {
  const built = buildExportScene(models);
  const { scene } = built;
  let data: Uint8Array;
  if (target === 'glb' || target === 'gltf') {
    const out = await new GLTFExporter().parseAsync(scene, { binary: target === 'glb', onlyVisible: false });
    data = out instanceof ArrayBuffer ? new Uint8Array(out) : new TextEncoder().encode(JSON.stringify(out));
  } else if (target === 'obj') {
    data = new TextEncoder().encode(new OBJExporter().parse(scene));
  } else if (target === 'stl') {
    const out = new STLExporter().parse(zUp(scene), { binary: true }) as unknown as DataView;
    data = new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  } else {
    const out = await new Promise<ArrayBuffer | string>((resolve) => new PLYExporter().parse(zUp(scene), (r) => resolve(r as ArrayBuffer | string), { binary: true }));
    data = typeof out === 'string' ? new TextEncoder().encode(out) : new Uint8Array(out);
  }
  return { data, meshes: built.meshes, lines: built.lines, points: built.points };
}
