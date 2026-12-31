// The part of IFC loading that talks to the web-ifc engine, kept free of three.js and of the page so that it can run
// in a web worker (the browser) or in the calling thread (the command line tools, tests, a browser without workers).
// It reports through messages only: what the file says about itself, the shapes and where they are placed, and, when
// the caller could not read names and property sets from the file text itself, those too.
import { northFromRatios, northFromRotation } from '../utils/north';
import * as WebIFC from 'web-ifc';
import type { GeoReference, IfcPropertyItem, IfcPropertySetInfo, SpatialStructure } from '../types/bim';
import { en } from '../i18n/en';
import { hu } from '../i18n/hu';
import type { Language } from '../i18n/LanguageContext';

export interface ParseProgressInfo {
  percent: number;
  stage: string;
  detail?: string;
}

export interface IfcStoreyInfo {
  id: number;
  name: string;
  elevation: number;
}

/** What the file says about itself, sent once, before any shape. */
export interface IfcMeta {
  schema: string;
  georef?: GeoReference;
  north?: [number, number];
  /** Sorted by elevation. */
  storeys: IfcStoreyInfo[];
  /** Pairs: element id, index into `storeys`. */
  elementStorey: Int32Array;
  spatial?: SpatialStructure;
  /** Metres per length unit of the file, when it states one. */
  lengthUnit?: number;
  /** The engine's circle setting for this file: a circle is drawn as a polygon of one side less. */
  circleSegments: number;
  /** Number of lines the engine found: the caller trusts its own index of the file text only when it agrees. */
  lineCount: number;
  /** Entity name in capitals -> the engine's spelling (IFCWALL -> IfcWall), for every entity type in the file. */
  typeNames: Record<string, string>;
}

