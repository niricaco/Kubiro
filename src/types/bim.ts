import * as THREE from 'three';

export type NavMode = 'orbit' | 'walk';
export type ActiveTool = 'select' | 'measure';
export type UnitSystem = 'm' | 'cm' | 'mm' | 'ft' | 'in';
export type CameraPreset = 'iso' | 'top' | 'front' | 'right' | 'fit';
export type InspectorTab = 'models' | 'layers' | 'clash' | 'measure' | 'views' | 'issues' | 'search' | 'tree';
export type SectionAxis = 'y' | 'x' | 'z';

export interface SectionPlaneState {
  enabled: boolean;
  position: number;
  flip: boolean;
}

export type SectionPlanesState = Record<SectionAxis, SectionPlaneState>;

/** Six-sided section box: everything outside [min, max] (world metres, [x, y, z]) is clipped. */
export interface SectionBoxState {
  enabled: boolean;
  min: [number, number, number];
  max: [number, number, number];
}

export interface IfcPropertyItem {
  name: string;
  value: string;
  /** Value has a counterpart in the left sidebar: clicking it opens and flashes that entry. */
  link?: 'type' | 'model' | 'storey';
  /** IFC only: the value as the file has it, unrounded, with its type and the unit it names for itself. */
  data?: IfcValueData;
}

/** A unit: value in SI units (metres, kilograms, seconds ...) = value * factor + offset. */
export interface IfcUnitInfo {
  /** Kind of the unit as IFC names it: LENGTHUNIT, AREAUNIT, THERMALTRANSMITTANCEUNIT ... */
  type: string;
  /** Name in the file: "MILLI METRE", "SQUARE_METRE", "inch" ... */
  name: string;
  /** Left out when the file does not say how to convert it. */
  factor?: number;
  /** Only for scales with another zero (degrees Celsius: 273.15). */
  offset?: number;
}

export interface IfcClassificationInfo {
  /** Name of the classification (Uniclass ...); empty when the file does not say. */
  system: string;
  code?: string;
  name?: string;
  /** Codes of the references above this one, the nearest first. */
  parentCodes?: string[];
}

/** A layer, profile or constituent of a set, or just a material; a text is left out where the file gives none ($), and '' where it gives an empty one. */
export interface IfcMaterialPart {
  name?: string;
  category?: string;
  material?: { name?: string; category?: string };
}

/** One material assignment of an object. */
export interface IfcMaterialInfo {
  /** 'material': one material by itself; 'list': materials without more; the others are sets with parts of that kind. */
  kind: 'material' | 'list' | 'layers' | 'profiles' | 'constituents';
  /** Name of the set. */
  name?: string;
  parts: readonly IfcMaterialPart[];
}

/** How an object is a part of another one: of an assembly, a group, a storey or space; an opening of its wall, a door of its opening. */
export type IfcPartRelation = 'aggregates' | 'nests' | 'group' | 'container' | 'voids' | 'fills';

export interface IfcPartOf {
  relation: IfcPartRelation;
  /** Express id of the whole. */
  id: number;
}

/** An object as the IFC file describes it; a field is left out where the file leaves it empty. */
export interface IfcObjectData {
  /** Class in capitals (IFCWALL). */
  type: string;
  globalId: string;
  name?: string;
  description?: string;
  objectType?: string;
  longName?: string;
  tag?: string;
  classifications?: readonly IfcClassificationInfo[];
  partOf?: readonly IfcPartOf[];
}

/** Everything an IFC file says of its objects that the viewer itself does not need: for modules, see src/extensions. */
export interface IfcFileObjects {
  /** Objects without a shape by express id. */
  others: ReadonlyMap<number, IfcObjectData & { propertySets: IfcPropertySetInfo[]; typeInfo?: IfcTypeInfo; materials?: readonly string[]; materialDetails?: readonly IfcMaterialInfo[]; predefinedType?: string }>;
  /**
   * Elements of the viewer: only what their record does not already hold, and only for those that have something more. A `type`,
   * `name` or `globalId` here is the one of the file where the record has another (an empty name, a class shown as another).
   */
  ofElements: ReadonlyMap<number, Partial<IfcObjectData>>;
  hasClassifications: boolean;
  hasParts: boolean;
}

