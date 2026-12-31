import * as THREE from 'three';
import type * as WebIFC from 'web-ifc';
import {
  ElementMesh,
  IfcElementRecord,
  IfcPropertySetInfo,
  LoadedIfcModel,
  ModelBatchEntry,
  IfcFileObjects,
} from '../types/bim';
import { getIfcCategoryMeta, MODEL_TINT_PALETTE } from '../utils/ifcCategories';
import { en } from '../i18n/en';
import { hu } from '../i18n/hu';
import { Language } from '../i18n/LanguageContext';
import { yieldNow } from '../utils/yieldNow';
import { BatchGeometryView } from './batchGeometry';
import { installBatchCulling, spatialOrder } from '../utils/batchCulling';
import { createStepIndexer, type StepIndex } from './stepText';
import { createPlacementReader, placementOf } from './ifcPlacement';
import { beyondRecord, readIfcObjects, type IfcObjects } from './ifcObjects';
import { readPredefinedType } from './ifcPredefined';
import { createRoundBodyTest, readElementHeader, readPropertySetsFromText, type TextPropertySets } from './ifcText';
import {
  createIfcApi,
  extractIfc,
  type IfcEngineHeader,
  type IfcExtractMessage,
  type IfcExtractRequest,
  type IfcGeometryChunk,
  type IfcMeta,
  type ParseProgressInfo,
  type ShapeRequest,
} from './ifcExtract';
import type { IfcWorkerInput } from './ifcWorker';

export { buildPropertySetLookup } from './ifcExtract';
export type { ParseProgressInfo } from './ifcExtract';

let ifcApiInstance: WebIFC.IfcAPI | null = null;
let initPromise: Promise<WebIFC.IfcAPI> | null = null;

const yieldToMain = yieldNow;

let wasmPathOverride: string | null = null;
/** Folder of the web-ifc WASM files (ending in a slash); the command line tools (src/cli) point it next to their bundle. */
export function setIfcWasmPath(path: string): void {
  wasmPathOverride = path;
}

function ifcWasmPath(): string {
  return wasmPathOverride ?? (typeof document !== 'undefined' ? new URL('wasm/', document.baseURI).href : 'public/wasm/');
}

