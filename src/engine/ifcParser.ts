import { northFromRatios, northFromRotation } from '../utils/north';
import * as THREE from 'three';
import * as WebIFC from 'web-ifc';
import {
  ElementMesh,
  GeoReference,
  IfcElementRecord,
  IfcPropertyItem,
  IfcPropertySetInfo,
  LoadedIfcModel,
  ModelBatchEntry,
  SpatialStructure,
} from '../types/bim';
import { getIfcCategoryMeta, MODEL_TINT_PALETTE } from '../utils/ifcCategories';
import { en } from '../i18n/en';
import { hu } from '../i18n/hu';
import { Language } from '../i18n/LanguageContext';
import { yieldNow } from '../utils/yieldNow';
import { BatchGeometryView } from './batchGeometry';
import { installBatchCulling, spatialOrder } from '../utils/batchCulling';
import { createStepIndexer, type StepIndex } from './stepText';
import { createRoundBodyTest, readElementHeader, readPropertySetsFromText } from './ifcText';

let ifcApiInstance: WebIFC.IfcAPI | null = null;
let initPromise: Promise<WebIFC.IfcAPI> | null = null;

export interface ParseProgressInfo {
  percent: number;
  stage: string;
  detail?: string;
}

const yieldToMain = yieldNow;

const SI_PREFIX: Record<string, number> = { EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3, HECTO: 1e2, DECA: 1e1, DECI: 1e-1, CENTI: 1e-2, MILLI: 1e-3, MICRO: 1e-6, NANO: 1e-9 };

/** Metres per unit of an IfcSIUnit / IfcConversionBasedUnit length unit line, or undefined when it is not one. */
function lengthUnitToMetre(api: WebIFC.IfcAPI, modelID: number, id: number, depth = 0): number | undefined {
  if (depth > 4) return undefined;
  const u = api.GetLine(modelID, id, false) as Record<string, { value?: unknown } | undefined> | undefined;
  if (!u) return undefined;
  if (u.Name?.value === 'METRE') {
    const pre = u.Prefix?.value;
    return typeof pre === 'string' ? (SI_PREFIX[pre] ?? 1) : 1;
  }
  // conversion based unit (foot, inch ...): ConversionFactor -> IfcMeasureWithUnit(ValueComponent, UnitComponent)
  const cf = (u.ConversionFactor as { value?: number } | undefined)?.value;
  if (typeof cf === 'number') {
    const mw = api.GetLine(modelID, cf, false) as Record<string, { value?: unknown } | undefined> | undefined;
    const v = mw?.ValueComponent?.value;
    const uc = (mw?.UnitComponent as { value?: number } | undefined)?.value;
    const base = typeof uc === 'number' ? lengthUnitToMetre(api, modelID, uc, depth + 1) : undefined;
    if (typeof v === 'number' && base !== undefined) return v * base;
  }
  return undefined;
}

/** Metres per project length unit (IfcProject.UnitsInContext); undefined when the file does not state one. */
function statedProjectLengthUnit(api: WebIFC.IfcAPI, modelID: number): number | undefined {
  try {
    const projects = api.GetLineIDsWithType(modelID, WebIFC.IFCPROJECT);
    if (projects.size() === 0) return undefined;
    const proj = api.GetLine(modelID, projects.get(0), false);
    const ua = (proj?.UnitsInContext as { value?: number } | undefined)?.value;
    if (typeof ua !== 'number') return undefined;
    const units = (api.GetLine(modelID, ua, false)?.Units ?? []) as { value?: number }[];
    for (const ref of units) {
      if (typeof ref?.value !== 'number') continue;
      const u = api.GetLine(modelID, ref.value, false);
      if (u?.UnitType?.value !== 'LENGTHUNIT') continue;
      return lengthUnitToMetre(api, modelID, ref.value);
    }
  } catch {
    /* unreadable units */
  }
  return undefined;
}

/** Metres per project length unit; 1 when it cannot be read. */
function projectLengthUnitToMetre(api: WebIFC.IfcAPI, modelID: number): number {
  return statedProjectLengthUnit(api, modelID) ?? 1;
}

let wasmPathOverride: string | null = null;
/** Folder of the web-ifc WASM files (ending in a slash); the command line tools (src/cli) point it next to their bundle. */
export function setIfcWasmPath(path: string): void {
  wasmPathOverride = path;
}

export async function getIfcApi(): Promise<WebIFC.IfcAPI> {
  if (ifcApiInstance) return ifcApiInstance;
  if (!initPromise) {
    initPromise = (async () => {
      const api = new WebIFC.IfcAPI();
      const wasmUrl = wasmPathOverride
        ?? (typeof document !== 'undefined'
          ? new URL('wasm/', document.baseURI).href
          : 'public/wasm/');
      api.SetWasmPath(wasmUrl, true);
      await api.Init(undefined, true);
      api.SetLogLevel(WebIFC.LogLevel.LOG_LEVEL_OFF);
      ifcApiInstance = api;
      return api;
    })();
  }
  return initPromise;
}

function unpackInterleavedVertices(
  vertexData: Float32Array
): { positions: Float32Array; normals: Float32Array } {
  const stride = 6;
  const count = Math.floor(vertexData.length / stride);
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const src = i * stride;
    const dst = i * 3;
    positions[dst] = vertexData[src];
    positions[dst + 1] = vertexData[src + 1];
    positions[dst + 2] = vertexData[src + 2];
    normals[dst] = vertexData[src + 3];
    normals[dst + 1] = vertexData[src + 4];
    normals[dst + 2] = vertexData[src + 5];
  }

  return { positions, normals };
}

function createMirroredGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const srcPos = source.getAttribute('position') as THREE.BufferAttribute;
  const srcNorm = source.getAttribute('normal') as THREE.BufferAttribute;
  const srcIdx = source.getIndex();

  const positions = new Float32Array(srcPos.array.length);
  for (let i = 0; i < srcPos.count; i++) {
    positions[i * 3] = -srcPos.getX(i);
    positions[i * 3 + 1] = srcPos.getY(i);
    positions[i * 3 + 2] = srcPos.getZ(i);
  }

  const normals = new Float32Array(srcNorm.array.length);
  for (let i = 0; i < srcNorm.count; i++) {
    normals[i * 3] = -srcNorm.getX(i);
    normals[i * 3 + 1] = srcNorm.getY(i);
    normals[i * 3 + 2] = srcNorm.getZ(i);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));

  if (srcIdx) {
    const idxArr = new Uint32Array(srcIdx.count);
    for (let i = 0; i + 2 < srcIdx.count; i += 3) {
      idxArr[i] = srcIdx.getX(i);
      idxArr[i + 1] = srcIdx.getX(i + 2);
      idxArr[i + 2] = srcIdx.getX(i + 1);
    }
    geom.setIndex(new THREE.BufferAttribute(idxArr, 1));
  }

  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

function formatIfcPropValue(val: unknown, lang: Language = 'en'): string {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'object' && val !== null && 'value' in val) {
    const inner = (val as { value: unknown }).value;
    if (typeof inner === 'boolean') return inner ? (lang === 'hu' ? 'Igen' : 'Yes') : (lang === 'hu' ? 'Nem' : 'No');
    if (typeof inner === 'number') return Number.isInteger(inner) ? String(inner) : inner.toFixed(3);
    return String(inner);
  }
  if (typeof val === 'boolean') return val ? (lang === 'hu' ? 'Igen' : 'Yes') : (lang === 'hu' ? 'Nem' : 'No');
  if (typeof val === 'number') return Number.isInteger(val) ? String(val) : val.toFixed(3);
  return String(val);
}

/** Project > Site > Building above each storey, from IfcRelAggregates. Empty when the file has no such links. */
function buildSpatialStructure(api: WebIFC.IfcAPI, modelID: number): SpatialStructure | undefined {
  try {
    const parentOf = new Map<number, number>();
    const rels = api.GetLineIDsWithType(modelID, WebIFC.IFCRELAGGREGATES);
    for (let i = 0; i < rels.size(); i++) {
      const rel = api.GetLine(modelID, rels.get(i), false);
      const parent = rel?.RelatingObject?.value;
      if (typeof parent !== 'number' || !Array.isArray(rel?.RelatedObjects)) continue;
      for (const c of rel.RelatedObjects) if (typeof c?.value === 'number') parentOf.set(c.value, parent);
    }
    const nameOf = (id: number | undefined): string => {
      if (id === undefined) return '';
      const l = api.GetLine(modelID, id, false);
      return String(l?.Name?.value || l?.LongName?.value || '');
    };
    const typeOf = (id: number) => api.GetLineType(modelID, id);
    let project = '';
    const projects = api.GetLineIDsWithType(modelID, WebIFC.IFCPROJECT);
    if (projects.size() > 0) project = nameOf(projects.get(0));
    const levelPath: Record<string, [string, string]> = {};
    const storeyIds = api.GetLineIDsWithType(modelID, WebIFC.IFCBUILDINGSTOREY);
    for (let i = 0; i < storeyIds.size(); i++) {
      const sid = storeyIds.get(i);
      let building = '';
      let site = '';
      let cur = parentOf.get(sid);
      for (let guard = 0; cur !== undefined && guard < 6; guard++) {
        const ty = typeOf(cur);
        if (ty === WebIFC.IFCBUILDING && !building) building = nameOf(cur) || 'Building';
        else if (ty === WebIFC.IFCSITE && !site) site = nameOf(cur) || 'Site';
        cur = parentOf.get(cur);
      }
      const sname = nameOf(sid);
      if (sname) levelPath[sname] = [site, building];
    }
    return { project, levelPath };
  } catch {
    return undefined;
  }
}

function buildStoreyLookup(
  api: WebIFC.IfcAPI,
  modelID: number,
  lang: Language = 'en'
): {
  elementToStorey: Map<number, { id: number; name: string; elevation: number }>;
  storeys: { id: number; name: string; elevation: number }[];
} {
  const elementToStorey = new Map<number, { id: number; name: string; elevation: number }>();
  const storeys: { id: number; name: string; elevation: number }[] = [];
  const storeyMap = new Map<number, { id: number; name: string; elevation: number }>();

  try {
    const storeyIds = api.GetLineIDsWithType(modelID, WebIFC.IFCBUILDINGSTOREY);
    for (let i = 0; i < storeyIds.size(); i++) {
      const sid = storeyIds.get(i);
      const line = api.GetLine(modelID, sid, false);
      const name =
        line?.Name?.value || line?.LongName?.value || (lang === 'hu' ? `Szint #${sid}` : `Storey #${sid}`);
      const elevation =
        typeof line?.Elevation?.value === 'number' ? line.Elevation.value : 0;
      const info = { id: sid, name: String(name), elevation };
      storeyMap.set(sid, info);
      storeys.push(info);
    }

    const relIds = api.GetLineIDsWithType(
      modelID,
      WebIFC.IFCRELCONTAINEDINSPATIALSTRUCTURE
    );
    for (let i = 0; i < relIds.size(); i++) {
      const rid = relIds.get(i);
      const rel = api.GetLine(modelID, rid, false);
      const structureRef = rel?.RelatingStructure?.value;
      const storeyInfo = storeyMap.get(structureRef);
      if (!storeyInfo || !Array.isArray(rel?.RelatedElements)) continue;
      for (const elemRef of rel.RelatedElements) {
        if (typeof elemRef?.value === 'number') {
          elementToStorey.set(elemRef.value, storeyInfo);
        }
      }
    }
  } catch {
    // Some minimal IFC files lack spatial containment
  }

  storeys.sort((a, b) => a.elevation - b.elevation);
  return { elementToStorey, storeys };
}