export type IfcScalar = string | number | boolean | null;

export interface IfcValueData {
  /** One value, a list, the chosen entries of an enumeration, a range, or a quantity. */
  kind: 'single' | 'list' | 'enumerated' | 'bounded' | 'quantity';
  /** IFC type of the value in capitals (IFCLABEL, IFCLENGTHMEASURE ...); left out when the file gives none or several. */
  dataType?: string;
  value: IfcScalar | IfcScalar[] | { lower: IfcScalar; upper: IfcScalar; setPoint: IfcScalar };
  /** The unit the property names for itself; without it the unit of the project counts. */
  unit?: IfcUnitInfo;
}

export interface IfcPropertySetInfo {
  name: string;
  properties: IfcPropertyItem[];
}

export interface ElementRenderInstance {
  batch: THREE.BatchedMesh;
  instanceId: number;
  baseColorHex: number;
  /** True when the source file defines an explicit colour for this geometry. */
  hasOwnColor: boolean;
}

/**
 * What the CPU-side code may ask of a piece's geometry: positions (and normals), the triangle index and the box.
 * A THREE.BufferGeometry fits; after loading, pieces drawn by a BatchedMesh are views into its buffers
 * (engine/batchGeometry.ts), so the vertex data is held once.
 */
export interface ElementGeometry {
  getAttribute(name: string): THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
  getIndex(): THREE.BufferAttribute | null;
  readonly boundingBox: THREE.Box3 | null;
  dispose(): void;
}

/**
 * One piece of an element's shape for the work done on the CPU (edges, clash test, quantities, export, outline):
 * a geometry and where it stands in the world. A full THREE.Mesh fits, but the loaders store just these two
 * fields: a Mesh object per piece costs several kilobytes, hundreds of megabytes on a model of 100,000 elements.
 */
export interface ElementMesh {
  geometry: ElementGeometry;
  matrixWorld: THREE.Matrix4;
}

/** A type object of the file (IfcWallType, IfcDoorStyle ...). */
export interface IfcTypeInfo {
  name: string;
  propertySets: IfcPropertySetInfo[];
  predefinedType?: string;
  /** What a USERDEFINED predefined type stands for. */
  elementType?: string;
  classifications?: readonly IfcClassificationInfo[];
}

/** 'read': the file links such data to elements; 'none': it was looked for and there is none; 'unsupported': not looked for. */
export type LinkedDataStatus = 'read' | 'none' | 'unsupported';

export interface IfcElementRecord {
  id: string; // `${modelId}:${expressID}`
  modelId: string;
  expressID: number;
  ifcType: string;
  name: string;
  /** Names of the nodes or assemblies above the element, outermost first, when the file has such a tree. */
  parents?: readonly string[];
  /** The element's name exactly as the file has it, when `name` differs (loaders replace spaces and dots). */
  sourceName?: string;
  globalId: string;
  storeyId: number | null;
  storeyName: string;
  meshes: ElementMesh[];
  renderInstances: ElementRenderInstance[];
  worldBox: THREE.Box3;
  propertySets: IfcPropertySetInfo[];
  /** The type object the element is linked to (IfcRelDefinesByType), shared by all elements of that type. */
  typeInfo?: IfcTypeInfo;
  /** Names of the materials assigned to the element or to its type, in the order of the file. */
  materials?: readonly string[];
  /** IFC: the same assignments with their sets, layers, profiles and constituents. */
  materialDetails?: readonly IfcMaterialInfo[];
  /**
   * Set when every solid of the element is a circle swept along a line (round column, pipe, tube, bar) that the
   * loader had to draw as a regular polygon of this many sides. The mesh is then smaller than the part by a known
   * factor, which the quantities make up for (see utils/quantityExport).
   */
  roundSides?: number;
  /** IFC: the PredefinedType of the element itself (SOLIDWALL, USERDEFINED ...), not that of its type object. */
  predefinedType?: string;
  /** IFC: ObjectType as the file has it; says what a USERDEFINED predefined type stands for. */
  objectType?: string;
  /**
   * The file keeps this element hidden (its loader sets it). It is hidden when the model is opened, and as long as it
   * is hidden it does not count in clash detection, quantities, search and module lists (see utils/hiddenInFile).
   */
  hiddenInFile?: true;
  /** Drawing entities (DWG/DXF): the picked entity's outline, drawn as the selection highlight. */
  cadHighlight?: { positions: Float32Array; unit: number; offset: THREE.Vector3 };
}

