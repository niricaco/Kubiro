// Run-time modules: builds the ExtensionHost each module gets, keeps the installed module files and loads them.
// Generic on purpose: nothing here knows what a module does (see ARCHITECTURE.md, "Modules").
import { elementPath, type VisibilityTarget } from '../utils/elementVisibility';
import * as THREE from 'three';
import type { TypeInfo, AuthUser, WorkspaceView, WorkspaceSpec, WorkspaceHandle, CommandInfo, CommandSpec, KubiroScripting, ClashApi, ClashInfo, ElementGeometry, ElementInfo, ElementQuery, ElementSummary, ExtensionHost, ExtensionModule, ModelInfo, ModelSpaces, PanelSpec, Classification, IfcAttributes, MaterialAssignment, MaterialPart, ObjectInfo, ObjectQuery, PartOf, PropertyData, PropertyInfo, SelectionInfo, Vec3, ViewportApi } from './api';
import { KUBIRO_EXTENSION_API_VERSION } from './api';
import { kvStore } from '../utils/kvStore';
import { deliverFile } from '../utils/exportFile';
import { SUPPORTED_NAME_RE } from '../utils/cloudLink';
import { ifcObjectOf } from '../engine/ifcObjects';
import { unitTypeOf } from '../engine/ifcUnits';
import type { ClashRecord, IfcClassificationInfo, IfcElementRecord, IfcMaterialInfo, IfcMaterialPart, IfcObjectData, IfcPropertySetInfo, IfcValueData, LoadedIfcModel } from '../types/bim';

/** What the viewport fills in: the public viewport API, with one shared list of pointer interceptors. */
export type HostViewport = Omit<ViewportApi, 'setPointerInterceptor' | 'setClickInterceptor'> & {
  addPointerInterceptor(fn: (e: PointerEvent) => boolean): () => void;
  addClickInterceptor(fn: (e: PointerEvent) => boolean): () => void;
};

export interface InstalledModule {
  id: string;
  name: string;
  version: string;
  enabled: boolean;
  /** The module's ES module source code. */
  code: string;
  installedAt: number;
}

export interface ActivePanel extends PanelSpec {
  moduleId: string;
  key: string;
}

export interface WorkspaceEntry {
  moduleId: string;
  spec: WorkspaceSpec;
}

const WS_KEY = 'kubiro_workspace';

export interface ModuleStatus {
  id: string;
  name: string;
  version: string;
  enabled: boolean;
  state: 'off' | 'loading' | 'running' | 'error';
  error?: string;
}

export interface HostDeps {
  viewport: () => HostViewport | null;
  models: () => LoadedIfcModel[];
  /** The clash results of the last run, and whether that run stopped at the result limit. */
  clashes?: () => { list: ClashRecord[]; truncated: boolean };
  /** How the last clash run was started, or null before the first run (and after the results were cleared). */
  clashRun?: () => {
    at: string;
    modelIds: string[];
    toleranceMm: number;
    clearanceMm: number;
    /** The run stopped at the result limit: pairs it did not reach were not checked. */
    truncated: boolean;
    tested: (a: { model: LoadedIfcModel; el: IfcElementRecord }, b: { model: LoadedIfcModel; el: IfcElementRecord }) => boolean;
  } | null;
  /** A picture of one clash (the app moves the camera for it and puts everything back). */
  clashSnapshot?: (id: string, opts?: { width?: number; height?: number }) => Promise<Blob | null>;
  language: () => string;
  /** Opens files by address, as `?open=` does (the app decides what may be fetched); resolves when they are loaded. */
  openUrls?: (urls: string[]) => Promise<void>;
  /** Opens one file whose bytes the caller already has. */
  openFile?: (file: File) => Promise<void>;
  /** Shows or hides a model, a type / layer, or elements by name or place in the tree; returns how many elements matched. */
  setVisibility?: (target: VisibilityTarget, visible: boolean) => number;
  /** Applies a module's view request (projection, top view, cut-above plane); filled by the app. */
  setView?: (view: WorkspaceView) => void;
  auth?: { user(): AuthUser | null; onChange(cb: () => void): () => void };
  appVersion: string;
  notify: (message: string, kind: 'info' | 'error') => void;
}

const box = (b: THREE.Box3 | null | undefined): { min: Vec3; max: Vec3 } | null =>
  b && !b.isEmpty() ? { min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] } : null;

type Units = LoadedIfcModel['units'];

/** Raw value of a property with the unit that counts for it. */
function propertyData(data: IfcValueData, units: Units): PropertyData {
  const kind = data.unit || !data.dataType ? null : unitTypeOf(data.dataType);
  const unit = data.unit ?? (kind && units && Object.hasOwn(units, kind) ? units[kind] : undefined);
  return { ...data, ...(unit ? { unit } : {}) };
}

const setInfos = (ps: IfcPropertySetInfo, units: Units): PropertyInfo[] =>
  ps.properties.map((p) => ({ set: ps.name, name: p.name, value: String(p.value), ...(p.data ? { data: propertyData(p.data, units) } : {}) }));


const classificationOf = (c: IfcClassificationInfo): Classification => ({ ...c, ...(c.parentCodes ? { parentCodes: [...c.parentCodes] } : {}) });

/**
 * The copies made for one answer. Objects of a file share most of their types and property sets, so they share the copies too.
 * Never kept for a second answer: each belongs to the module that asked.
 */
interface Copies {
  types: Map<IfcElementRecord['typeInfo'], TypeInfo>;
  sets: Map<IfcPropertySetInfo, PropertyInfo[]>;
  materials: Map<IfcMaterialInfo, MaterialAssignment>;
  materialParts: Map<IfcMaterialPart, MaterialPart>;
}
const newCopies = (): Copies => ({ types: new Map(), sets: new Map(), materials: new Map(), materialParts: new Map() });

const copyOnce = <K, V>(known: Map<K, V>, key: K, make: () => V): V => {
  let copy = known.get(key);
  if (copy === undefined) known.set(key, (copy = make()));
  return copy;
};

const propertyInfos = (sets: IfcElementRecord['propertySets'], units: Units, copies: Copies): PropertyInfo[] =>
  sets.flatMap((ps) => copyOnce(copies.sets, ps, () => setInfos(ps, units)));

const sharedTypeInfo = (type: NonNullable<IfcElementRecord['typeInfo']>, units: Units, copies: Copies): TypeInfo =>
  copyOnce(copies.types, type, () => typeInfoOf(type, units, copies));

const materialDetailsOf = (list: readonly IfcMaterialInfo[], copies: Copies): MaterialAssignment[] =>
  list.map((a) =>
    copyOnce(copies.materials, a, () => ({
      ...a,
      parts: a.parts.map((p) => copyOnce(copies.materialParts, p, () => ({ ...p, ...(p.material ? { material: { ...p.material } } : {}) }))),
    })),
  );