/** Property sets read line by line through web-ifc: the fallback when the file text cannot be indexed reliably. */
export async function buildPropertySetLookup(
  api: WebIFC.IfcAPI,
  modelID: number,
  onProgress?: (progress: ParseProgressInfo) => void,
  lang: Language = 'en'
): Promise<Map<number, IfcPropertySetInfo[]>> {
  const t = lang === 'hu' ? hu : en;
  const result = new Map<number, IfcPropertySetInfo[]>();

  try {
    const relIds = api.GetLineIDsWithType(
      modelID,
      WebIFC.IFCRELDEFINESBYPROPERTIES
    );
    const total = relIds.size();
    let lastYield = typeof performance !== 'undefined' ? performance.now() : 0;

    for (let i = 0; i < total; i++) {
      if (i > 0 && i % 250 === 0) {
        const now = typeof performance !== 'undefined' ? performance.now() : 0;
        if (now - lastYield > 16) {
          onProgress?.({
            percent: 28 + Math.round((i / Math.max(1, total)) * 16),
            stage: t.loading.readingProps,
            detail: `${i.toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-US')} / ${total.toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-US')} ${lang === 'hu' ? 'reláció' : 'relations'}`,
          });
          await yieldToMain();
          lastYield = typeof performance !== 'undefined' ? performance.now() : 0;
        }
      }

      const rid = relIds.get(i);
      const rel = api.GetLine(modelID, rid, false);
      const psetId = rel?.RelatingPropertyDefinition?.value;
      if (typeof psetId !== 'number' || !Array.isArray(rel?.RelatedObjects)) continue;

      const psetLine = api.GetLine(modelID, psetId, false);
      if (!psetLine) continue;
      const psetName = psetLine?.Name?.value ? String(psetLine.Name.value) : `${lang === 'hu' ? 'Tulajdonságok' : 'Properties'} #${psetId}`;
      const props: IfcPropertyItem[] = [];

      if (Array.isArray(psetLine.HasProperties)) {
        for (const propRef of psetLine.HasProperties) {
          const propId = propRef?.value;
          if (typeof propId !== 'number') continue;
          const propLine = api.GetLine(modelID, propId, false);
          if (!propLine) continue;
          const pName = propLine?.Name?.value ? String(propLine.Name.value) : '';
          const pVal = formatIfcPropValue(
            propLine?.NominalValue ?? propLine?.ListValues ?? propLine?.UpperBoundValue,
            lang
          );
          if (pName) props.push({ name: pName, value: pVal });
        }
      }

      if (Array.isArray(psetLine.Quantities)) {
        for (const qRef of psetLine.Quantities) {
          const qId = qRef?.value;
          if (typeof qId !== 'number') continue;
          const qLine = api.GetLine(modelID, qId, false);
          if (!qLine) continue;
          const qName = qLine?.Name?.value ? String(qLine.Name.value) : '';
          const qVal = formatIfcPropValue(
            qLine?.LengthValue ??
              qLine?.AreaValue ??
              qLine?.VolumeValue ??
              qLine?.WeightValue ??
              qLine?.CountValue,
            lang
          );
          if (qName) props.push({ name: qName, value: qVal });
        }
      }

      if (props.length === 0) continue;
      const psetInfo: IfcPropertySetInfo = { name: psetName, properties: props };

      for (const objRef of rel.RelatedObjects) {
        const eid = objRef?.value;
        if (typeof eid !== 'number') continue;
        const list = result.get(eid);
        if (list) {
          list.push(psetInfo);
        } else {
          result.set(eid, [psetInfo]);
        }
      }
    }
  } catch {
    // Graceful fallback if property sets are absent
  }

  return result;
}

export interface ParseIfcResult {
  model: LoadedIfcModel;
  modelOffset: THREE.Vector3;
}

export interface PendingPlacement {
  expressID: number;
  geometry: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  r: number;
  g: number;
  b: number;
  a: number;
  hasColor: boolean;
  isTransparent: boolean;
  /** The element piece this placement draws: once the batch holds the shape, the piece reads it from there. */
  mesh?: ElementMesh;
}

interface PendingRawElement {
  expressID: number;
  placements: PendingPlacement[];
}

const _negXScale = new THREE.Matrix4().makeScale(-1, 1, 1);
const _tempBox = new THREE.Box3();
const _tempCenter = new THREE.Vector3();