export interface IfcLayerSummary {
  ifcType: string;
  label: string;
  count: number;
  visible: boolean;
}

export interface IfcStoreySummary {
  id: string;
  name: string;
  elevation: number;
  count: number;
  visible: boolean;
}

export interface ModelBatchEntry {
  mesh: THREE.BatchedMesh;
  isTransparent: boolean;
  instanceToExpressId: Map<number, number>;
}

/** A group of objects lying far away from the main drawing (e.g. a stray point of a CAD file). */
export interface StrayGroup {
  id: string;
  /** Box in world space. */
  box: THREE.Box3;
  /** Number of stray vertices. */
  count: number;
  /** Names of the CAD layers involved (first few). */
  layers: string[];
}

export type PointColorMode = 'rgb' | 'intensity' | 'elevation' | 'class';

export interface PointCloudInfo {
  mode: PointColorMode;
  /** Point size in screen pixels. */
  size: number;
  has: { rgb: boolean; intensity: boolean; classification: boolean };
  /** Points drawn and points in the file (they differ when a huge file is thinned out while loading). */
  count: number;
  total: number;
  setStyle: (patch: { mode?: PointColorMode; size?: number }) => void;
}

/** IFC4 IfcMapConversion (+ IfcProjectedCRS): how file coordinates map to a projected coordinate system. */
export interface GeoReference {
  crs?: string;
  eastings: number;
  northings: number;
  height: number;
  scale: number;
  /** Rotation of the local X axis against grid east, radians. */
  rotation: number;
}

/** IFC spatial structure above the storeys (Project > Site > Building). */
export interface SpatialStructure {
  project: string;
  /** Storey name -> [site name, building name] (either may be empty when the file has no such level). */
  levelPath: Record<string, [string, string]>;
}