/** The type of an element as modules see it. */
const typeInfoOf = (type: NonNullable<IfcElementRecord['typeInfo']>, units: Units, copies: Copies): TypeInfo => ({
  name: type.name,
  properties: propertyInfos(type.propertySets, units, copies),
  ...(type.predefinedType ? { predefinedType: type.predefinedType } : {}),
  ...(type.elementType ? { elementType: type.elementType } : {}),
  ...(type.classifications ? { classifications: type.classifications.map(classificationOf) } : {}),
});

const predefinedOf = (el: IfcElementRecord) => ({
  ...(el.predefinedType ? { predefinedType: el.predefinedType } : {}),
  ...(el.objectType ? { objectType: el.objectType } : {}),
});

const attributesOf = (o: IfcObjectData): IfcAttributes => ({
  ...(o.globalId ? { GlobalId: o.globalId } : {}),
  ...(o.name ? { Name: o.name } : {}),
  ...(o.description ? { Description: o.description } : {}),
  ...(o.objectType ? { ObjectType: o.objectType } : {}),
  ...(o.longName ? { LongName: o.longName } : {}),
  ...(o.tag ? { Tag: o.tag } : {}),
});

const partOfOf = (m: ObjectSource, list: NonNullable<IfcObjectData['partOf']>): PartOf[] =>
  list.map(({ relation, id }) => {
    const whole = ifcObjectOf(m, id);
    return { relation, id: `${m.id}:${id}`, type: whole?.type ?? '', name: whole?.name ?? '' };
  });

/** An object of an IFC file as modules see it. */
function objectInfo(m: ObjectSource, id: number, want: { properties: boolean; typeInfo: boolean }, copies: Copies): ObjectInfo | null {
  const o = ifcObjectOf(m, id);
  if (!o) return null;
  const el = m.elements.get(id);
  const more = el ?? m.ifcObjects?.others.get(id);
  return {
    id: `${m.id}:${id}`,
    modelId: m.id,
    type: o.type,
    hasShape: !!el,
    attributes: attributesOf(o),
    ...(want.properties ? { properties: propertyInfos(more?.propertySets ?? [], m.units, copies) } : {}),
    ...(want.typeInfo && more?.typeInfo ? { typeInfo: sharedTypeInfo(more.typeInfo, m.units, copies) } : {}),
    ...(more?.materials ? { materials: [...more.materials] } : {}),
    ...(more?.materialDetails ? { materialDetails: materialDetailsOf(more.materialDetails, copies) } : {}),
    ...(more?.predefinedType ? { predefinedType: more.predefinedType } : {}),
    ...(o.classifications ? { classifications: o.classifications.map(classificationOf) } : {}),
    ...(o.partOf ? { partOf: partOfOf(m, o.partOf) } : {}),
  };
}
type ObjectSource = Pick<LoadedIfcModel, 'id' | 'visible' | 'elements' | 'units' | 'ifcObjects'>;

/** The object with this id ("modelId:id") in the open models. */
export function findObject(models: readonly ObjectSource[], id: string): ObjectInfo | null {
  const at = id.lastIndexOf(':');
  const m = models.find((x) => x.id === id.slice(0, at));
  return m ? objectInfo(m, Number(id.slice(at + 1)), { properties: true, typeInfo: true }, newCopies()) : null;
}

/** Ids in the order of the list, by the map they come from (it goes with its model) and the classes asked for. */
const listed = new WeakMap<ReadonlyMap<number, unknown>, Map<string, { size: number; ids: number[] }>>();
const MAX_LISTS = 16;

/** The ids of one kind of object: worked out once, so that a module that asks page by page does not pass over all earlier ones. */
function listedIds(m: ObjectSource, from: ReadonlyMap<number, unknown>, types: string[]): number[] {
  let lists = listed.get(from);
  if (!lists) listed.set(from, (lists = new Map()));
  const key = types.join();
  const known = lists.get(key);
  if (known && known.size === from.size) return known.ids;
  const wanted = types.length > 0 ? new Set(types) : null;
  const ids: number[] = [];
  for (const id of from.keys()) {
    const o = ifcObjectOf(m, id);
    if (o && (!wanted || wanted.has(o.type))) ids.push(id);
  }
  lists.delete(key);
  if (lists.size >= MAX_LISTS) lists.delete(lists.keys().next().value!); // the oldest
  lists.set(key, { size: from.size, ids });
  return ids;
}

export function listObjects(models: readonly ObjectSource[], q: ObjectQuery = {}): ObjectInfo[] {
  const types = [...new Set(q.types?.map((t) => t.toUpperCase()))].sort();
  const limit = q.limit ?? Infinity;
  let skip = q.offset && q.offset > 0 ? Math.floor(q.offset) : 0;
  const want = { properties: !!q.include?.includes('properties'), typeInfo: !q.omit?.includes('typeInfo') };
  const copies = newCopies();
  const out: ObjectInfo[] = [];
  if (!(limit > 0)) return out;
  for (const m of models) {
    if (!m.ifcObjects || (q.modelId && m.id !== q.modelId) || (q.visibleOnly !== false && !m.visible)) continue;
    for (const [hasShape, from] of [[true, m.elements], [false, m.ifcObjects.others]] as const) {
      if (q.hasShape !== undefined && q.hasShape !== hasShape) continue;
      const ids = listedIds(m, from, types);
      for (let i = skip; i < ids.length; i++) {
        out.push(objectInfo(m, ids[i], want, copies)!);
        if (out.length >= limit) return out;
      }
      skip = Math.max(0, skip - ids.length);
    }
  }
  return out;
}

/** The spaces of each model as modules see them; one model after the other, each opens its file again. */
export async function listSpaces(models: readonly LoadedIfcModel[], q: { modelId?: string; shapes?: boolean } = {}): Promise<ModelSpaces[]> {
  const { readIfcSpaces } = await import('../engine/ifcSpaces');
  const out: ModelSpaces[] = [];
  for (const m of models) {
    if (q.modelId ? m.id !== q.modelId : !m.visible) continue;
    const { status, spaces, truncated } = await readIfcSpaces(m, { shapes: q.shapes });
    out.push({
      modelId: m.id,
      status,
      truncated,
      spaces: spaces.map((s) => ({
        id: `${m.id}:${s.id}`,
        name: s.data.longName ?? s.data.name ?? '',
        number: s.data.name ?? '',
        storey: s.storey,
        geometry: s.shape ? { positions: s.shape.positions, index: s.shape.index } : null,
        closed: !!s.shape?.closed,
        ...(s.footprint ? { footprint: s.footprint } : {}),
        ...(s.height !== undefined ? { height: s.height } : {}),
        ...(s.missing ? { missing: s.missing } : {}),
      })),
    });
  }
  return out;
}

