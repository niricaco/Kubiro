import * as THREE from 'three';
import { IfcElementRecord, IfcPropertyItem, LoadedIfcModel, StrayGroup } from '../types/bim';
import { MODEL_TINT_PALETTE } from '../utils/ifcCategories';
import { Language } from '../i18n/LanguageContext';
import { en } from '../i18n/en';
import { hu } from '../i18n/hu';
import { buildTextMesh } from './cadText';
import { analyseBody, inlierBox } from './robustBounds';
import { buildCadDiagnostics } from './cadDiagnostics';
import { createCadEntityPicker } from './cadEntities';
import { buildLabel } from '../buildInfo';
import type { CadWorkerRequest, CadWorkerResponse } from './cadWorker';

// Drawing units ($INSUNITS) -> metres
const UNIT_TO_METRES: Record<number, number> = {
  1: 0.0254,
  2: 0.3048,
  3: 1609.344,
  4: 0.001,
  5: 0.01,
  6: 1,
  7: 1000,
  8: 2.54e-8,
  9: 2.54e-5,
  10: 0.9144,
  14: 0.1,
  15: 10,
  16: 100,
  99: 0.0254 / 72, // PDF point (paper size)
};

/** Extra input for drawings that do not come from the DWG worker (PDF pages). */
export interface CadBuildOptions {
  /** Geometry already extracted (skips the DWG worker). */
  prebuilt?: Extract<CadWorkerResponse, { type: 'done' }>;
  /** Real-world scale denominator (1:N) multiplied onto the drawing unit, e.g. 50 for 1:50. */
  scaleRatio?: number;
  /** Keep this model id (re-scaling a model replaces it in place). */
  modelId?: string;
  /** Raster page (scanned PDF) drawn under the lines of the named layer; size in drawing units. */
  image?: { canvas: HTMLCanvasElement; layer: string; width: number; height: number };
  /** Rendered picture of a vector PDF page (tiles with their corners in drawing units) under the lines of the named layer. */
  picture?: { layer: string; tiles: { canvas: HTMLCanvasElement | null; quad: [number, number][] }[] };
  /** Vector PDF page: line and text colours follow the viewport background (see linkPdfContrast). */
  autoContrast?: boolean;
  /** Called on the finished model so the caller can offer re-scaling. */
  rescale?: (ratio: number, remember?: boolean) => Promise<{ model: LoadedIfcModel; modelOffset: THREE.Vector3; notice?: string }>;
}

export interface CadProgress {
  percent: number;
  stage: string;
}

/**
 * Opens a .dwg / .dxf drawing in a Web Worker (LibreDWG WASM) and builds one line object per CAD layer.
 * Each layer becomes an "element" so that the Layers panel, visibility, zoom extents and section planes work.
 */