export async function buildBatchesForPlacements(
  placements: PendingPlacement[],
  isTransparent: boolean,
  modelId: string,
  elements: Map<number, IfcElementRecord>,
  group: THREE.Group,
  batches: ModelBatchEntry[],
  progressBase: number,
  progressSpan: number,
  onProgress?: (progress: ParseProgressInfo) => void,
  lang: Language = 'en'
) {
  const t = lang === 'hu' ? hu : en;
  if (placements.length === 0) return;

  const MAX_VERTS_PER_BATCH = 1_200_000;
  const MAX_INDICES_PER_BATCH = 2_400_000;
  // Small enough that a batch is a compact piece of the model (whole batches fall in or out of the view, see
  // utils/batchCulling), large enough that a million pieces are still only about a hundred draw calls.
  const MAX_INSTANCES_PER_BATCH = 8_192;

  // neighbours in space go into the same batch
  if (placements.length > MAX_INSTANCES_PER_BATCH) {
    const centers = new Float64Array(placements.length * 3);
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      if (p.geometry.boundingBox === null) p.geometry.computeBoundingBox();
      _tempCenter.copy(p.geometry.boundingBox!.min).add(p.geometry.boundingBox!.max).multiplyScalar(0.5).applyMatrix4(p.matrix);
      centers[i * 3] = _tempCenter.x;
      centers[i * 3 + 1] = _tempCenter.y;
      centers[i * 3 + 2] = _tempCenter.z;
    }
    const order = spatialOrder(centers);
    const sorted = new Array<PendingPlacement>(placements.length);
    for (let i = 0; i < order.length; i++) sorted[i] = placements[order[i]];
    placements = sorted;
  }

  let cursor = 0;
  const total = placements.length;
  while (cursor < total) {
    const chunk: PendingPlacement[] = [];
    const uniqueGeoms = new Map<THREE.BufferGeometry, number>();
    let totalVerts = 0;
    let totalIndices = 0;

    while (cursor < total && chunk.length < MAX_INSTANCES_PER_BATCH) {
      const p = placements[cursor];
      if (!uniqueGeoms.has(p.geometry)) {
        const vCount = p.geometry.getAttribute('position').count;
        const iCount = p.geometry.getIndex()?.count ?? vCount;
        if (
          chunk.length > 0 &&
          (totalVerts + vCount > MAX_VERTS_PER_BATCH ||
            totalIndices + iCount > MAX_INDICES_PER_BATCH)
        ) {
          break;
        }
        uniqueGeoms.set(p.geometry, uniqueGeoms.size);
        totalVerts += vCount;
        totalIndices += iCount;
      }
      chunk.push(p);
      cursor++;
    }

    const material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: isTransparent ? 0.14 : 0.48,
      metalness: isTransparent ? 0.08 : 0.1,
      transparent: isTransparent,
      opacity: isTransparent ? 0.44 : 1.0,
      depthWrite: !isTransparent,
      side: THREE.DoubleSide,
      // Push faces slightly back so edge lines drawn on the surface win the depth test.
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    material.userData.originalOpacity = isTransparent ? 0.44 : 1.0;
    material.userData.originalTransparent = isTransparent;

    const batch = new THREE.BatchedMesh(
      chunk.length,
      Math.max(1, totalVerts),
      Math.max(1, totalIndices),
      material
    );
    batch.perObjectFrustumCulled = true;
    batch.sortObjects = isTransparent;
    installBatchCulling(batch);
    batch.castShadow = false;
    batch.receiveShadow = false;
    batch.userData = { modelId, isTransparent };

    const geomIdMap = new Map<THREE.BufferGeometry, number>();
    const views = new Map<THREE.BufferGeometry, BatchGeometryView>();
    for (const geom of uniqueGeoms.keys()) {
      const batchGeomId = batch.addGeometry(geom);
      geomIdMap.set(geom, batchGeomId);
      views.set(geom, new BatchGeometryView(batch, batchGeomId));
    }

    const instanceToExpressId = new Map<number, number>();
    const color = new THREE.Color();

    for (const p of chunk) {
      const batchGeomId = geomIdMap.get(p.geometry)!;
      const instanceId = batch.addInstance(batchGeomId);
      batch.setMatrixAt(instanceId, p.matrix);
      color.setRGB(p.r, p.g, p.b);
      batch.setColorAt(instanceId, color);
      instanceToExpressId.set(instanceId, p.expressID);
      if (p.mesh) p.mesh.geometry = views.get(p.geometry)!;

      const rec = elements.get(p.expressID);
      if (rec) {
        rec.renderInstances.push({
          batch,
          instanceId,
          baseColorHex: color.getHex(),
          // Neutral white/grey file colours (typical Revit default) count as "uncoloured".
          hasOwnColor: p.hasColor && Math.max(p.r, p.g, p.b) - Math.min(p.r, p.g, p.b) > 0.1,
        });
      }
    }

    batch.computeBoundingBox();
    batch.computeBoundingSphere();
    if (batch.boundingBox) {
      batch.geometry.boundingBox = batch.boundingBox.clone();
    }
    if (batch.boundingSphere) {
      batch.geometry.boundingSphere = batch.boundingSphere.clone();
    }

    group.add(batch);
    batches.push({ mesh: batch, isTransparent, instanceToExpressId });

    onProgress?.({
      percent: progressBase + Math.round((cursor / total) * progressSpan),
      stage: t.loading.gpuBatches,
      detail: `${cursor.toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-US')} / ${total.toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-US')} ${lang === 'hu' ? 'példány' : 'instances'}`,
    });
    await yieldToMain();
  }
}