/** Attributes, classifications and wholes of an element, as far as asked for. */
function describedInfo(el: IfcElementRecord, m: ObjectSource | undefined, want: { attributes: boolean; classifications: boolean; partOf: boolean }) {
  const o = m && ifcObjectOf(m, el.expressID);
  if (!o) return {};
  return {
    ...(want.attributes ? { attributes: attributesOf(o) } : {}),
    ...(want.classifications && o.classifications ? { classifications: o.classifications.map(classificationOf) } : {}),
    ...(want.partOf && o.partOf ? { partOf: partOfOf(m, o.partOf) } : {}),
  };
}

/** `m`: the model of the element, for what the element does not hold itself (units, and what else its file says of it). */
export function elementInfo(el: IfcElementRecord, m?: ObjectSource): ElementInfo {
  const units = m?.units;
  const copies = newCopies();
  return {
    id: el.id,
    modelId: el.modelId,
    type: el.ifcType,
    name: el.name,
    path: elementPath(el),
    storey: el.storeyName,
    box: box(el.worldBox) ?? { min: [0, 0, 0], max: [0, 0, 0] },
    ...(el.globalId ? { guid: el.globalId } : {}),
    properties: propertyInfos(el.propertySets, units, copies),
    ...(el.typeInfo ? { typeInfo: typeInfoOf(el.typeInfo, units, copies) } : {}),
    ...(el.materials ? { materials: [...el.materials] } : {}),
    ...(el.materialDetails ? { materialDetails: materialDetailsOf(el.materialDetails, copies) } : {}),
    ...predefinedOf(el),
    ...describedInfo(el, m, { attributes: true, classifications: true, partOf: true }),
  };
}

/** A model as modules see it (the box is added by the host from the viewer). */
export function modelInfo(m: Pick<LoadedIfcModel, 'id' | 'fileName' | 'visible' | 'elementCount' | 'storeys' | 'originOffset' | 'lengthUnit' | 'typeStatus' | 'materialStatus' | 'materialDetailStatus' | 'propertyDataStatus' | 'predefinedTypeStatus' | 'units' | 'ifcObjects'> & { schema?: string }): Omit<ModelInfo, 'box'> {
  return {
    id: m.id,
    fileName: m.fileName,
    visible: m.visible,
    elementCount: m.elementCount,
    storeys: m.storeys.map((s) => ({ name: s.name, elevation: s.elevation, ...(s.placedAt !== undefined ? { viewerHeight: s.placedAt + (m.originOffset?.[1] ?? 0) } : {}) })),
    ...(m.lengthUnit ? { lengthUnit: m.lengthUnit } : {}),
    typeStatus: m.typeStatus ?? 'unsupported',
    materialStatus: m.materialStatus ?? 'unsupported',
    materialDetailStatus: m.materialDetailStatus ?? 'unsupported',
    propertyDataStatus: m.propertyDataStatus ?? 'unsupported',
    predefinedTypeStatus: m.predefinedTypeStatus ?? 'unsupported',
    attributeStatus: m.ifcObjects ? 'read' : 'unsupported',
    classificationStatus: !m.ifcObjects ? 'unsupported' : m.ifcObjects.hasClassifications ? 'read' : 'none',
    partOfStatus: !m.ifcObjects ? 'unsupported' : m.ifcObjects.hasParts ? 'read' : 'none',
    ...(m.schema && /^IFC\w+$/i.test(m.schema) ? { ifcSchema: m.schema } : {}),
    ...(m.units ? { units: { ...m.units } } : {}),
    ...(m.originOffset ? { originOffset: [m.originOffset[0], m.originOffset[1], m.originOffset[2]] as Vec3 } : {}),
  };
}

/** A clash result as modules see it: element ids in the form `models.element` takes, no internal numbers. */
export function clashInfo(c: ClashRecord): ClashInfo {
  const v3 = (v: [number, number, number]): Vec3 => [v[0], v[1], v[2]];
  return {
    id: c.id,
    index: c.index,
    severity: String(c.severity),
    status: String(c.status),
    a: { elementId: `${c.modelAId}:${c.elementAExpressID}`, modelId: c.modelAId, modelName: c.modelAName, name: c.elementAName, type: c.elementAType, ...(c.groupAName ? { group: c.groupAName } : {}) },
    b: { elementId: `${c.modelBId}:${c.elementBExpressID}`, modelId: c.modelBId, modelName: c.modelBName, name: c.elementBName, type: c.elementBType, ...(c.groupBName ? { group: c.groupBName } : {}) },
    center: v3(c.intersectionCenter),
    box: { min: v3(c.intersectionMin), max: v3(c.intersectionMax) },
    penetrationMm: c.penetrationMm,
    ...(c.partial ? { partial: true as const } : {}),
    storey: c.storeyName,
  };
}

/** The triangles of an element in viewer space (a copy), or null without surfaces / above `maxTriangles`. */
export function elementGeometry(el: IfcElementRecord, maxTriangles = Infinity): ElementGeometry | null {
  const parts: { pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute; index: THREE.BufferAttribute | null; matrix: THREE.Matrix4 }[] = [];
  let triangles = 0;
  let vertices = 0;
  for (const mesh of el.meshes) {
    const pos = mesh.geometry?.getAttribute('position');
    if (!pos) continue;
    const index = mesh.geometry.getIndex();
    const t = Math.floor((index ? index.count : pos.count) / 3);
    if (t === 0) continue;
    triangles += t;
    vertices += pos.count;
    if (triangles > maxTriangles) return null;
    parts.push({ pos, index, matrix: mesh.matrixWorld });
  }
  if (triangles === 0) return null;
  const positions = new Float32Array(vertices * 3);
  const anyIndexed = parts.some((p) => p.index);
  const index = anyIndexed ? new Uint32Array(triangles * 3) : undefined;
  const v = new THREE.Vector3();
  let vo = 0;
  let io = 0;
  for (const p of parts) {
    for (let i = 0; i < p.pos.count; i++) {
      v.fromBufferAttribute(p.pos, i).applyMatrix4(p.matrix);
      positions[(vo + i) * 3] = v.x;
      positions[(vo + i) * 3 + 1] = v.y;
      positions[(vo + i) * 3 + 2] = v.z;
    }
    if (index) {
      const n = Math.floor((p.index ? p.index.count : p.pos.count) / 3) * 3;
      for (let i = 0; i < n; i++) index[io + i] = vo + (p.index ? p.index.getX(i) : i);
      io += n;
    }
    vo += p.pos.count;
  }
  const out: ElementGeometry = index ? { positions, index } : { positions };
  if (el.roundSides) out.roundSides = el.roundSides;
  return out;
}