export interface IfcRawGeometry {
  id: number;
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

/** A block of placed shapes. A shape is sent once, in the first block that places it. */
export interface IfcGeometryChunk {
  geometries: IfcRawGeometry[];
  /** Per placement: element id, shape id. */
  ids: Uint32Array;
  /** Per placement: the 16 numbers of its matrix. */
  matrices: Float64Array;
  /** Per placement: red, green, blue, alpha as the file gives them. */
  colors: Float32Array;
  /** Per placement: 1 when the colour comes from the file. */
  hasColor: Uint8Array;
  doneElements: number;
  totalElements: number;
}

/** Type, name, GlobalId, ObjectType of an element as the engine reads them. */
export type IfcEngineHeader = [id: number, type: string, name: string, globalId: string, objectType: string];

export type IfcExtractMessage =
  | { type: 'meta'; meta: IfcMeta }
  | { type: 'geometry'; chunk: IfcGeometryChunk }
  /** All shapes are out. The engine now waits to hear whether names and property sets are wanted from it. */
  | { type: 'geometryDone' }
  /** With `shapesOf` only: elements left out because they have too many triangles. */
  | { type: 'tooBig'; ids: number[] }
  | { type: 'engineProperties'; headers: IfcEngineHeader[]; propertySets: Map<number, IfcPropertySetInfo[]> }
  | { type: 'progress'; progress: ParseProgressInfo }
  | { type: 'done' }
  | { type: 'error'; reason: 'open' | 'worker' | 'other'; message: string };

export interface IfcExtractRequest {
  buffer: Uint8Array;
  lang: Language;
  /** Folder of the web-ifc WASM files, ending in a slash. */
  wasmPath: string;
  /** Only the shapes of these elements, of any class, and nothing else of the file. */
  shapesOf?: ShapeRequest;
}

export interface ShapeRequest {
  ids: number[];
  /** Most triangles of one element, and of all together: what goes beyond is left out and named in 'tooBig'. */
  perElement: number;
  together: number;
}

export async function createIfcApi(wasmPath: string): Promise<WebIFC.IfcAPI> {
  const api = new WebIFC.IfcAPI();
  api.SetWasmPath(wasmPath, true);
  await api.Init(undefined, true);
  api.SetLogLevel(WebIFC.LogLevel.LOG_LEVEL_OFF);
  return api;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
const drop = (o: unknown) => {
  if (typeof (o as { delete?: () => void } | null)?.delete === 'function') (o as { delete: () => void }).delete();
};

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
  metresPerUnit: number,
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
      // the file states it in its own length unit; the geometry is in metres. 12 digits: 3300 mm is 3.3, not 3.3000000000000003
      const stated = typeof line?.Elevation?.value === 'number' ? line.Elevation.value : 0;
      const elevation = metresPerUnit === 1 ? stated : Number((stated * metresPerUnit).toPrecision(12));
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
  lang: Language = 'en',
  pause: () => Promise<void> = async () => {}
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
          await pause();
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

function readGeoreference(api: WebIFC.IfcAPI, modelID: number): GeoReference | undefined {
  try {
    const ids = api.GetLineIDsWithType(modelID, WebIFC.IFCMAPCONVERSION);
    if (ids.size() === 0) return undefined;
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
    return {
      crs,
      eastings: num(mc?.Eastings) * mapUnit,
      northings: num(mc?.Northings) * mapUnit,
      height: num(mc?.OrthogonalHeight) * mapUnit,
      scale: (s * mapUnit) / projUnit,
      rotation: ax === 0 && ay === 0 ? 0 : Math.atan2(ay, ax),
    };
  } catch {
    return undefined; // IFC2X3 has no map conversion
  }
}

/** North: the map conversion's rotation when there is one, else the representation context's TrueNorth. */
function readNorth(api: WebIFC.IfcAPI, modelID: number, georef: GeoReference | undefined): [number, number] | undefined {
  if (georef) return northFromRotation(georef.rotation);
  try {
    const cids = api.GetLineIDsWithType(modelID, WebIFC.IFCGEOMETRICREPRESENTATIONCONTEXT);
    for (let i = 0; i < cids.size(); i++) {
      const c = api.GetLine(modelID, cids.get(i), false);
      const dirId = (c?.TrueNorth as { value?: number } | undefined)?.value;
      if (typeof dirId !== 'number') continue;
      const d = api.GetLine(modelID, dirId, false);
      const north = northFromRatios((d?.DirectionRatios as { value?: number }[] | undefined)?.map((v) => Number(v?.value)));
      if (north) return north;
    }
  } catch {
    /* no north */
  }
  return undefined;
}

/** How the engine side talks to its caller. */
export interface IfcExtractPort {
  /** `transfer` lists the buffers the message hands over (a worker moves them instead of copying). */
  post(message: IfcExtractMessage, transfer?: ArrayBuffer[]): void;
  /**
   * Asked after 'geometryDone': the ids of the elements whose name and property sets the caller wants from the
   * engine, or null when it read them from the file text.
   */
  enginePropertiesFor(): Promise<number[] | null>;
  /** Lets the thread breathe; called about every 24 ms of work. A worker has nothing else to do and passes nothing. */
  pause?: () => Promise<void>;
}

/** Shapes larger than this (bytes of one block) are sent on before more are collected. */
const CHUNK_BYTES = 4 * 1024 * 1024;
const BLOCK = 256;

async function extractShapes(api: WebIFC.IfcAPI, modelID: number, request: ShapeRequest, port: IfcExtractPort): Promise<void> {
  const tooBig: number[] = [];
  let left = request.together;
  let lastPause = now();
  for (const id of request.ids) {
    // one element per message, each with its own copy of its shapes: spaces hardly ever share one
    const chunk = { geometries: [] as IfcRawGeometry[], ids: [] as number[], matrices: [] as number[], hasColor: [] as number[] };
    let triangles = 0;
    api.StreamMeshes(modelID, [id], (flatMesh: WebIFC.FlatMesh) => {
      const count = flatMesh.geometries.size();
      const here = new Set<number>();
      for (let i = 0; i < count; i++) {
        const piece = flatMesh.geometries.get(i);
        if ((piece as { geomType?: number }).geomType !== WebIFC.GEOM_TRIANGLES) continue;
        const geometry = api.GetGeometry(modelID, piece.geometryExpressID);
        const n = Math.floor(geometry.GetIndexDataSize() / 3);
        triangles += n;
        if (n > 0 && triangles <= request.perElement && triangles <= left) {
          if (!here.has(piece.geometryExpressID)) {
            here.add(piece.geometryExpressID);
            const { positions, normals } = unpackInterleavedVertices(api.GetVertexArray(geometry.GetVertexData(), geometry.GetVertexDataSize()));
            chunk.geometries.push({ id: piece.geometryExpressID, positions, normals, indices: new Uint32Array(api.GetIndexArray(geometry.GetIndexData(), geometry.GetIndexDataSize())) });
          }
          chunk.ids.push(id, piece.geometryExpressID);
          for (let j = 0; j < 16; j++) chunk.matrices.push(piece.flatTransformation[j]);
          chunk.hasColor.push(0);
        }
        drop(geometry);
      }
      drop(flatMesh);
    });
    if (triangles > request.perElement || triangles > left) tooBig.push(id);
    else if (chunk.ids.length > 0) {
      left -= triangles;
      port.post(
        {
          type: 'geometry',
          chunk: { geometries: chunk.geometries, ids: Uint32Array.from(chunk.ids), matrices: Float64Array.from(chunk.matrices), colors: new Float32Array(chunk.ids.length * 2), hasColor: Uint8Array.from(chunk.hasColor), doneElements: 0, totalElements: 0 },
        },
        chunk.geometries.flatMap((g) => [g.positions.buffer as ArrayBuffer, g.normals.buffer as ArrayBuffer, g.indices.buffer as ArrayBuffer]),
      );
    }
    if (port.pause && now() - lastPause > 24) {
      await port.pause();
      lastPause = now();
    }
  }
  if (tooBig.length > 0) port.post({ type: 'tooBig', ids: tooBig });
}

/**
 * Opens the file in the engine and sends everything the viewer needs from it through `port`.
 * Never throws: a failure is reported as an 'error' message. The model is closed before 'done' or 'error'.
 */
export async function extractIfc(api: WebIFC.IfcAPI, request: Pick<IfcExtractRequest, 'buffer' | 'lang' | 'shapesOf'>, port: IfcExtractPort): Promise<void> {
  const { buffer, lang } = request;
  const t = lang === 'hu' ? hu : en;
  const locale = lang === 'hu' ? 'hu-HU' : 'en-US';
  const pause = port.pause;
  let modelID = -1;
  try {
    const circleSegments = buffer.byteLength > 30_000_000 ? 10 : buffer.byteLength > 8_000_000 ? 14 : 20;
    modelID = api.OpenModel(buffer, { COORDINATE_TO_ORIGIN: false, CIRCLE_SEGMENTS: circleSegments });
    if (modelID < 0) {
      port.post({ type: 'error', reason: 'open', message: 'OpenModel failed' });
      return;
    }
    if (pause) await pause();
    if (request.shapesOf) {
      await extractShapes(api, modelID, request.shapesOf, port);
      api.CloseModel(modelID);
      modelID = -1;
      port.post({ type: 'done' });
      return;
    }

    let schema = 'IFC2X3';
    try {
      schema = api.GetModelSchema(modelID) || 'IFC2X3';
    } catch {
      schema = 'IFC2X3';
    }
    const georef = readGeoreference(api, modelID);
    const north = readNorth(api, modelID, georef);
    const lengthUnit = statedProjectLengthUnit(api, modelID);
    const { elementToStorey, storeys } = buildStoreyLookup(api, modelID, lengthUnit ?? 1, lang);
    const storeyIndex = new Map<number, number>();
    storeys.forEach((s, i) => storeyIndex.set(s.id, i));
    const elementStorey = new Int32Array(elementToStorey.size * 2);
    let k = 0;
    for (const [id, info] of elementToStorey) {
      elementStorey[k++] = id;
      elementStorey[k++] = storeyIndex.get(info.id) ?? -1;
    }
    const spatial = buildSpatialStructure(api, modelID);
    const allTypes = api.GetAllTypesOfModel(modelID);
    const typeNames: Record<string, string> = {};
    for (const ty of allTypes) {
      try {
        const proper = api.GetNameFromTypeCode(ty.typeID);
        if (proper) typeNames[proper.toUpperCase()] = proper;
      } catch {
        /* a type the engine cannot name keeps the default */
      }
    }
    let lineCount = -1;
    try {
      lineCount = api.GetAllLines(modelID).size();
    } catch {
      lineCount = -1;
    }
    port.post({ type: 'meta', meta: { schema, georef, north, storeys, elementStorey, spatial, lengthUnit, circleSegments, lineCount, typeNames } }, [elementStorey.buffer as ArrayBuffer]);
    if (pause) await pause();

    // ---- shapes ----
    const sent = new Set<number>();
    const empty = new Set<number>();
    const withShapes: number[] = [];
    let geometries: IfcRawGeometry[] = [];
    let ids: number[] = [];
    let matrices: number[] = [];
    let colors: number[] = [];
    let hasColor: number[] = [];
    let bytes = 0;
    let doneElements = 0;
    let totalElements = 0;
    const flush = () => {
      if (ids.length === 0 && geometries.length === 0) return;
      const chunk: IfcGeometryChunk = {
        geometries,
        ids: Uint32Array.from(ids),
        matrices: Float64Array.from(matrices),
        colors: Float32Array.from(colors),
        hasColor: Uint8Array.from(hasColor),
        doneElements,
        totalElements,
      };
      const transfer: ArrayBuffer[] = [chunk.ids.buffer as ArrayBuffer, chunk.matrices.buffer as ArrayBuffer, chunk.colors.buffer as ArrayBuffer, chunk.hasColor.buffer as ArrayBuffer];
      for (const g of geometries) transfer.push(g.positions.buffer as ArrayBuffer, g.normals.buffer as ArrayBuffer, g.indices.buffer as ArrayBuffer);
      port.post({ type: 'geometry', chunk }, transfer);
      geometries = [];
      ids = [];
      matrices = [];
      colors = [];
      hasColor = [];
      bytes = 0;
    };
    const onFlatMesh = (flatMesh: WebIFC.FlatMesh) => {
      const expressID = flatMesh.expressID;
      const count = flatMesh.geometries.size();
      let placed = 0;
      for (let i = 0; i < count; i++) {
        const piece = flatMesh.geometries.get(i);
        if ((piece as { geomType?: number }).geomType !== WebIFC.GEOM_TRIANGLES) continue;
        const geomId = piece.geometryExpressID;
        if (empty.has(geomId)) continue;
        if (!sent.has(geomId)) {
          const geomData = api.GetGeometry(modelID, geomId);
          const rawIndices = api.GetIndexArray(geomData.GetIndexData(), geomData.GetIndexDataSize());
          const rawVertices = api.GetVertexArray(geomData.GetVertexData(), geomData.GetVertexDataSize());
          if (rawIndices.length === 0 || rawVertices.length === 0) {
            drop(geomData);
            empty.add(geomId);
            continue;
          }
          const { positions, normals } = unpackInterleavedVertices(rawVertices);
          const indices = new Uint32Array(rawIndices);
          drop(geomData);
          geometries.push({ id: geomId, positions, normals, indices });
          bytes += positions.byteLength + normals.byteLength + indices.byteLength;
          sent.add(geomId);
        }
        ids.push(expressID, geomId);
        const m = piece.flatTransformation;
        for (let j = 0; j < 16; j++) matrices.push(m[j]);
        colors.push(piece.color.x, piece.color.y, piece.color.z, piece.color.w);
        hasColor.push((piece as { hasColor?: boolean }).hasColor ? 1 : 0);
        bytes += 160;
        placed++;
      }
      if (placed > 0) withShapes.push(expressID);
      drop(flatMesh);
    };

    // The meshes are asked for in blocks of elements with a pause in between: one StreamAllMeshes call for the whole
    // file held the page frozen for seconds on big models. The element types are the ones StreamAllMeshes walks.
    let streamedInBlocks = false;
    try {
      const skipTypes = new Set<number>([WebIFC.IFCOPENINGELEMENT, WebIFC.IFCSPACE, WebIFC.IFCOPENINGSTANDARDCASE]);
      const elementTypes = allTypes.map((ty) => ty.typeID).filter((ty) => !skipTypes.has(ty) && api.IsIfcElement(ty));
      const idLists: number[][] = [];
      for (const ty of elementTypes) {
        const vec = api.GetLineIDsWithType(modelID, ty, false);
        const n = vec.size();
        if (n === 0) continue;
        const list = new Array<number>(n);
        for (let i = 0; i < n; i++) list[i] = vec.get(i);
        idLists.push(list);
        totalElements += n;
      }
      let lastPause = now();
      for (const list of idLists) {
        for (let i = 0; i < list.length; i += BLOCK) {
          const block = list.slice(i, i + BLOCK);
          api.StreamMeshes(modelID, block, onFlatMesh);
          doneElements += block.length;
          if (bytes > CHUNK_BYTES) flush();
          if (now() - lastPause > 24) {
            flush();
            if (pause) await pause();
            lastPause = now();
          }
        }
      }
      streamedInBlocks = true;
    } catch {
      streamedInBlocks = false;
    }
    if (!streamedInBlocks) {
      // an engine without the per-type calls: everything in one go (elements already sent are kept once)
      const have = new Set(withShapes);
      api.StreamAllMeshes(modelID, (flatMesh: WebIFC.FlatMesh) => {
        if (have.has(flatMesh.expressID)) {
          drop(flatMesh);
          return;
        }
        onFlatMesh(flatMesh);
        if (bytes > CHUNK_BYTES) flush();
      });
    }
    flush();
    port.post({ type: 'geometryDone' });

    // ---- names and property sets, only when the caller could not read the file text ----
    const wanted = await port.enginePropertiesFor();
    if (wanted) {
      const propertySets = await buildPropertySetLookup(api, modelID, (progress) => port.post({ type: 'progress', progress }), lang, pause);
      const headers: IfcEngineHeader[] = [];
      let lastPause = now();
      for (let i = 0; i < wanted.length; i++) {
        const id = wanted[i];
        let type = '';
        let name = '';
        let globalId = '';
        let objectType = '';
        try {
          type = api.GetNameFromTypeCode(api.GetLineType(modelID, id)) || '';
        } catch {
          // ignore
        }
        try {
          const line = api.GetLine(modelID, id, false);
          if (line?.Name?.value) name = String(line.Name.value);
          if (line?.GlobalId?.value) globalId = String(line.GlobalId.value);
          if (line?.ObjectType?.value) objectType = String(line.ObjectType.value);
        } catch {
          // ignore
        }
        headers.push([id, type, name, globalId, objectType]);
        if (i % 120 === 0 && now() - lastPause > 24) {
          port.post({
            type: 'progress',
            progress: { percent: 44, stage: t.loading.procElements, detail: `${i.toLocaleString(locale)} / ${wanted.length.toLocaleString(locale)} ${lang === 'hu' ? 'elem' : 'elements'}` },
          });
          if (pause) await pause();
          lastPause = now();
        }
      }
      port.post({ type: 'engineProperties', headers, propertySets });
    }
    api.CloseModel(modelID);
    modelID = -1;
    port.post({ type: 'done' });
  } catch (err) {
    try {
      if (modelID >= 0) api.CloseModel(modelID);
    } catch {
      /* already gone */
    }
    port.post({ type: 'error', reason: 'other', message: err instanceof Error ? err.message : String(err) });
  }
}