/** The engine in the calling thread (command line tools, tests, a browser without workers). */
export async function getIfcApi(): Promise<WebIFC.IfcAPI> {
  if (ifcApiInstance) return ifcApiInstance;
  if (!initPromise) {
    initPromise = createIfcApi(ifcWasmPath()).then((api) => {
      ifcApiInstance = api;
      return api;
    });
  }
  return initPromise;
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

/** How parseIfcFile reaches the engine: a web worker in the browser, the calling thread elsewhere. */
export interface IfcExtractTransport {
  start(
    request: IfcExtractRequest,
    onMessage: (message: IfcExtractMessage) => void
  ): {
    /** The answer to 'geometryDone': the element ids whose names and property sets the engine must read, or null. */
    answer(ids: number[] | null): void;
    stop(): void;
  };
}

/** The engine in the calling thread, working in short slices. */
export const inlineIfcTransport: IfcExtractTransport = {
  start(request, onMessage) {
    let answer!: (ids: number[] | null) => void;
    const answered = new Promise<number[] | null>((resolve) => (answer = resolve));
    let stopped = false;
    void (async () => {
      try {
        const api = await getIfcApi();
        await extractIfc(api, request, {
          post: (message) => {
            if (!stopped) onMessage(message);
          },
          enginePropertiesFor: () => answered,
          pause: yieldToMain,
        });
      } catch (err) {
        if (!stopped) onMessage({ type: 'error', reason: 'other', message: err instanceof Error ? err.message : String(err) });
      } finally {
        // web-ifc's WebAssembly memory only ever grows: after a big file it keeps the peak (a gigabyte for a 300 MB
        // model) for as long as the engine lives. Dropping the engine lets it be freed; the next file starts a fresh one.
        if (request.buffer.byteLength > 48 * 1024 * 1024) {
          ifcApiInstance = null;
          initPromise = null;
        }
      }
    })();
    return {
      answer,
      stop() {
        stopped = true;
        answer(null);
      },
    };
  },
};

/** One worker per file; it is closed when the file is read, which also gives the engine's memory back. */
function workerIfcTransport(): IfcExtractTransport | null {
  if (typeof Worker === 'undefined' || typeof document === 'undefined') return null;
  return {
    start(request, onMessage) {
      let finished = false;
      const worker = new Worker(new URL('./ifcWorker.ts', import.meta.url), { type: 'module' });
      const fail = (message: string) => {
        if (finished) return;
        finished = true;
        worker.terminate();
        onMessage({ type: 'error', reason: 'worker', message });
      };
      worker.onmessage = (ev: MessageEvent<IfcExtractMessage>) => {
        if (finished) return;
        const message = ev.data;
        if (message.type === 'done' || message.type === 'error') {
          finished = true;
          worker.terminate();
        }
        onMessage(message);
      };
      worker.onerror = (e) => fail(e.message || 'IFC worker failed');
      worker.onmessageerror = () => fail('IFC worker message could not be read');
      // the worker gets its own copy: the page keeps the file for the text reader and for saving the model
      const copy = request.buffer.slice();
      const start: IfcWorkerInput = { type: 'start', request: { ...request, buffer: copy } };
      worker.postMessage(start, [copy.buffer]);
      return {
        answer(ids) {
          if (finished) return;
          const reply: IfcWorkerInput = { type: 'engineProperties', ids };
          worker.postMessage(reply);
        },
        stop() {
          finished = true;
          worker.terminate();
        },
      };
    },
  };
}

/** The engine could not be started in a worker at all (blocked by a policy, not supported): the caller reads in its own thread. */
class IfcWorkerUnavailable extends Error {}

/**
 * A worker has to start its own engine first (a few tenths of a second), and a small file never holds the page for
 * long: below this size the file is read in the calling thread.
 */
export const WORKER_MIN_BYTES = 2 * 1024 * 1024;

export interface ParseIfcOptions {
  /** 'worker': a web worker for files of WORKER_MIN_BYTES and more, where there is one (the default). 'inline': the calling thread. Or a transport of your own (tests). */
  transport?: 'worker' | 'inline' | IfcExtractTransport;
}

export async function parseIfcFile(
  buffer: Uint8Array,
  fileName: string,
  modelIndex: number,
  sharedOffset: THREE.Vector3 | null,
  alignToSharedOrigin: boolean,
  onProgress?: (progress: ParseProgressInfo) => void,
  lang: Language = 'en',
  options: ParseIfcOptions = {}
): Promise<ParseIfcResult> {
  const choice = options.transport ?? 'worker';
  if (typeof choice === 'object') return parseIfcThrough(choice, buffer, fileName, modelIndex, sharedOffset, alignToSharedOrigin, onProgress, lang);
  const worker = choice === 'worker' && buffer.byteLength >= WORKER_MIN_BYTES ? workerIfcTransport() : null;
  if (worker) {
    try {
      return await parseIfcThrough(worker, buffer, fileName, modelIndex, sharedOffset, alignToSharedOrigin, onProgress, lang);
    } catch (err) {
      if (!(err instanceof IfcWorkerUnavailable)) throw err;
    }
  }
  return parseIfcThrough(inlineIfcTransport, buffer, fileName, modelIndex, sharedOffset, alignToSharedOrigin, onProgress, lang);
}

/** Reads the shapes of the given elements and nothing else; `take` gets them in blocks. Answers with those that were too big. */
export async function readIfcShapes(buffer: Uint8Array, shapesOf: ShapeRequest, take: (chunk: IfcGeometryChunk) => void): Promise<Set<number>> {
  const through = (transport: IfcExtractTransport) =>
    new Promise<Set<number>>((resolve, reject) => {
      const tooBig = new Set<number>();
      let some = false;
      transport.start({ buffer, lang: 'en', wasmPath: ifcWasmPath(), shapesOf }, (message) => {
        if (message.type === 'geometry') take(message.chunk);
        else if (message.type === 'tooBig') for (const id of message.ids) tooBig.add(id);
        else if (message.type === 'done') resolve(tooBig);
        else if (message.type === 'error') reject(message.reason === 'worker' && !some ? new IfcWorkerUnavailable(message.message) : new Error(message.message));
        some = true;
      });
    });
  const worker = buffer.byteLength >= WORKER_MIN_BYTES ? workerIfcTransport() : null;
  if (worker) {
    try {
      return await through(worker);
    } catch (err) {
      if (!(err instanceof IfcWorkerUnavailable)) throw err;
    }
  }
  return through(inlineIfcTransport);
}

async function parseIfcThrough(
  transport: IfcExtractTransport,
  buffer: Uint8Array,
  fileName: string,
  modelIndex: number,
  sharedOffset: THREE.Vector3 | null,
  alignToSharedOrigin: boolean,
  onProgressRaw: ((progress: ParseProgressInfo) => void) | undefined,
  lang: Language
): Promise<ParseIfcResult> {
  const t = lang === 'hu' ? hu : en;
  const locale = lang === 'hu' ? 'hu-HU' : 'en-US';

  // The engine and the text reader work side by side, so their reports are not in order: the bar never goes back.
  let shownPercent = 0;
  const onProgress = onProgressRaw
    ? (progress: ParseProgressInfo) => {
        if (progress.percent < shownPercent) return;
        shownPercent = progress.percent;
        onProgressRaw(progress);
      }
    : undefined;

  onProgress?.({
    percent: 6,
    stage: t.loading.wasmInit,
    detail: fileName,
  });
  await yieldToMain();

  // ---- what the engine sends ----
  let meta: IfcMeta | null = null;
  let gotAnyMessage = false;
  let geometryDone = false;
  let done = false;
  let failure: Error | null = null;
  let engineHeaders: Map<number, IfcEngineHeader> | null = null;
  let enginePropertySets: Map<number, IfcPropertySetInfo[]> | null = null;
  let wake: (() => void) | null = null;
  const until = async (ready: () => boolean) => {
    while (!ready() && !failure) await new Promise<void>((resolve) => (wake = resolve));
    if (failure) throw failure;
  };

  const geomCachePos = new Map<number, THREE.BufferGeometry>();
  const geomCacheNeg = new Map<number, THREE.BufferGeometry>();
  const pendingElements: PendingRawElement[] = [];
  const rawCenterXs: number[] = [];
  const rawMinYs: number[] = [];
  const rawCenterZs: number[] = [];
  const rawBox = new THREE.Box3();
  let totalTriangles = 0;

  const takeGeometry = (chunk: IfcGeometryChunk) => {
    for (const g of chunk.geometries) {
      const created = new THREE.BufferGeometry();
      created.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
      created.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3));
      created.setIndex(new THREE.BufferAttribute(g.indices, 1));
      created.computeBoundingBox();
      created.computeBoundingSphere();
      geomCachePos.set(g.id, created);
    }
    const count = chunk.ids.length / 2;
    let current: PendingRawElement | null = null;
    for (let i = 0; i < count; i++) {
      const expressID = chunk.ids[i * 2];
      const geomExprId = chunk.ids[i * 2 + 1];
      const baseGeom = geomCachePos.get(geomExprId);
      if (!baseGeom) continue;

      const idxAttr = baseGeom.getIndex();
      totalTriangles += idxAttr
        ? Math.floor(idxAttr.count / 3)
        : Math.floor(baseGeom.getAttribute('position').count / 3);

      const rawMatrix = new THREE.Matrix4().fromArray(chunk.matrices, i * 16);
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

      const hasColor = chunk.hasColor[i] === 1;
      let r = chunk.colors[i * 4];
      let g = chunk.colors[i * 4 + 1];
      let b = chunk.colors[i * 4 + 2];
      const a = chunk.colors[i * 4 + 3];

      if (hasColor && r < 0.08 && g < 0.08 && b < 0.08) {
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

      // the pieces of one element arrive together
      if (!current || current.expressID !== expressID) {
        current = { expressID, placements: [] };
        pendingElements.push(current);
      }
      current.placements.push({
        expressID,
        geometry: geomToUse,
        matrix: positiveMatrix,
        r,
        g,
        b,
        a,
        hasColor,
        isTransparent: hasColor && a < 0.96,
      });
    }
    onProgress?.({
      percent: 46 + Math.round((chunk.doneElements / Math.max(1, chunk.totalElements)) * 10),
      stage: t.loading.extractGeom,
      detail: `${chunk.doneElements.toLocaleString(locale)} / ${chunk.totalElements.toLocaleString(locale)} ${lang === 'hu' ? 'elem' : 'elements'}`,
    });
  };

  const session = transport.start({ buffer, lang, wasmPath: ifcWasmPath() }, (message) => {
    if (failure) return;
    try {
      switch (message.type) {
        case 'meta':
          meta = message.meta;
          break;
        case 'geometry':
          takeGeometry(message.chunk);
          break;
        case 'geometryDone':
          geometryDone = true;
          break;
        case 'engineProperties':
          enginePropertySets = message.propertySets;
          engineHeaders = new Map(message.headers.map((h) => [h[0], h]));
          break;
        case 'progress':
          onProgress?.(message.progress);
          break;
        case 'done':
          done = true;
          break;
        case 'error':
          failure =
            message.reason === 'open'
              ? new Error(`${t.error.openIfcFailed} ${fileName}`)
              : message.reason === 'worker' && !gotAnyMessage
                ? new IfcWorkerUnavailable(message.message)
                : new Error(message.message);
          break;
      }
    } catch (err) {
      failure = err instanceof Error ? err : new Error(String(err));
    }
    gotAnyMessage = true;
    const w = wake;
    wake = null;
    w?.();
  });

  let stepIndex: StepIndex | null = null;
  let psetLookup: Map<number, IfcPropertySetInfo[]> | null = null;
  let linked: TextPropertySets | null = null; // types and materials: from the file text only
  let described: IfcObjects | null = null; // plain attributes, classifications and part relations: the same
  let known: IfcMeta;
  try {
    onProgress?.({
      percent: 14,
      stage: t.loading.wasmOpen,
      detail: `${(buffer.byteLength / (1024 * 1024)).toFixed(1)} MB`,
    });
    await yieldToMain();

    // Property sets and element names come straight from the file text (about ten times faster than a web-ifc line
    // read per property), while the engine works on the shapes. The text index is trusted only when it found exactly
    // the lines web-ifc found.
    let built: StepIndex | null = null;
    try {
      const indexer = createStepIndexer(buffer);
      while (!indexer.advance(8 * 1024 * 1024)) {
        if (failure) throw failure;
        onProgress?.({ percent: 24 + Math.round(indexer.progress() * 4), stage: t.loading.hierarchyRead });
        await yieldToMain();
      }
      built = indexer.finish();
    } catch {
      built = null;
    }
    await until(() => meta !== null);
    known = meta!;
    onProgress?.({
      percent: 24,
      stage: t.loading.hierarchyRead,
    });
    if (built && built.count > 0 && built.count === known.lineCount) stepIndex = built;

    if (stepIndex) {
      try {
        linked = await readPropertySetsFromText(stepIndex, lang, async (fraction) => {
          if (failure) throw failure;
          onProgress?.({ percent: 28 + Math.round(fraction * 16), stage: t.loading.readingProps, detail: `${Math.round(fraction * 100).toLocaleString(locale)} %` });
          await yieldToMain();
        }, known.schema);
        psetLookup = linked.byElement;
        described = await readIfcObjects(stepIndex, async () => {
          if (failure) throw failure;
          await yieldToMain();
        });
      } catch {
        // whatever the text reader tripped over must not stop the file from opening: the engine reads it instead
        stepIndex = null;
        psetLookup = null;
        linked = null;
        described = null;
      }
    }

    onProgress?.({
      percent: 46,
      stage: t.loading.extractGeom,
      detail: t.loading.geomSharing,
    });
    await until(() => geometryDone);
    session.answer(stepIndex ? null : pendingElements.map((e) => e.expressID));
    await until(() => done);
  } catch (err) {
    session.stop();
    throw err;
  }
  if (!psetLookup) psetLookup = enginePropertySets ?? new Map<number, IfcPropertySetInfo[]>();
  const headersFromEngine = engineHeaders as Map<number, IfcEngineHeader> | null;

  const schema = known.schema;
  const georef = known.georef;
  const north = known.north;
  const spatial = known.spatial;
  const lengthUnit = known.lengthUnit;
  const storeys = known.storeys;
  const elementToStorey = new Map<number, { id: number; name: string; elevation: number }>();
  for (let i = 0; i + 1 < known.elementStorey.length; i += 2) {
    const storey = storeys[known.elementStorey[i + 1]];
    if (storey) elementToStorey.set(known.elementStorey[i], storey);
  }

  const modelId = `model_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const tintColor = MODEL_TINT_PALETTE[modelIndex % MODEL_TINT_PALETTE.length];
  const group = new THREE.Group();
  group.name = fileName;
  group.userData = { modelId, fileName };

  const elements = new Map<number, IfcElementRecord>();
  const typeSet = new Set<string>();
  const storeyCounts = new Map<string, { name: string; elevation: number; count: number; placedAt?: number }>();
  const readPlacement = stepIndex ? createPlacementReader(stepIndex) : null;
  for (const st of storeys) {
    const place = readPlacement ? placementOf(stepIndex!, st.id, readPlacement) : null;
    const placedAt = place ? Number((place.elements[14] * (lengthUnit ?? 1)).toPrecision(12)) : undefined; // Z of the file is up
    const twin = storeyCounts.get(st.name);
    // levels with the same name count as one; it has a height only when they agree
    const agreed = placedAt !== undefined && (!twin || (twin.placedAt !== undefined && Math.abs(twin.placedAt - placedAt) < 1e-3));
    storeyCounts.set(st.name, { name: st.name, elevation: st.elevation, count: 0, ...(agreed ? { placedAt } : {}) });
  }

  let hasPredefinedType = false;
  // the engine draws a circle as a polygon of one side less than the setting (9, 13 or 19 sides)
  const isRoundBody = stepIndex ? createRoundBodyTest(stepIndex) : null;
  const roundSides = known.circleSegments - 1;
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
          detail: `${i.toLocaleString(locale)} / ${pendingElements.length.toLocaleString(locale)} ${lang === 'hu' ? 'elem' : 'elements'}`,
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
        header = null; // this element keeps the default name
      }
    }
    if (header) {
      // the entity name in web-ifc's spelling (IfcWall), as the rest of the app knows it
      ifcType = known.typeNames[header.type] || ifcType;
      elemName = header.name;
      globalId = header.globalId;
      objType = header.objectType.toUpperCase();
    } else {
      const h = headersFromEngine?.get(expressID);
      if (h) {
        ifcType = h[1] || ifcType;
        elemName = h[2];
        globalId = h[3];
        objType = h[4].toUpperCase();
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

    let predefinedType: string | undefined;
    try {
      if (stepIndex) predefinedType = readPredefinedType(stepIndex, expressID, schema);
    } catch {
      // an unreadable line: the element has none
    }
    const typeInfo = linked?.typeOf.get(expressID);
    if (predefinedType || typeInfo?.predefinedType) hasPredefinedType = true;
    const materials = linked?.materialsOf.get(expressID);
    const materialDetails = linked?.materialDetailsOf.get(expressID);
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
      ...(typeInfo ? { typeInfo } : {}),
      ...(predefinedType ? { predefinedType } : {}),
      ...(header?.objectType ? { objectType: header.objectType } : {}),
      ...(materials ? { materials } : {}),
      ...(materialDetails ? { materialDetails } : {}),
    };
    try {
      if (isRoundBody?.(expressID)) record.roundSides = roundSides;
    } catch {
      // unreadable shape description: the quantities stay those of the mesh
    }
    elements.set(expressID, record);
  }

  let ifcObjects: IfcFileObjects | undefined;
  if (stepIndex && linked && described) {
    for (const [id, list] of described.ofTypes) {
      const type = linked.types.get(id);
      if (type) type.classifications = list;
    }
    const others = new Map<number, NonNullable<ReturnType<IfcFileObjects['others']['get']>>>();
    const ofElements = new Map<number, NonNullable<ReturnType<IfcFileObjects['ofElements']['get']>>>();
    for (const [id, object] of described.objects) {
      const el = elements.get(id);
      if (el) {
        if (object.objectType) el.objectType = object.objectType; // the shared string
        const more = beyondRecord(object, el);
        if (more) ofElements.set(id, more);
        continue;
      }
      const typeInfo = linked.typeOf.get(id);
      const materials = linked.materialsOf.get(id);
      const materialDetails = linked.materialDetailsOf.get(id);
      const predefinedType = readPredefinedType(stepIndex, id, schema);
      if (predefinedType) hasPredefinedType = true;
      others.set(id, {
        ...object,
        propertySets: linked.byElement.get(id) ?? [],
        ...(typeInfo ? { typeInfo } : {}),
        ...(materials ? { materials } : {}),
        ...(materialDetails ? { materialDetails } : {}),
        ...(predefinedType ? { predefinedType } : {}),
      });
    }
    ifcObjects = { others, ofElements, hasClassifications: described.hasClassifications, hasParts: described.hasParts };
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
    typeStatus: linked ? (linked.typeOf.size > 0 ? 'read' : 'none') : 'unsupported',
    propertyDataStatus: linked ? (linked.hasPropertyData ? 'read' : 'none') : 'unsupported',
    predefinedTypeStatus: linked ? (hasPredefinedType ? 'read' : 'none') : 'unsupported',
    ...(linked && Object.keys(linked.units).length > 0 ? { units: linked.units } : {}),
    ...(ifcObjects ? { ifcObjects } : {}),
    materialStatus: linked ? (linked.materialsOf.size > 0 ? 'read' : 'none') : 'unsupported',
    materialDetailStatus: linked ? (linked.materialDetailsOf.size > 0 ? 'read' : 'none') : 'unsupported',
    georef,
    north,
    spatial,
    lengthUnit,
  };

  return { model, modelOffset: appliedOffset };
}