export async function parseCadFile(
  buffer: Uint8Array,
  fileName: string,
  modelIndex: number,
  sharedOffset: THREE.Vector3 | null,
  alignToSharedOrigin: boolean,
  lang: Language = 'en',
  onProgress?: (p: CadProgress) => void,
  options?: CadBuildOptions
): Promise<{ model: LoadedIfcModel; modelOffset: THREE.Vector3; notice?: string }> {
  const t = lang === 'hu' ? hu : en;
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  const copy = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;

  const result = options?.prebuilt ?? await new Promise<Extract<CadWorkerResponse, { type: 'done' }>>((resolve, reject) => {
    const worker = new Worker(new URL('./cadWorker.ts', import.meta.url), { type: 'module' });
    // A malformed drawing must never keep the loading screen up forever.
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error(t.error.cadTimeout));
    }, 120_000);
    const settle = () => clearTimeout(timer);
    worker.onmessageerror = () => {
      settle();
      worker.terminate();
      reject(new Error(t.error.cadFailed));
    };
    worker.onmessage = (ev: MessageEvent<CadWorkerResponse>) => {
      const msg = ev.data;
      if (msg.type === 'progress') {
        onProgress?.({ percent: msg.percent, stage: msg.stage });
      } else if (msg.type === 'done') {
        settle();
        worker.terminate();
        resolve(msg);
      } else {
        settle();
        worker.terminate();
        reject(new Error(msg.message));
      }
    };
    worker.onerror = (e) => {
      settle();
      worker.terminate();
      reject(new Error(e.message || 'CAD worker failed'));
    };
    const req: CadWorkerRequest = { buffer: copy, isDxf: ext === 'dxf' };
    worker.postMessage(req, [copy]);
  });

  if (result.layers.length === 0) {
    throw new Error(lang === 'hu' ? 'A rajz nem tartalmaz megjeleníthető vonalakat.' : 'The drawing contains no displayable lines.');
  }

  // Unit scale: $INSUNITS, or a size heuristic when the drawing is unitless
  // Framing is based on the main body of the drawing: a few stray far-away objects must not shrink it to a speck
  const textPoints = (l: (typeof result.layers)[number]) => l.texts.flatMap((t) => t.o as number[]);
  const body = analyseBody(result.layers.map((l) => ({ positions: l.positions, extra: textPoints(l) })));
  const limits = body?.limits ?? null;
  const raw = new THREE.Box3();
  if (limits) {
    for (const l of result.layers) {
      const b = inlierBox(l.positions, textPoints(l), limits);
      if (b) raw.union(new THREE.Box3(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max)));
    }
  }
  const outlierShare = limits && limits.total > 0 ? limits.outliers / limits.total : 0;
  if (raw.isEmpty()) throw new Error(lang === 'hu' ? 'A rajz nem tartalmaz megjeleníthető elemeket.' : 'The drawing contains no displayable objects.');
  const rawSize = raw.getSize(new THREE.Vector3());
  let unit = UNIT_TO_METRES[result.insUnits];
  if (!unit) unit = Math.max(rawSize.x, rawSize.y, rawSize.z) > 2000 ? 0.001 : 1;

  if (options?.scaleRatio && options.scaleRatio > 0) unit *= options.scaleRatio;

  const scaledMin = raw.min.clone().multiplyScalar(unit);
  const scaledMax = raw.max.clone().multiplyScalar(unit);
  const center = scaledMin.clone().add(scaledMax).multiplyScalar(0.5);
  const ownOffset = new THREE.Vector3(-center.x, -scaledMin.y, -center.z);
  let appliedOffset = ownOffset;
  if (alignToSharedOrigin && sharedOffset) {
    const anchorAfterShared = ownOffset.clone().negate().add(sharedOffset);
    if (anchorAfterShared.length() <= 2500) appliedOffset = sharedOffset.clone();
  }

  const modelId = options?.modelId ?? `cad_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const group = new THREE.Group();
  group.name = fileName;
  group.userData = { modelId, fileName };

  const storeyName = lang === 'hu' ? '2D rajz' : '2D Drawing';
  const elements = new Map<number, IfcElementRecord>();
  const modelBox = new THREE.Box3();
  let expressID = 1;
  let totalSegments = 0;
  const types: string[] = [];

  for (const l of result.layers) {
    // Internal layer key is prefixed with the file name so equal layer names in two drawings stay independent
    const layerKey = `cad:${fileName}|${l.name}`;
    let box = new THREE.Box3();
    if (l.positions.length > 0) {
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(l.positions, 3));
      geom.setAttribute('color', l.colors instanceof Uint8Array ? new THREE.BufferAttribute(l.colors, 3, true) : new THREE.BufferAttribute(l.colors, 3));
      geom.computeBoundingBox();
      geom.computeBoundingSphere();
      const mat = new THREE.LineBasicMaterial({ vertexColors: true });
      const lines = new THREE.LineSegments(geom, mat);
      lines.scale.setScalar(unit);
      lines.position.copy(appliedOffset);
      lines.userData = { cadLayer: layerKey, segEnt: l.ent };
      lines.raycast = () => {};
      group.add(lines);
      box.copy(geom.boundingBox!);
      if (options?.picture && options.picture.layer === l.name) {
        // vector PDF page: the page as a PDF viewer draws it (fills, text, images, clips), in texture-sized tiles
        let span = 1;
        for (const t of options.picture.tiles) for (const [qx] of t.quad) span = Math.max(span, Math.abs(qx));
        for (const t of options.picture.tiles) {
          const q = t.quad;
          const g = new THREE.BufferGeometry();
          const lift = -0.0005 * span;
          g.setAttribute('position', new THREE.Float32BufferAttribute([q[0][0], lift, q[0][1], q[1][0], lift, q[1][1], q[2][0], lift, q[2][1], q[3][0], lift, q[3][1]], 3));
          g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
          g.setIndex([0, 2, 1, 0, 3, 2]);
          let mat: THREE.MeshBasicMaterial;
          if (t.canvas) {
            const tex = new THREE.CanvasTexture(t.canvas);
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.anisotropy = 4;
            mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
          } else {
            mat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
          }
          const mesh = new THREE.Mesh(g, mat);
          mesh.scale.setScalar(unit);
          mesh.position.copy(appliedOffset);
          mesh.userData = { cadLayer: layerKey };
          mesh.raycast = () => {};
          mesh.renderOrder = -1;
          group.add(mesh);
        }
      }
      if (options?.image && options.image.layer === l.name) {
        // scanned page: the raster sits under the lines (drawing units, XZ plane like the rest of the drawing)
        const tex = new THREE.CanvasTexture(options.image.canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        const pg = new THREE.PlaneGeometry(options.image.width, options.image.height);
        pg.rotateX(-Math.PI / 2);
        pg.translate(options.image.width / 2, -0.0005 * options.image.width, -options.image.height / 2);
        const plane = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, depthWrite: false }));
        plane.scale.setScalar(unit);
        plane.position.copy(appliedOffset);
        plane.userData = { cadLayer: layerKey };
        plane.raycast = () => {};
        plane.renderOrder = -1;
        group.add(plane);
      }
    }
    // Per-layer framing ignores stray vertices too (the geometry itself is still drawn)
    const layerCore = limits ? inlierBox(l.positions, textPoints(l), limits) : null;
    const inliersOnly = layerCore ? new THREE.Box3(new THREE.Vector3(...layerCore.min), new THREE.Vector3(...layerCore.max)) : null;
    const textMesh = buildTextMesh(l.texts);
    if (textMesh) {
      textMesh.scale.setScalar(unit);
      textMesh.position.copy(appliedOffset);
      textMesh.userData = { cadLayer: layerKey, cadTexts: l.texts };
      group.add(textMesh);
      for (const tx of l.texts) box.expandByPoint(new THREE.Vector3(tx.o[0], tx.o[1], tx.o[2]));
    }
    if (box.isEmpty()) continue;
    const strayOnly = !inliersOnly;
    if (inliersOnly) box = inliersOnly;
    // box is in drawing units; move it to model space
    box.min.multiplyScalar(unit).add(appliedOffset);
    box.max.multiplyScalar(unit).add(appliedOffset);
    // the page frame of the picture layer does not take part in framing: the view fits the drawing content as before
    if (!strayOnly && !(options?.picture && options.picture.layer === l.name)) modelBox.union(box);

    const segs = l.positions.length / 6;
    totalSegments += segs;
    const id = expressID++;
    const props: IfcPropertyItem[] = [
      { name: lang === 'hu' ? 'Fájlnév' : 'File Name', value: fileName },
      { name: lang === 'hu' ? 'Réteg' : 'Layer', value: l.name },
      { name: lang === 'hu' ? 'Vonalszakaszok' : 'Line segments', value: String(segs) },
    ];
    elements.set(id, {
      id: `${modelId}:${id}`,
      modelId,
      expressID: id,
      ifcType: layerKey,
      name: l.name,
      globalId: `cad_${id}`,
      storeyId: null,
      storeyName,
      meshes: [],
      renderInstances: [],
      worldBox: box,
      propertySets: [{ name: lang === 'hu' ? 'CAD réteg' : 'CAD layer', properties: props }],
    });
    types.push(layerKey);
  }

  const strayGroups: StrayGroup[] = [];
  if (limits && limits.outliers > 0) {
    (body?.strays ?? []).forEach((c, i) => {
      const box = new THREE.Box3(new THREE.Vector3(...c.min), new THREE.Vector3(...c.max));
      box.min.multiplyScalar(unit).add(appliedOffset);
      box.max.multiplyScalar(unit).add(appliedOffset);
      strayGroups.push({ id: `${modelId}:stray${i}`, box, count: c.count, layers: c.layers.slice(0, 3).map((li) => result.layers[li].name) });
    });
  }

  const model: LoadedIfcModel = {
    id: modelId,
    fileName,
    fileSize: buffer.byteLength,
    schema: ext.toUpperCase(),
    visible: true,
    opacity: 1,
    tintColor: MODEL_TINT_PALETTE[modelIndex % MODEL_TINT_PALETTE.length],
    useTintColor: false,
    elementCount: elements.size,
    triangleCount: totalSegments,
    group,
    worldBox: modelBox,
    batches: [],
    elements,
    types,
    strayGroups,
    ...(UNIT_TO_METRES[result.insUnits] ? { lengthUnit: UNIT_TO_METRES[result.insUnits] } : {}),
    drawingScale: options?.rescale ? { ratio: options.scaleRatio ?? 1, rescale: options.rescale } : undefined,
    pickEntity: createCadEntityPicker({
      layers: result.layers,
      entities: result.entities,
      modelId,
      fileName,
      unit,
      offset: appliedOffset,
      storeyName,
      lang: lang === 'hu' ? 'hu' : 'en',
    }),
    diagnostics: (includeNames: boolean) =>
      buildCadDiagnostics({
        version: buildLabel,
        fileName,
        fileBytes: buffer.byteLength,
        layers: result.layers,
        diag: result.diag,
        insUnits: result.insUnits,
        unit,
        body,
        includeNames,
      }),
    storeys: [{ name: storeyName, elevation: 0, count: elements.size }],
    rawBuffer: buffer.byteLength <= 64 * 1024 * 1024 ? buffer : undefined,
  };
  if (options?.picture || options?.autoContrast)
    linkPdfContrast(group, options.picture ? `cad:${fileName}|${options.picture.layer}` : null);
  // Tell the user what is not shown (text, hatches, ... or a truncated huge drawing)
  const skippedList = Object.entries(result.skipped)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([k, v]) => `${k} ×${v}`)
    .join(', ');
  const parts: string[] = [];
  if (skippedList) parts.push(`${t.error.cadSkipped} ${skippedList}`);
  if (result.truncated) parts.push(t.error.cadTruncated);
  // An extent far from a plausible drawing size usually means a wrong unit or a stray far-away object
  if (outlierShare > 0) {
    const n = strayGroups.length;
    parts.push(
      lang === 'hu'
        ? `${n} távoli objektumcsoport (a pontok ${(outlierShare * 100).toFixed(outlierShare < 0.01 ? 2 : 0)}%-a) a rajz fő részétől messze esik, pirossal jelölve; a nézet a fő rajzra illeszkedik.`
        : `${n} distant object group${n === 1 ? '' : 's'} (${(outlierShare * 100).toFixed(outlierShare < 0.01 ? 2 : 0)}% of the points) lie far from the main drawing and are marked in red; the view is framed on the main drawing.`
    );
  }
  const sizeM = Math.max(rawSize.x, rawSize.z) * unit;
  if (sizeM > 5000 || sizeM < 0.05) {
    parts.push(
      lang === 'hu'
        ? `Szokatlan rajzméret: ${sizeM.toFixed(sizeM < 1 ? 3 : 0)} m (egység: ${result.insUnits || 'ismeretlen'}). Lehet, hogy egy távoli objektum vagy hibás mértékegység miatt kicsi a rajz.`
        : `Unusual drawing size: ${sizeM.toFixed(sizeM < 1 ? 3 : 0)} m (units: ${result.insUnits || 'unknown'}). A far-away object or a wrong unit may make the drawing look tiny.`
    );
  }
  return { model, modelOffset: appliedOffset, notice: parts.length ? `${fileName}: ${parts.join(' ')}` : undefined };
}

/**
 * Colours of a vector PDF page follow what is behind them. While the page picture is shown, lines keep their real
 * colours and the text labels are not drawn (the picture already shows the text; they stay pickable). Otherwise the
 * colours are adjusted to the viewport background, in the shader (a uniform set right before drawing, nothing to
 * re-upload): on a dark background dark colours are lifted (luminance below 70/255 -> 225/255), on a light one (a PDF
 * turns the viewport white) light colours are darkened (above 185/255 -> 40/255), so nothing vanishes either way.
 */
function linkPdfContrast(group: THREE.Group, pictureKey: string | null): void {
  const tiles = pictureKey
    ? group.children.filter((c) => (c as THREE.Mesh).isMesh && c.userData.cadLayer === pictureKey && !c.userData.cadTexts)
    : [];
  const pictureShown = () => tiles.length > 0 && tiles[0].visible;
  const hsl = { h: 0, s: 0, l: 0 };
  /** 0: real colours, 1: lift dark ones (dark background), 2: darken light ones (light background) */
  const modeFor = (scene: THREE.Scene): number => {
    if (pictureShown()) return 0;
    const bg = scene.background;
    if (!(bg instanceof THREE.Color)) return 1;
    bg.getHSL(hsl);
    return hsl.l > 0.52 ? 2 : 1; // the same light/dark split the viewport uses for its grid
  };
  const adjust = (mat: THREE.Material) => {
    const mode = { value: 0 };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uContrastMode = mode;
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform float uContrastMode;\nvoid main() {')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
  {
    float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
    if (uContrastMode > 0.5 && uContrastMode < 1.5 && lum < 70.0 / 255.0) diffuseColor.rgb = vec3(225.0 / 255.0);
    if (uContrastMode > 1.5 && lum > 185.0 / 255.0) diffuseColor.rgb = vec3(40.0 / 255.0);
  }`,
        );
    };
    mat.customProgramCacheKey = () => 'kubiro-pdf-contrast';
    mat.needsUpdate = true;
    return mode;
  };
  for (const child of group.children) {
    if (pictureKey && child.userData.cadLayer === pictureKey) continue;
    if ((child as THREE.LineSegments).isLineSegments) {
      const mode = adjust((child as THREE.LineSegments).material as THREE.Material);
      child.onBeforeRender = (_r, scene) => {
        mode.value = modeFor(scene as THREE.Scene);
      };
    } else if (child.userData.cadTexts) {
      const mat = (child as THREE.Mesh).material as THREE.Material;
      const mode = adjust(mat);
      child.onBeforeRender = (_r, scene) => {
        const m = modeFor(scene as THREE.Scene);
        mat.colorWrite = !pictureShown();
        mode.value = m;
      };
    }
  }
}