export interface LoadedIfcModel {
  /** Set when the browser gave a Windows short name and the display name comes from the document title. */
  shortName?: string;
  spatial?: SpatialStructure;
  /** Translation the viewer applied to the file coordinates (so file = viewer - originOffset). */
  originOffset?: [number, number, number];
  /** Metres per length unit of the file, when the format states one (IFC project units, a drawing's $INSUNITS, glTF = 1). */
  lengthUnit?: number;
  georef?: GeoReference;
  /** Direction of true / map north in the file's XY plane (x east, y north of the local frame); set when the file says so. */
  north?: [number, number];
  id: string;
  fileName: string;
  fileSize: number;
  schema: string;
  visible: boolean;
  opacity: number;
  /** Shown flattened as a plan (height squashed); see utils/flatten. */
  flat?: boolean;
  tintColor: string;
  useTintColor: boolean;
  elementCount: number;
  triangleCount: number;
  group: THREE.Group;
  worldBox: THREE.Box3;
  batches: ModelBatchEntry[];
  elements: Map<number, IfcElementRecord>;
  types: string[];
  /** Far-away object groups found in a CAD drawing (marked in red in the viewport). */
  strayGroups?: StrayGroup[];
  /** Structure report of a CAD drawing (counts and extents only), copied from the Models tab for bug reports. */
  diagnostics?: (includeNames: boolean) => unknown;
  /** Drawings (DWG/DXF): builds the shared element record for one drawing entity (picking). */
  pickEntity?: (ent: number) => IfcElementRecord | null;
  /** Point clouds (LAS/LAZ/XYZ/PTS/PCD/PLY): display settings; changing them updates the points in place. */
  pointCloud?: PointCloudInfo;
  /** PDF pages: the real-world scale (1:N, paper = 1) and a way to rebuild the model at another scale. */
  /** userSet: the user has typed or calibrated the scale (the default 1:50 is not user-set). */
  drawingScale?: { ratio: number; userSet?: boolean; /** The ratio was taken from the sheet (text or recognition) automatically, not set or calibrated by the user. */ autoApplied?: boolean; /** Scales read from the sheet's own text (PDF), best first: the first one is applied when the user has set nothing, the others are quick buttons. */ detected?: { ratio: number; labelled: boolean; count: number }[]; /** PDF without scale text: reads the bottom strip of the page picture (text recognition, loaded on first use). */ ocr?: (shouldStop: () => boolean) => Promise<{ ratio: number; labelled: boolean; count: number }[]>; rescale: (ratio: number, remember?: boolean) => Promise<{ model: LoadedIfcModel }> };
  /** `elevation` is in metres: what the file states, from its own zero level, not moved by `originOffset`. 0 when the format has none. */
  storeys: { name: string; elevation: number; count: number; /** Height at which the file places the storey, metres, before the model is moved by `originOffset`. */ placedAt?: number }[];
  rawBuffer?: Uint8Array;
  /** A PDF changed in the document panel before it was opened as a drawing: `rawBuffer` is the only copy of the changes. */
  pdfEdited?: boolean;
  /** These changes are in no file yet. */
  pdfUnsaved?: boolean;
  /** Were type objects / materials found? Left out by loaders that do not look for them (see LinkedDataStatus). */
  typeStatus?: LinkedDataStatus;
  /** Data types and raw values of the properties, and the predefined types of the elements or their types. */
  propertyDataStatus?: LinkedDataStatus;
  predefinedTypeStatus?: LinkedDataStatus;
  /** Units of an IFC project by kind (LENGTHUNIT ...). */
  units?: Record<string, IfcUnitInfo>;
  /** IFC files read from their text only. */
  ifcObjects?: IfcFileObjects;
  materialStatus?: LinkedDataStatus;
  materialDetailStatus?: LinkedDataStatus;
  storageId?: string;
}

export interface MeasurementRecord {
  id: string;
  p1: [number, number, number];
  p2: [number, number, number];
  distance: number; // meters
  dx: number;
  dy: number;
  dz: number;
  label: string;
  /** Absent = classic two-point distance. */
  kind?: MeasureKind;
  /** All picked points for 'angle' (A, vertex, C) and 'area' (polygon corners). */
  points?: [number, number, number][];
  angleDeg?: number;
  /** Square metres. */
  area?: number;
  /** Models the points were picked on; the measurement goes away with them and hides with them. */
  modelIds?: string[];
}

export type MeasureKind = 'distance' | 'angle' | 'area';

export type ClashSeverity = 'hard' | 'clearance';
export type ClashStatus = 'open' | 'approved' | 'fix';

export interface ClashRecord {
  id: string;
  index: number;
  severity: ClashSeverity;
  status: ClashStatus;
  modelAId: string;
  modelAName: string;
  elementAExpressID: number;
  elementAName: string;
  elementAType: string;
  modelBId: string;
  modelBName: string;
  elementBExpressID: number;
  elementBName: string;
  elementBType: string;
  intersectionCenter: [number, number, number];
  intersectionMin: [number, number, number];
  intersectionMax: [number, number, number];
  penetrationMm: number;
  storeyName: string;
  /** Set when the two are so detailed that only a part of their triangles was compared: the depth can be larger. */
  partial?: true;
  /** Names of the clash groups of element A / B (group mode only). */
  groupAName?: string;
  groupBName?: string;
}

export interface SavedViewpoint {
  id: string;
  name: string;
  createdAt: number;
  camera: { position: [number, number, number]; target: [number, number, number] };
  section: { enabled: boolean; planes: SectionPlanesState; box?: SectionBoxState };
  hiddenTypes: string[];
  hiddenStoreys: string[];
  /** Individually hidden elements (see utils/hiddenElements). */
  hiddenElements?: string[];
  /** File names of models that were hidden (ids change between sessions). */
  hiddenModels: string[];
  /** File names of all models loaded when the viewpoint was saved. */
  modelFiles?: string[];
}