export async function parseIfcFile(
  buffer: Uint8Array,
  fileName: string,
  modelIndex: number,
  sharedOffset: THREE.Vector3 | null,
  alignToSharedOrigin: boolean,
  onProgress?: (progress: ParseProgressInfo) => void,
  lang: Language = 'en'
): Promise<ParseIfcResult> {
  const t = lang === 'hu' ? hu : en;

  onProgress?.({
    percent: 6,
    stage: t.loading.wasmInit,
    detail: fileName,
  });
  await yieldToMain();

  const api = await getIfcApi();
  const circleSegments =
    buffer.byteLength > 30_000_000 ? 10 : buffer.byteLength > 8_000_000 ? 14 : 20;

  onProgress?.({
    percent: 14,
    stage: t.loading.wasmOpen,
    detail: `${(buffer.byteLength / (1024 * 1024)).toFixed(1)} MB`,
  });
  await yieldToMain();

  const modelID = api.OpenModel(buffer, {
    COORDINATE_TO_ORIGIN: false,
    CIRCLE_SEGMENTS: circleSegments,
  });

  if (modelID < 0) {
    throw new Error(`${t.error.openIfcFailed} ${fileName}`);
  }

  let schema = 'IFC2X3';
  try {
    schema = api.GetModelSchema(modelID) || 'IFC2X3';
  } catch {
    schema = 'IFC2X3';
  }

  onProgress?.({
    percent: 24,
    stage: t.loading.hierarchyRead,
  });
  await yieldToMain();

  const lengthUnit = statedProjectLengthUnit(api, modelID);
  let georef: GeoReference | undefined;
  try {
    const ids = api.GetLineIDsWithType(modelID, WebIFC.IFCMAPCONVERSION);
    if (ids.size() > 0) {
      const mc = api.GetLine(modelID, ids.get(0), false);
      const num = (v: unknown) => {
        const n = (v as { value?: unknown } | undefined)?.value;
        return typeof n === 'number' && Number.isFinite(n) ? n : 0;
      };
      const ax = num(mc?.XAxisAbscissa);
      const ay = num(mc?.XAxisOrdinate);
      let crs: string | undefined;
      const crsId = (mc?.TargetCRS as { value?: number } | undefined)?.value;
      if (typeof crsId === 'number') {
        const c = api.GetLine(modelID, crsId, false);
        const name = c?.Name?.value;
        if (typeof name === 'string' && name) crs = name;
      }
      const scale = mc?.Scale?.value;
      // Units: viewer coordinates are metres (web-ifc applies the project length unit). Eastings / Northings /
      // OrthogonalHeight are in the map unit (IfcProjectedCRS.MapUnit, or the project length unit when not given),
      // and Scale maps project units to map units. Normalise everything to metres here.
      const projUnit = projectLengthUnitToMetre(api, modelID);
      let mapUnit = projUnit;
      if (typeof crsId === 'number') {
        const mu = (api.GetLine(modelID, crsId, false)?.MapUnit as { value?: number } | undefined)?.value;
        if (typeof mu === 'number') mapUnit = lengthUnitToMetre(api, modelID, mu) ?? projUnit;
      }
      const s = typeof scale === 'number' && scale > 0 ? scale : 1;
      georef = {
        crs,
        eastings: num(mc?.Eastings) * mapUnit,
        northings: num(mc?.Northings) * mapUnit,
        height: num(mc?.OrthogonalHeight) * mapUnit,
        scale: (s * mapUnit) / projUnit,
        rotation: ax === 0 && ay === 0 ? 0 : Math.atan2(ay, ax),
      };
    }
  } catch {
    georef = undefined; // IFC2X3 has no map conversion
  }

  // north: the map conversion's rotation when there is one, else the representation context's TrueNorth
  let north: [number, number] | undefined = georef ? northFromRotation(georef.rotation) : undefined;
  if (!georef) {
    try {
      const cids = api.GetLineIDsWithType(modelID, WebIFC.IFCGEOMETRICREPRESENTATIONCONTEXT);
      for (let i = 0; i < cids.size() && !north; i++) {
        const c = api.GetLine(modelID, cids.get(i), false);
        const dirId = (c?.TrueNorth as { value?: number } | undefined)?.value;
        if (typeof dirId !== 'number') continue;
        const d = api.GetLine(modelID, dirId, false);
        north = northFromRatios((d?.DirectionRatios as { value?: number }[] | undefined)?.map((v) => Number(v?.value)));
      }
    } catch {
      north = undefined;
    }
  }

  const { elementToStorey, storeys } = buildStoreyLookup(api, modelID, lang);
  const spatial = buildSpatialStructure(api, modelID);
  // Property sets and element names come straight from the file text (about ten times faster than a web-ifc line
  // read per property). The text index is trusted only when it found exactly the lines web-ifc found.
  let stepIndex: StepIndex | null = null;
  try {
    const indexer = createStepIndexer(buffer);
    while (!indexer.advance(8 * 1024 * 1024)) {
      onProgress?.({ percent: 24 + Math.round(indexer.progress() * 4), stage: t.loading.hierarchyRead });
      await yieldToMain();
    }
    const built = indexer.finish();
    if (built.count > 0 && built.count === api.GetAllLines(modelID).size()) stepIndex = built;
  } catch {
    stepIndex = null;
  }
  let psetLookup: Map<number, IfcPropertySetInfo[]> | null = null;
  if (stepIndex) {
    const locale = lang === 'hu' ? 'hu-HU' : 'en-US';
    try {
      psetLookup = (
        await readPropertySetsFromText(stepIndex, lang, async (fraction) => {
          onProgress?.({ percent: 28 + Math.round(fraction * 16), stage: t.loading.readingProps, detail: `${Math.round(fraction * 100).toLocaleString(locale)} %` });
          await yieldToMain();
        })
      ).byElement;
    } catch {
      // whatever the text reader tripped over must not stop the file from opening: the engine reads it instead
      stepIndex = null;
    }
  }
  if (!psetLookup) psetLookup = await buildPropertySetLookup(api, modelID, onProgress, lang);

  const modelId = `model_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const tintColor = MODEL_TINT_PALETTE[modelIndex % MODEL_TINT_PALETTE.length];
  const group = new THREE.Group();
  group.name = fileName;
  group.userData = { modelId, fileName };

  const elements = new Map<number, IfcElementRecord>();
  const typeSet = new Set<string>();
  const storeyCounts = new Map<string, { name: string; elevation: number; count: number }>();
  for (const st of storeys) {
    storeyCounts.set(st.name, { name: st.name, elevation: st.elevation, count: 0 });
  }

  const geomCachePos = new Map<number, THREE.BufferGeometry | null>();
  const geomCacheNeg = new Map<number, THREE.BufferGeometry | null>();

  const pendingElements: PendingRawElement[] = [];
  const rawCenterXs: number[] = [];
  const rawMinYs: number[] = [];
  const rawCenterZs: number[] = [];
  const rawBox = new THREE.Box3();

  let totalTriangles = 0;

  onProgress?.({
    percent: 46,
    stage: t.loading.extractGeom,
    detail: t.loading.geomSharing,
  });
  await yieldToMain();

  const onFlatMesh = (flatMesh: WebIFC.FlatMesh) => {
    const expressID = flatMesh.expressID;
    const elementPlacements: PendingPlacement[] = [];
    const count = flatMesh.geometries.size();

    for (let i = 0; i < count; i++) {
      const placed = flatMesh.geometries.get(i);
      if (placed.geomType !== WebIFC.GEOM_TRIANGLES) continue;

      const geomExprId = placed.geometryExpressID;
      let baseGeom = geomCachePos.get(geomExprId);
      if (baseGeom === undefined) {
        const geomData = api.GetGeometry(modelID, geomExprId);
        const rawIndices = api.GetIndexArray(
          geomData.GetIndexData(),
          geomData.GetIndexDataSize()
        );
        const rawVertices = api.GetVertexArray(
          geomData.GetVertexData(),
          geomData.GetVertexDataSize()
        );

        if (rawIndices.length === 0 || rawVertices.length === 0) {
          if (typeof (geomData as { delete?: () => void }).delete === 'function') {
            geomData.delete();
          }
          geomCachePos.set(geomExprId, null);
          continue;
        }

        const { positions, normals } = unpackInterleavedVertices(rawVertices);
        const indices = new Uint32Array(rawIndices);
        if (typeof (geomData as { delete?: () => void }).delete === 'function') {
          geomData.delete();
        }

        const created = new THREE.BufferGeometry();
        created.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        created.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
        created.setIndex(new THREE.BufferAttribute(indices, 1));
        created.computeBoundingBox();
        created.computeBoundingSphere();
        geomCachePos.set(geomExprId, created);
        baseGeom = created;
      }

      if (!baseGeom) continue;

      const idxAttr = baseGeom.getIndex();
      totalTriangles += idxAttr
        ? Math.floor(idxAttr.count / 3)
        : Math.floor(baseGeom.getAttribute('position').count / 3);

      const rawMatrix = new THREE.Matrix4().fromArray(placed.flatTransformation);
      let geomToUse = baseGeom;
      let positiveMatrix = rawMatrix;

      if (rawMatrix.determinant() < 0) {
        let mirrored = geomCacheNeg.get(geomExprId);
        if (!mirrored) {
          mirrored = createMirroredGeometry(baseGeom);
          geomCacheNeg.set(geomExprId, mirrored);
        }
        geomToUse = mirrored;
        positiveMatrix = rawMatrix.clone().multiply(_negXScale);
      }

      let r = placed.color.x;
      let g = placed.color.y;
      let b = placed.color.z;
      const a = placed.color.w;

      if (placed.hasColor && r < 0.08 && g < 0.08 && b < 0.08) {
        r = 0.22;
        g = 0.24;
        b = 0.27;
      }

      if (geomToUse.boundingBox) {
        _tempBox.copy(geomToUse.boundingBox).applyMatrix4(positiveMatrix);
        rawBox.union(_tempBox);
        _tempBox.getCenter(_tempCenter);
        rawCenterXs.push(_tempCenter.x);
        rawMinYs.push(_tempBox.min.y);
        rawCenterZs.push(_tempCenter.z);
      }

      elementPlacements.push({
        expressID,
        geometry: geomToUse,
        matrix: positiveMatrix,
        r,
        g,
        b,
        a,
        hasColor: placed.hasColor,
        isTransparent: placed.hasColor && a < 0.96,
      });
    }

    if (elementPlacements.length > 0) {
      pendingElements.push({ expressID, placements: elementPlacements });
    }

    if (typeof (flatMesh as { delete?: () => void }).delete === 'function') {
      flatMesh.delete();
    }
  };

  // The meshes are asked for in blocks of elements with a pause in between: one StreamAllMeshes call for the whole
  // file held the page frozen for seconds on big models. The element types are the ones StreamAllMeshes walks.
  let streamedInBlocks = false;
  try {
    const skipTypes = new Set<number>([WebIFC.IFCOPENINGELEMENT, WebIFC.IFCSPACE, WebIFC.IFCOPENINGSTANDARDCASE]);
    const elementTypes = api
      .GetAllTypesOfModel(modelID)
      .map((ty) => ty.typeID)
      .filter((ty) => !skipTypes.has(ty) && api.IsIfcElement(ty));
    const idLists: number[][] = [];
    let totalIds = 0;
    for (const ty of elementTypes) {
      const vec = api.GetLineIDsWithType(modelID, ty, false);
      const n = vec.size();
      if (n === 0) continue;
      const ids = new Array<number>(n);
      for (let i = 0; i < n; i++) ids[i] = vec.get(i);
      idLists.push(ids);
      totalIds += n;
    }
    const BLOCK = 256;
    let doneIds = 0;
    let lastPause = typeof performance !== 'undefined' ? performance.now() : 0;
    for (const ids of idLists) {
      for (let i = 0; i < ids.length; i += BLOCK) {
        const block = ids.slice(i, i + BLOCK);
        api.StreamMeshes(modelID, block, onFlatMesh);
        doneIds += block.length;
        const now = typeof performance !== 'undefined' ? performance.now() : 0;
        if (now - lastPause > 24) {
          onProgress?.({
            percent: 46 + Math.round((doneIds / Math.max(1, totalIds)) * 10),
            stage: t.loading.extractGeom,
            detail: `${doneIds.toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-US')} / ${totalIds.toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-US')} ${lang === 'hu' ? 'elem' : 'elements'}`,
          });
          await yieldToMain();
          lastPause = typeof performance !== 'undefined' ? performance.now() : 0;
        }
      }
    }
    streamedInBlocks = true;
  } catch {
    streamedInBlocks = false;
  }
  if (!streamedInBlocks) {
    // an engine without the per-type calls: everything in one go, as before (elements already received are kept once)
    const have = new Set(pendingElements.map((e) => e.expressID));
    api.StreamAllMeshes(modelID, (flatMesh: WebIFC.FlatMesh) => {
      if (have.has(flatMesh.expressID)) {
        if (typeof (flatMesh as { delete?: () => void }).delete === 'function') flatMesh.delete();
        return;
      }
      onFlatMesh(flatMesh);
    });
  }

  const typeNames = new Map<string, string>();
  // the engine draws a circle as a polygon of one side less than the setting (9, 13 or 19 sides)
  const isRoundBody = stepIndex ? createRoundBodyTest(stepIndex) : null;
  const roundSides = circleSegments - 1;
  const opaquePlacements: PendingPlacement[] = [];
  const transparentPlacements: PendingPlacement[] = [];
  let lastYield = typeof performance !== 'undefined' ? performance.now() : 0;

  for (let i = 0; i < pendingElements.length; i++) {
    if (i > 0 && i % 120 === 0) {
      const now = typeof performance !== 'undefined' ? performance.now() : 0;
      if (now - lastYield > 16) {
        onProgress?.({
          percent: 56 + Math.round((i / Math.max(1, pendingElements.length)) * 20),
          stage: t.loading.procElements,
          detail: `${i.toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-US')} / ${pendingElements.length.toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-US')} ${lang === 'hu' ? 'elem' : 'elements'}`,
        });
        await yieldToMain();
        lastYield = typeof performance !== 'undefined' ? performance.now() : 0;
      }
    }

    const item = pendingElements[i];
    const expressID = item.expressID;

    let ifcType = 'IFCBUILDINGELEMENTPROXY';
    let elemName = '';
    let globalId = '';
    let objType = '';
    let header: ReturnType<typeof readElementHeader> = null;
    if (stepIndex) {
      try {
        header = readElementHeader(stepIndex, expressID);
      } catch {
        header = null; // this element's name comes from the engine
      }
    }
    if (header) {
      // the entity name in web-ifc's spelling (IfcWall), as the rest of the app knows it
      let proper = typeNames.get(header.type);
      if (proper === undefined) {
        try {
          proper = api.GetNameFromTypeCode(api.GetTypeCodeFromName(header.type)) || '';
        } catch {
          proper = '';
        }
        typeNames.set(header.type, proper);
      }
      ifcType = proper || ifcType;
      elemName = header.name;
      globalId = header.globalId;
      objType = header.objectType.toUpperCase();
    } else {
      try {
        const typeCode = api.GetLineType(modelID, expressID);
        ifcType = api.GetNameFromTypeCode(typeCode) || ifcType;
      } catch {
        // ignore
      }
      try {
        const line = api.GetLine(modelID, expressID, false);
        if (line?.Name?.value) elemName = String(line.Name.value);
        if (line?.GlobalId?.value) globalId = String(line.GlobalId.value);
        if (line?.ObjectType?.value) objType = String(line.ObjectType.value).toUpperCase();
      } catch {
        // ignore
      }
    }
    if (!elemName) elemName = `${ifcType} #${expressID}`;
    if (
      ifcType === 'IFCFLOWSEGMENT' &&
      (objType === 'IFCPIPESEGMENT' || objType === 'IFCDUCTSEGMENT' || objType === 'IFCCABLECARRIERSEGMENT')
    ) {
      ifcType = objType;
    }
    typeSet.add(ifcType);

    const storeyInfo = elementToStorey.get(expressID);
    const storeyName = storeyInfo?.name ?? t.inspector.unassignedStorey;
    if (storeyInfo) {
      const sc = storeyCounts.get(storeyInfo.name);
      if (sc) sc.count += 1;
    }

    const fallbackColor = new THREE.Color(getIfcCategoryMeta(ifcType).defaultHex);
    const elementMeshes: ElementMesh[] = [];

    for (const placement of item.placements) {
      if (!placement.hasColor) {
        placement.r = fallbackColor.r;
        placement.g = fallbackColor.g;
        placement.b = fallbackColor.b;
        placement.a =
          ifcType === 'IFCWINDOW' || ifcType === 'IFCCURTAINWALL' ? 0.42 : 1.0;
        placement.isTransparent = placement.a < 0.96;
      }

      if (placement.isTransparent) transparentPlacements.push(placement);
      else opaquePlacements.push(placement);

      // the placement's own matrix is the piece's place in the world (the origin shift below moves both at once)
      const mesh: ElementMesh = { geometry: placement.geometry, matrixWorld: placement.matrix };
      placement.mesh = mesh;
      elementMeshes.push(mesh);
    }

    const record: IfcElementRecord = {
      id: `${modelId}:${expressID}`,
      modelId,
      expressID,
      ifcType,
      name: elemName,
      globalId,
      storeyId: storeyInfo?.id ?? null,
      storeyName,
      meshes: elementMeshes,
      renderInstances: [],
      worldBox: new THREE.Box3(),
      propertySets: psetLookup.get(expressID) ?? [],
    };
    try {
      if (isRoundBody?.(expressID)) record.roundSides = roundSides;
    } catch {
      // unreadable shape description: the quantities stay those of the mesh
    }
    elements.set(expressID, record);
  }

  api.CloseModel(modelID);
  // web-ifc's WebAssembly memory only ever grows: after a big file it keeps the peak (a gigabyte for a 300 MB model)
  // for as long as the engine lives. Dropping the engine lets the browser free it; the next file starts a fresh one.
  if (buffer.byteLength > 48 * 1024 * 1024) {
    ifcApiInstance = null;
    initPromise = null;
  }

  let ownOffset = new THREE.Vector3(0, 0, 0);
  if (rawCenterXs.length > 0 && !rawBox.isEmpty()) {
    if (rawCenterXs.length > 10) {
      const sortedX = [...rawCenterXs].sort((a, b) => a - b);
      const sortedY = [...rawMinYs].sort((a, b) => a - b);
      const sortedZ = [...rawCenterZs].sort((a, b) => a - b);
      const mid = Math.floor(sortedX.length * 0.5);
      const p10Y = Math.floor(sortedY.length * 0.1);
      ownOffset = new THREE.Vector3(-sortedX[mid], -sortedY[p10Y], -sortedZ[mid]);
    } else {
      const rawCenter = new THREE.Vector3();
      rawBox.getCenter(rawCenter);
      ownOffset = new THREE.Vector3(
        -rawCenter.x,
        Number.isFinite(rawBox.min.y) ? -rawBox.min.y : 0,
        -rawCenter.z
      );
    }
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

  const applyOffsetToMatrix = (m: THREE.Matrix4) => {
    m.elements[12] += appliedOffset.x;
    m.elements[13] += appliedOffset.y;
    m.elements[14] += appliedOffset.z;
  };

  for (const p of opaquePlacements) applyOffsetToMatrix(p.matrix);
  for (const p of transparentPlacements) applyOffsetToMatrix(p.matrix);

  const cxList: number[] = [];
  const cyList: number[] = [];
  const czList: number[] = [];

  for (const record of elements.values()) {
    record.worldBox.makeEmpty();
    for (const mesh of record.meshes) {
      if (mesh.geometry.boundingBox) {
        _tempBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
        record.worldBox.union(_tempBox);
      }
    }
    if (!record.worldBox.isEmpty()) {
      record.worldBox.getCenter(_tempCenter);
      cxList.push(_tempCenter.x);
      cyList.push(_tempCenter.y);
      czList.push(_tempCenter.z);
    }
  }

  const modelWorldBox = new THREE.Box3();
  if (cxList.length >= 20) {
    const sx = [...cxList].sort((a, b) => a - b);
    const sy = [...cyList].sort((a, b) => a - b);
    const sz = [...czList].sort((a, b) => a - b);
    const p10 = (arr: number[]) => arr[Math.floor(arr.length * 0.1)];
    const p50 = (arr: number[]) => arr[Math.floor(arr.length * 0.5)];
    const p90 = (arr: number[]) => arr[Math.floor(arr.length * 0.9)];
    const mx = p50(sx);
    const my = p50(sy);
    const mz = p50(sz);
    const rx = Math.max(800, (p90(sx) - p10(sx)) * 12);
    const ry = Math.max(400, (p90(sy) - p10(sy)) * 12);
    const rz = Math.max(800, (p90(sz) - p10(sz)) * 12);

    for (const record of elements.values()) {
      if (record.worldBox.isEmpty()) continue;
      record.worldBox.getCenter(_tempCenter);
      if (
        Math.abs(_tempCenter.x - mx) <= rx &&
        Math.abs(_tempCenter.y - my) <= ry &&
        Math.abs(_tempCenter.z - mz) <= rz
      ) {
        modelWorldBox.union(record.worldBox);
      }
    }
  }
  if (modelWorldBox.isEmpty()) {
    for (const record of elements.values()) {
      if (!record.worldBox.isEmpty()) {
        modelWorldBox.union(record.worldBox);
      }
    }
  }

  const batches: ModelBatchEntry[] = [];
  await buildBatchesForPlacements(
    opaquePlacements,
    false,
    modelId,
    elements,
    group,
    batches,
    78,
    12,
    onProgress,
    lang
  );
  await buildBatchesForPlacements(
    transparentPlacements,
    true,
    modelId,
    elements,
    group,
    batches,
    90,
    8,
    onProgress,
    lang
  );

  onProgress?.({
    percent: 99,
    stage: t.loading.assembleView,
  });

  const model: LoadedIfcModel = {
    id: modelId,
    fileName,
    fileSize: buffer.byteLength,
    schema,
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
    types: Array.from(typeSet).sort(),
    storeys: Array.from(storeyCounts.values()).filter((s) => s.count > 0),
    rawBuffer: buffer.byteLength <= 64 * 1024 * 1024 ? buffer : undefined,
    georef,
    north,
    spatial,
    lengthUnit,
  };

  return { model, modelOffset: appliedOffset };
}