/** `models.elements`: elements of the open models (visible ones by default) with type and box, filtered. */
export function listElements(models: LoadedIfcModel[], q: ElementQuery = {}): ElementSummary[] {
  const types = q.types?.length ? new Set(q.types.map((t) => t.toLowerCase())) : null;
  const limit = q.limit && q.limit > 0 ? q.limit : Infinity;
  let skip = q.offset && q.offset > 0 ? Math.floor(q.offset) : 0;
  const qb = q.box;
  const out: ElementSummary[] = [];
  const withType = !!q.include?.includes('typeInfo');
  const withMaterials = !!q.include?.includes('materials');
  const withMaterialDetails = !!q.include?.includes('materialDetails');
  const withProperties = !!q.include?.includes('properties');
  const want = { attributes: !!q.include?.includes('attributes'), classifications: !!q.include?.includes('classifications'), partOf: !!q.include?.includes('partOf') };
  const described = want.attributes || want.classifications || want.partOf;
  const withPredefined = !!q.include?.includes('predefinedType');
  const copies = newCopies();
  for (const m of models) {
    if (q.modelId && m.id !== q.modelId) continue;
    if (q.visibleOnly !== false && !m.visible) continue;
    for (const el of m.elements.values()) {
      if (types && !types.has(el.ifcType.toLowerCase())) continue;
      const b = box(el.worldBox);
      if (qb && (!b || b.max[0] < qb.min[0] || b.min[0] > qb.max[0] || b.max[1] < qb.min[1] || b.min[1] > qb.max[1] || b.max[2] < qb.min[2] || b.min[2] > qb.max[2])) continue;
      if (skip > 0) {
        skip--;
        continue;
      }
      out.push({ id: el.id, modelId: el.modelId, type: el.ifcType, name: el.name, path: elementPath(el), storey: el.storeyName, box: b ?? { min: [0, 0, 0], max: [0, 0, 0] }, ...(el.globalId ? { guid: el.globalId } : {}) });
      const added = out[out.length - 1];
      if (withType && el.typeInfo) added.typeInfo = sharedTypeInfo(el.typeInfo, m.units, copies);
      if (withMaterials && el.materials) added.materials = [...el.materials];
      if (withMaterialDetails && el.materialDetails) added.materialDetails = materialDetailsOf(el.materialDetails, copies);
      if (withPredefined) Object.assign(added, predefinedOf(el));
      if (described) Object.assign(added, describedInfo(el, m, want));
      if (withProperties) added.properties = propertyInfos(el.propertySets, m.units, copies);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

const store = kvStore('kubiro_modules', 'modules');
const dataStore = kvStore('kubiro_module_data', 'data');

/** Reads the manifest of a module source without keeping it running. */
export async function importModule(code: string): Promise<ExtensionModule> {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  try {
    const mod = (await import(/* @vite-ignore */ url)) as Partial<ExtensionModule> & { default?: Partial<ExtensionModule> };
    const m = mod.manifest ? mod : mod.default;
    if (!m || !m.manifest || typeof m.manifest.id !== 'string' || typeof m.activate !== 'function') {
      throw new Error('Not a Kubiro module: it must export `manifest` and `activate`.');
    }
    return m as ExtensionModule;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export class ExtensionManager {
  private panels: ActivePanel[] = [];
  private status = new Map<string, ModuleStatus>();
  private running = new Map<string, () => void>();
  private listeners = new Set<() => void>();
  private modelListeners = new Set<() => void>();
  private selectListeners = new Set<(s: SelectionInfo | null) => void>();
  private lastSelection: SelectionInfo | null = null;
  private clashListeners = new Set<() => void>();
  private panelSeq = 0;
  private commands = new Map<string, CommandSpec>();
  private workspaces = new Map<string, WorkspaceEntry>();
  private workspaceList: WorkspaceEntry[] = [];
  private activeWs: string | null = null;
  private wsListeners = new Set<(id: string | null) => void>();
  /** The workspace that was active when Kubiro was last used: entered again once its module registers it. */
  private pendingRestore: string | null = (() => {
    try {
      return localStorage.getItem(WS_KEY) || null;
    } catch {
      return null;
    }
  })();

  constructor(private deps: HostDeps) {
    this.registerCoreCommands();
  }

  /** Kubiro's own scriptable commands (read-only for now). */
  private registerCoreCommands() {
    const core = this.hostFor('kubiro', []);
    const add = (spec: CommandSpec) => this.commands.set(spec.name, spec);
    add({ name: 'kubiro.models', description: 'List the open models (id, file name, visibility, element count, box, levels, originOffset: viewer = file + originOffset).', run: () => core.models.list() });
    add({
      name: 'kubiro.elements',
      description: 'Elements of the open models without properties: id, modelId, type (IFC class, layer...), name, path (its place in the tree of the file), storey, box. Filter by modelId, types, box {min,max}. All matches, unless limit is given; offset leaves out that many first (to read a big model in parts); include: ["typeInfo", "materials"] adds the type object and the material names where the file has them (typeStatus and materialStatus of kubiro.models tell whether it has any); "properties" adds the properties with their raw values, IFC types and units (propertyDataStatus), "predefinedType" the IFC predefined type and object type (predefinedTypeStatus), "attributes", "classifications" and "partOf" what else the IFC file says of them (attributeStatus, classificationStatus, partOfStatus).',
      params: {
        type: 'object',
        properties: {
          modelId: { type: 'string' },
          types: { type: 'array', items: { type: 'string' } },
          box: { type: 'object', properties: { min: { type: 'array', items: { type: 'number' } }, max: { type: 'array', items: { type: 'number' } } } },
          visibleOnly: { type: 'boolean' },
          limit: { type: 'number' },
          offset: { type: 'number' },
          include: { type: 'array', items: { type: 'string', enum: ['typeInfo', 'materials', 'materialDetails', 'properties', 'predefinedType', 'attributes', 'classifications', 'partOf'] } },
        },
      },
      run: (a) => core.models.elements!(a as ElementQuery),
    });
    add({
      name: 'kubiro.objects',
      description: 'Objects of the open IFC files, also those without a shape (storeys, spaces, groups, assemblies): id, type (IFC class in capitals), hasShape, attributes, type object, materials, classifications, partOf. Filter by modelId, types, hasShape; limit and offset as in kubiro.elements; include: ["properties"] adds the properties, omit: ["typeInfo"] leaves the type object out.',
      params: {
        type: 'object',
        properties: {
          modelId: { type: 'string' },
          types: { type: 'array', items: { type: 'string' } },
          hasShape: { type: 'boolean' },
          visibleOnly: { type: 'boolean' },
          limit: { type: 'number' },
          offset: { type: 'number' },
          include: { type: 'array', items: { type: 'string', enum: ['properties'] } },
          omit: { type: 'array', items: { type: 'string', enum: ['typeInfo'] } },
        },
      },
      run: (a) => core.models.objects!(a as ObjectQuery),
    });
    add({
      name: 'kubiro.spaces',
      description: 'Spaces (rooms) of the open IFC files per model: status, and per space id, name, number, storey, closed boundary as triangles (viewer metres, Y up). They are not drawn and not in kubiro.elements. Reads the file again for every call; shapes: false gives the list without boundaries at once.',
      params: { type: 'object', properties: { modelId: { type: 'string' }, shapes: { type: 'boolean' } } },
      run: (a) => core.models.spaces!(a as { modelId?: string; shapes?: boolean }),
    });
    add({
      name: 'kubiro.element',
      description: 'Properties of one element by id ("modelId:id").',
      params: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      run: (a) => core.models.element(String(a.id)),
    });
    add({ name: 'kubiro.camera', description: 'Current camera position, target and viewing direction (viewer metres, Y up).', run: () => core.viewport.camera() });
    add({
      name: 'kubiro.project',
      description: 'Pixels of a model point inside the viewport (relative to its top-left corner; viewer metres, Y up); null when it is behind the camera.',
      params: { type: 'object', properties: { point: { type: 'array', items: { type: 'number' } } }, required: ['point'] },
      run: (a) => {
        const p = Array.isArray(a.point) && a.point.length === 3 ? ([Number(a.point[0]), Number(a.point[1]), Number(a.point[2])] as [number, number, number]) : null;
        if (!p) throw new Error('kubiro.project needs { point: [x, y, z] }');
        return core.viewport.project(p);
      },
    });
    add({
      name: 'kubiro.focus',
      description: 'Move the camera (all views) to frame a point or a box in viewer metres: { point: [x,y,z] } or { min: [x,y,z], max: [x,y,z] }; keepDirection keeps the viewing direction.',
      params: {
        type: 'object',
        properties: {
          point: { type: 'array', items: { type: 'number' } },
          min: { type: 'array', items: { type: 'number' } },
          max: { type: 'array', items: { type: 'number' } },
          keepDirection: { type: 'boolean' },
        },
      },
      run: (a) => {
        const vec = (v: unknown) => (Array.isArray(v) && v.length === 3 ? ([Number(v[0]), Number(v[1]), Number(v[2])] as [number, number, number]) : null);
        const point = vec(a.point);
        const min = vec(a.min);
        const max = vec(a.max);
        if (!core.viewport.focus) throw new Error('The viewport is not ready');
        if (point) core.viewport.focus({ point }, { keepDirection: a.keepDirection === true });
        else if (min && max) core.viewport.focus({ box: { min, max } }, { keepDirection: a.keepDirection === true });
        else throw new Error('kubiro.focus needs { point: [x,y,z] } or { min: [x,y,z], max: [x,y,z] }');
        return { ok: true };
      },
    });
    add({
      name: 'kubiro.clashes',
      description: "Results of the viewer's last clash run: { clashes: [...], truncated } (elements as modelId:id, viewer metres).",
      run: () => ({ clashes: core.clash?.results() ?? [], truncated: core.clash?.truncated() ?? false }),
    });
    add({
      name: 'kubiro.clashSnapshot',
      description: 'A PNG picture of one clash (see kubiro.clashes for ids), as a data URL: { id, width?, height? } -> { id, width, height, dataUrl }, or null.',
      params: {
        type: 'object',
        properties: { id: { type: 'string' }, width: { type: 'number' }, height: { type: 'number' } },
        required: ['id'],
      },
      run: async (a) => {
        if (!core.clash?.snapshot) throw new Error('Clash pictures are not available');
        const blob = await core.clash.snapshot(String(a.id), {
          ...(typeof a.width === 'number' ? { width: a.width } : {}),
          ...(typeof a.height === 'number' ? { height: a.height } : {}),
        });
        if (!blob) return null;
        const bmp = await createImageBitmap(blob);
        const dataUrl = await new Promise<string>((res, rej) => {
          const r = new FileReader();
          r.onload = () => res(String(r.result));
          r.onerror = () => rej(r.error);
          r.readAsDataURL(blob);
        });
        return { id: String(a.id), width: bmp.width, height: bmp.height, dataUrl };
      },
    });
    add({ name: 'kubiro.selection', description: 'The element the user has selected: { elementId, modelId, modelName, type, name, guid? } or null. The page also gets a "kubiro:select" window event with the same value (null when the selection is cleared).', run: () => core.models.selection?.() ?? null });
    add({
      name: 'kubiro.open',
      description: 'Open files by address (https, or an address on the same site as Kubiro): { urls: ["https://..."] }. Resolves when they are loaded.',
      params: { type: 'object', properties: { urls: { type: 'array', items: { type: 'string' } } }, required: ['urls'] },
      run: async (a) => {
        if (!this.deps.openUrls) throw new Error('Opening by address is not available here');
        const urls = (Array.isArray(a.urls) ? a.urls : []).map(String).filter((u) => /^https?:\/\//i.test(u)).slice(0, 8);
        if (urls.length === 0) throw new Error('urls must hold at least one http(s) address');
        await this.deps.openUrls(urls);
        return { opened: urls.length };
      },
    });
    add({
      name: 'kubiro.openFile',
      description: 'Open a file whose bytes the caller already has: { name: "part.glb", data: ArrayBuffer | Uint8Array }. For a page that fetches the file itself (with its own sign-in) and hands it over.',
      params: { type: 'object', properties: { name: { type: 'string' }, data: { type: 'object' } }, required: ['name', 'data'] },
      run: async (a) => {
        if (!this.deps.openFile) throw new Error('Not available here');
        const name = typeof a.name === 'string' ? a.name.replace(/^.*[\\/]/, '') : '';
        if (!SUPPORTED_NAME_RE.test(name)) throw new Error('name must end in a file type Kubiro opens');
        const d = a.data;
        const bytes = d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : null;
        if (!bytes || bytes.byteLength === 0) throw new Error('data must be an ArrayBuffer or Uint8Array with the file\'s bytes');
        await this.deps.openFile(new File([bytes as BlobPart], name));
        return { opened: name, bytes: bytes.byteLength };
      },
    });
    add({
      name: 'kubiro.setVisible',
      description:
        'Show or hide a model ({ modelId, visible }), every element of one type / layer ({ type } or { layer }), elements by name ({ names: [...] }: these elements and everything below nodes with these names) or by place in the tree ({ path: "Pump/Impeller" }, see path in kubiro.elements). Conditions given together must all hold. Returns { ok, matched }: how many elements matched.',
      params: {
        type: 'object',
        properties: {
          modelId: { type: 'string' },
          type: { type: 'string' },
          layer: { type: 'string' },
          names: { type: 'array', items: { type: 'string' } },
          path: { type: 'string' },
          visible: { type: 'boolean' },
        },
        required: ['visible'],
      },
      run: (a) => {
        if (!this.deps.setVisibility) throw new Error('Not available here');
        if (typeof a.visible !== 'boolean') throw new Error('visible must be true or false');
        // a condition that is given but cannot be used is an error: leaving it out would show or hide more than was asked for
        const text = (key: string): string | undefined => {
          const v = a[key];
          if (v === undefined || v === null) return undefined;
          if (typeof v !== 'string' || v === '') throw new Error(`${key} must be a text`);
          return v;
        };
        const target: VisibilityTarget = {};
        const modelId = text('modelId');
        const type = text('type');
        const layer = text('layer');
        const path = text('path');
        if (type !== undefined && layer !== undefined && type !== layer) throw new Error('type and layer mean the same: give one of them');
        if (path !== undefined && /^\/*$/.test(path)) throw new Error('path must name a node');
        if (a.names !== undefined && a.names !== null) {
          if (!Array.isArray(a.names) || a.names.length === 0 || !a.names.every((n) => typeof n === 'string' && n !== '')) throw new Error('names must be a list of texts');
          target.names = a.names as string[];
        }
        if (modelId !== undefined) target.modelId = modelId;
        if ((type ?? layer) !== undefined) target.type = type ?? layer;
        if (path !== undefined) target.path = path;
        if (Object.keys(target).length === 0) throw new Error('give a modelId or a type, layer, names or path');
        const matched = this.deps.setVisibility(target, a.visible);
        return { ok: matched > 0, matched };
      },
    });
    add({
      name: 'kubiro.setCamera',
      description: 'Put the camera at position looking at target (viewer metres, Y up): { position: [x,y,z], target: [x,y,z] }.',
      params: {
        type: 'object',
        properties: { position: { type: 'array', items: { type: 'number' } }, target: { type: 'array', items: { type: 'number' } } },
        required: ['position', 'target'],
      },
      run: (a) => {
        if (!core.viewport.setCamera) throw new Error('The viewport is not ready');
        core.viewport.setCamera({ position: a.position as [number, number, number], target: a.target as [number, number, number] });
        return { ok: true };
      },
    });
    add({
      name: 'kubiro.pick',
      description: 'Model point, face normal and element under a screen position (client pixels).',
      params: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, snap: { type: 'boolean' } }, required: ['x', 'y'] },
      run: (a) => core.viewport.pick(Number(a.x), Number(a.y), { snap: a.snap !== false }),
    });
    add({
      name: 'kubiro.workspaces',
      description: 'Registered workspaces (id, title, module) and the active one.',
      run: () => ({ active: this.activeWs, workspaces: this.workspaceList.map((w) => ({ id: w.spec.id, title: w.spec.title, module: w.moduleId })) }),
    });
    add({
      name: 'kubiro.workspace',
      description: 'Enter a workspace by id, or leave to the plain viewer with id null.',
      params: { type: 'object', properties: { id: { type: ['string', 'null'] } }, required: ['id'] },
      run: (a) => {
        const id = a.id === null || a.id === undefined || a.id === '' ? null : String(a.id);
        if (!this.setWorkspace(id)) throw new Error(`Unknown workspace "${id}". kubiro.workspaces lists them.`);
        return this.activeWs;
      },
    });
    add({ name: 'kubiro.modules', description: 'Installed modules and their state.', run: () => this.getStatus() });
  }

  listCommands(): CommandInfo[] {
    return [...this.commands.values()].map(({ name, description, params }) => ({ name, description, ...(params ? { params } : {}) }));
  }

  async runCommand(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const c = this.commands.get(name);
    if (!c) throw new Error(`Unknown command "${name}". window.kubiro.commands() lists them.`);
    return await c.run(args ?? {});
  }

  /** The object put on window.kubiro. */
  scripting(): KubiroScripting {
    return {
      appVersion: this.deps.appVersion,
      apiVersion: KUBIRO_EXTENSION_API_VERSION,
      commands: () => this.listCommands(),
      run: (name, args) => this.runCommand(name, args),
    };
  }

  getWorkspaces(): WorkspaceEntry[] {
    return this.workspaceList;
  }
  getActiveWorkspace(): string | null {
    return this.activeWs;
  }
  /** Enters a workspace (null = the plain viewer). `remember` false is for automatic leaves (module stopped). */
  setWorkspace(id: string | null, remember = true): boolean {
    if (id !== null && !this.workspaces.has(id)) return false;
    if (remember) {
      this.pendingRestore = null;
      try {
        if (id) localStorage.setItem(WS_KEY, id);
        else localStorage.removeItem(WS_KEY);
      } catch {
        // not remembered
      }
    }
    if (this.activeWs === id) return true;
    this.activeWs = id;
    this.emit();
    for (const cb of [...this.wsListeners]) {
      try {
        cb(id);
      } catch (e) {
        console.warn('[modules] workspace listener failed', e);
      }
    }
    return true;
  }
  private registerWorkspace(moduleId: string, spec: WorkspaceSpec): WorkspaceHandle {
    const entry: WorkspaceEntry = { moduleId, spec };
    this.workspaces.set(spec.id, entry);
    this.workspaceList = [...this.workspaces.values()];
    this.emit();
    if (this.pendingRestore === spec.id) {
      this.pendingRestore = null;
      this.setWorkspace(spec.id, false);
    }
    const remove = () => {
      if (this.workspaces.get(spec.id) !== entry) return;
      this.workspaces.delete(spec.id);
      this.workspaceList = [...this.workspaces.values()];
      if (this.activeWs === spec.id) this.setWorkspace(null, false);
      else this.emit();
    };
    return {
      enter: () => {
        if (this.workspaces.get(spec.id) === entry) this.setWorkspace(spec.id);
      },
      leave: () => {
        if (this.activeWs === spec.id) this.setWorkspace(null);
      },
      remove,
    };
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  private statusList: ModuleStatus[] = [];
  private emit() {
    // a fresh array only when something changed (useSyncExternalStore needs stable snapshots)
    this.statusList = [...this.status.values()];
    for (const cb of this.listeners) cb();
  }
  getPanels(): ActivePanel[] {
    return this.panels;
  }
  getStatus(): ModuleStatus[] {
    return this.statusList;
  }
  /** Call when a clash run finishes or a clash status changes. */
  clashesChanged() {
    for (const cb of this.clashListeners) cb();
  }
  /** For the page's own code (not a module): called when the selection changes. Returns an unsubscribe function. */
  onSelectionChanged(cb: (s: SelectionInfo | null) => void): () => void {
    this.selectListeners.add(cb);
    return () => this.selectListeners.delete(cb);
  }

  /** For the page's own code (not a module): called when models are opened, closed or shown or hidden. */
  onModelsChanged(cb: () => void): () => void {
    this.modelListeners.add(cb);
    return () => this.modelListeners.delete(cb);
  }

  /** Call when the selected element changes (null: nothing selected). Modules and the page next to Kubiro hear it. */
  selectionChanged(sel: SelectionInfo | null) {
    const same = (a: SelectionInfo | null, b: SelectionInfo | null) => (a === null || b === null ? a === b : a.elementId === b.elementId);
    if (same(this.lastSelection, sel)) return;
    this.lastSelection = sel;
    for (const cb of [...this.selectListeners]) {
      try {
        cb(sel);
      } catch {
        // a module's mistake must not stop the others
      }
    }
    if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') window.dispatchEvent(new CustomEvent('kubiro:select', { detail: sel }));
  }

  /** Call when models are opened, closed or shown/hidden. */
  modelsChanged() {
    for (const cb of this.modelListeners) cb();
  }

  async installed(): Promise<InstalledModule[]> {
    try {
      return (await store.all<InstalledModule>()).map((e) => e.value);
    } catch {
      return [];
    }
  }

  /** Installs (or updates) a module from its source code and starts it. */
  async install(code: string): Promise<InstalledModule> {
    const mod = await importModule(code);
    const m = mod.manifest;
    if ((m.apiVersion ?? 1) > KUBIRO_EXTENSION_API_VERSION) {
      throw new Error(`${m.name} needs a newer Kubiro (module API ${m.apiVersion}, this Kubiro has ${KUBIRO_EXTENSION_API_VERSION}).`);
    }
    const rec: InstalledModule = { id: m.id, name: m.name, version: m.version, enabled: true, code, installedAt: Date.now() };
    await store.put(m.id, rec);
    this.stop(m.id);
    await this.start(rec, mod);
    return rec;
  }

  /**
   * Starts modules that the site serving Kubiro lists at build time (same site only). They are not stored and cannot be
   * removed here; a module that fails is reported like any other.
   */
  async startBuiltin(urls: string[]) {
    for (const url of urls) {
      try {
        const res = await fetch(url, { credentials: 'same-origin' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const code = await res.text();
        const mod = await importModule(code);
        const m = mod.manifest;
        if ((m.apiVersion ?? 1) > KUBIRO_EXTENSION_API_VERSION) throw new Error(`${m.name} needs a newer Kubiro`);
        this.stop(m.id);
        await this.start({ id: m.id, name: m.name, version: m.version, enabled: true, code, installedAt: 0 }, mod);
      } catch (e) {
        console.warn('[modules] built-in module failed', url, e);
      }
    }
  }

  async remove(id: string) {
    this.stop(id);
    this.status.delete(id);
    await store.del(id);
    this.emit();
  }

  async setEnabled(id: string, enabled: boolean) {
    const rec = await store.get<InstalledModule>(id);
    if (!rec) return;
    rec.enabled = enabled;
    await store.put(id, rec);
    if (enabled) await this.start(rec);
    else {
      this.stop(id);
      this.status.set(id, { id, name: rec.name, version: rec.version, enabled: false, state: 'off' });
      this.emit();
    }
  }

  /** Starts every enabled installed module (once, at app start). */
  async startAll() {
    for (const rec of await this.installed()) {
      if (rec.enabled) await this.start(rec);
      else this.status.set(rec.id, { id: rec.id, name: rec.name, version: rec.version, enabled: false, state: 'off' });
    }
    this.emit();
  }

  private stop(id: string) {
    const dispose = this.running.get(id);
    this.running.delete(id);
    try {
      dispose?.();
    } catch (e) {
      console.warn('[modules] deactivate failed', id, e);
    }
    this.panels = this.panels.filter((p) => p.moduleId !== id);
    for (const [wid, w] of [...this.workspaces]) {
      if (w.moduleId !== id) continue;
      this.workspaces.delete(wid);
      this.workspaceList = [...this.workspaces.values()];
      if (this.activeWs === wid) this.setWorkspace(null, false);
    }
    this.emit();
  }

  private async start(rec: InstalledModule, loaded?: ExtensionModule) {
    if (this.running.has(rec.id)) return;
    this.status.set(rec.id, { id: rec.id, name: rec.name, version: rec.version, enabled: true, state: 'loading' });
    this.emit();
    const cleanups: (() => void)[] = [];
    try {
      const mod = loaded ?? (await importModule(rec.code));
      const ret = await mod.activate(this.hostFor(rec.id, cleanups));
      if (typeof ret === 'function') cleanups.push(ret);
      this.running.set(rec.id, () => {
        for (const c of cleanups.reverse()) c();
      });
      this.status.set(rec.id, { id: rec.id, name: rec.name, version: rec.version, enabled: true, state: 'running' });
    } catch (e) {
      for (const c of cleanups.reverse()) {
        try {
          c();
        } catch {
          /* ignore */
        }
      }
      const msg = e instanceof Error ? e.message : String(e);
      console.error('[modules] start failed', rec.id, e);
      this.status.set(rec.id, { id: rec.id, name: rec.name, version: rec.version, enabled: true, state: 'error', error: msg });
    }
    this.emit();
  }

  private hostFor(moduleId: string, cleanups: (() => void)[]): ExtensionHost {
    const d = this.deps;
    const track = (fn: () => void) => {
      let done = false;
      const once = () => {
        if (done) return;
        done = true;
        fn();
      };
      cleanups.push(once);
      return once;
    };
    let interceptor: (() => void) | null = null;
    let clickInterceptor: (() => void) | null = null;
    const vp = () => d.viewport();
    const viewport: ViewportApi = {
      pick: (x, y, o) => vp()?.pick(x, y, o) ?? null,
      project: (p) => vp()?.project(p) ?? null,
      ray: (x, y) => vp()?.ray(x, y) ?? null,
      raycast: (o, d, m) => vp()?.raycast?.(o, d, m) ?? null,
      addObject: (obj) => {
        const v = vp();
        if (!v) throw new Error('The viewport is not ready');
        return track(v.addObject(obj));
      },
      requestRender: () => vp()?.requestRender(),
      canvas: () => vp()?.canvas() ?? null,
      setPointerInterceptor: (fn) => {
        interceptor?.();
        interceptor = null;
        const v = vp();
        if (fn && v) interceptor = track(v.addPointerInterceptor(fn));
      },
      setClickInterceptor: (fn) => {
        clickInterceptor?.();
        clickInterceptor = null;
        const v = vp();
        if (fn && v) clickInterceptor = track(v.addClickInterceptor(fn));
      },
      release: () => vp()?.release(),
      onFrame: (cb) => {
        const v = vp();
        return v ? track(v.onFrame(cb)) : () => {};
      },
      onPointerMove: (cb) => {
        const v = vp();
        return v ? track(v.onPointerMove?.(cb) ?? (() => {})) : () => {};
      },
      camera: () => vp()?.camera() ?? null,
      focus: (target, opts) => vp()?.focus?.(target, opts),
      setCamera: (view) => vp()?.setCamera?.(view),
      setView: (v) => d.setView?.(v),
    };
    const ns = `${moduleId}:`;
    return {
      apiVersion: KUBIRO_EXTENSION_API_VERSION,
      appVersion: d.appVersion,
      get language() {
        return d.language();
      },
      three: THREE,
      viewport,
      models: {
        list: (): ModelInfo[] => d.models().map((m) => ({ ...modelInfo(m), box: box(m.worldBox) })),
        element: (id) => {
          const [modelId, rest] = [id.slice(0, id.lastIndexOf(':')), id.slice(id.lastIndexOf(':') + 1)];
          const m = d.models().find((x) => x.id === modelId);
          const el = m?.elements.get(Number(rest)) ?? (m?.pickEntity ? m.pickEntity(Number(rest)) : null);
          return el ? elementInfo(el, m) : null;
        },
        elements: (q = {}) => listElements(d.models(), q),
        objects: (q = {}) => listObjects(d.models(), q),
        object: (id) => findObject(d.models(), id),
        spaces: (q = {}) => listSpaces(d.models(), q),
        geometry: (id, opts) => {
          const modelId = id.slice(0, id.lastIndexOf(':'));
          const m = d.models().find((x) => x.id === modelId);
          const el = m?.elements.get(Number(id.slice(id.lastIndexOf(':') + 1)));
          const max = opts?.maxTriangles;
          return el ? elementGeometry(el, typeof max === 'number' && max >= 0 ? max : Infinity) : null;
        },
        selection: () => this.lastSelection,
        onSelect: (cb) => {
          this.selectListeners.add(cb);
          return track(() => this.selectListeners.delete(cb));
        },
        onChange: (cb) => {
          this.modelListeners.add(cb);
          return track(() => this.modelListeners.delete(cb));
        },
      },
      ...(d.clashes
        ? {
            clash: {
              results: () => d.clashes!().list.map(clashInfo),
              truncated: () => d.clashes!().truncated,
              ...(d.clashRun
                ? {
                    lastRun: () => {
                      const r = d.clashRun!();
                      return r ? { at: r.at, modelIds: [...r.modelIds], toleranceMm: r.toleranceMm, clearanceMm: r.clearanceMm, truncated: r.truncated } : null;
                    },
                    tested: (idA: string, idB: string) => {
                      const r = d.clashRun!();
                      if (!r || typeof idA !== 'string' || typeof idB !== 'string') return false;
                      const find = (id: string) => {
                        const cut = id.lastIndexOf(':');
                        const model = d.models().find((x) => x.id === id.slice(0, cut));
                        const el = model?.elements.get(Number(id.slice(cut + 1)));
                        return model && el ? { model, el } : null;
                      };
                      const a = find(idA);
                      const b = find(idB);
                      if (!a || !b || !r.tested(a, b)) return false;
                      // a run that stopped at the result limit checked only the pairs it reported
                      if (r.truncated) return d.clashes!().list.some((c) => (c.modelAId === a.model.id && c.elementAExpressID === a.el.expressID && c.modelBId === b.model.id && c.elementBExpressID === b.el.expressID) || (c.modelAId === b.model.id && c.elementAExpressID === b.el.expressID && c.modelBId === a.model.id && c.elementBExpressID === a.el.expressID));
                      return true;
                    },
                  }
                : {}),
              ...(d.clashSnapshot
                ? {
                    snapshot: async (id: string, opts?: { width?: number; height?: number }) => {
                      const ok = (n: unknown) => n === undefined || (typeof n === 'number' && Number.isFinite(n) && n >= 1);
                      if (typeof id !== 'string' || (opts !== undefined && (!opts || typeof opts !== 'object' || !ok(opts.width) || !ok(opts.height)))) return null;
                      return d.clashSnapshot!(id, opts);
                    },
                  }
                : {}),
              onChange: (cb: () => void) => {
                this.clashListeners.add(cb);
                return track(() => this.clashListeners.delete(cb));
              },
            } satisfies ClashApi,
          }
        : {}),
      auth: {
        user: () => d.auth?.user() ?? null,
        onChange: (cb) => track(d.auth?.onChange(cb) ?? (() => {})),
      },
      ui: {
        addPanel: (spec) => {
          const p: ActivePanel = { ...spec, moduleId, key: `${moduleId}/${spec.id}/${++this.panelSeq}` };
          this.panels = [...this.panels, p];
          this.emit();
          return track(() => {
            this.panels = this.panels.filter((x) => x !== p);
            this.emit();
          });
        },
        addWorkspace: (spec) => {
          const h = this.registerWorkspace(moduleId, spec);
          track(h.remove);
          return h;
        },
        onWorkspaceChange: (cb) => {
          this.wsListeners.add(cb);
          return track(() => this.wsListeners.delete(cb));
        },
        activeWorkspace: () => this.activeWs,
        addKeyHandler: (fn) => {
          const h = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement | null;
            const tag = (t?.tagName || '').toLowerCase();
            if (tag === 'input' || tag === 'textarea' || tag === 'select' || t?.isContentEditable) return;
            if (fn(e)) {
              e.preventDefault();
              e.stopImmediatePropagation();
            }
          };
          // capture on window runs before Kubiro's own (bubbling) shortcut handlers
          window.addEventListener('keydown', h, { capture: true });
          return track(() => window.removeEventListener('keydown', h, { capture: true }));
        },
        notify: (msg, kind = 'info') => d.notify(msg, kind),
        saveFile: (name, data, mime) => {
          const blob = typeof data === 'string' ? new Blob([data], { type: mime ?? 'text/plain' }) : data;
          void deliverFile(blob, name, moduleId);
        },
      },
      commands: {
        register: (spec) => {
          if (!spec.name.startsWith(`${moduleId}.`)) throw new Error(`Command names of this module must start with "${moduleId}."`);
          this.commands.set(spec.name, spec);
          return track(() => {
            if (this.commands.get(spec.name) === spec) this.commands.delete(spec.name);
          });
        },
        run: (name, args) => this.runCommand(name, args),
        list: () => this.listCommands(),
      },
      storage: {
        get: (key) => dataStore.get(`${ns}${key}`),
        set: (key, value) => dataStore.put(`${ns}${key}`, value),
        del: (key) => dataStore.del(`${ns}${key}`),
      },
    };
  }
}
