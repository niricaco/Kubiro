// SPDX-License-Identifier: MIT
// Copyright (C) 2026 Peter Kubis (github.com/niricaco)
//
// The Kubiro extension API: the types a module loaded at run time sees. This one file is licensed under the MIT
// license (not the AGPL of the rest of Kubiro), so modules can be written against it under any license.
// It is deliberately generic and format-agnostic: everything a module gets works the same for every file format.

/** Raised when the API changes in a way that old modules cannot follow. */
export const KUBIRO_EXTENSION_API_VERSION = 1;

/** Viewer coordinates: metres, Y up (x, y, z) = (file x, file z, -file y). */
export type Vec3 = [number, number, number];

export interface PickResult {
  /** Point on the model under the cursor (snapped to a vertex / line end when `snapped`). */
  point: Vec3;
  /** Normal of the picked face (unit vector, viewer space); null for lines and points. */
  normal: Vec3 | null;
  snapped: boolean;
  /** What the point snapped to (1.65+): a vertex, the midpoint of an edge, a point on an edge, or the plain surface. */
  snapKind?: 'vertex' | 'midpoint' | 'edge' | 'surface';
  /** The model edge under the cursor (1.65+): a triangle edge of a mesh or a drawing line segment. */
  edge?: { a: Vec3; b: Vec3 } | null;
  /** Picked element (`modelId:id`), when known. */
  elementId: string | null;
  modelId: string | null;
}

export interface PropertyInfo {
  set: string;
  name: string;
  /** Text for display: rounded, and in the language of the user. */
  value: string;
  /**
   * IFC: the value as the file has it. Left out for kinds without a plain value (tables, references), and for files read
   * another way (`ModelInfo.propertyDataStatus`). Added in 1.110.
   */
  data?: PropertyData;
}

export type PropertyScalar = string | number | boolean | null;

/** A property value as the file has it: not rounded, not translated, in the unit of the file. */
export interface PropertyData {
  kind: 'single' | 'list' | 'enumerated' | 'bounded' | 'quantity';
  /** IFC type in capitals: IFCLABEL, IFCBOOLEAN, IFCLENGTHMEASURE ... Left out when the file gives none, or several in one list. */
  dataType?: string;
  /** null = the file leaves it empty. An IFCLOGICAL is true, false or 'UNKNOWN'. */
  value: PropertyScalar | PropertyScalar[] | { lower: PropertyScalar; upper: PropertyScalar; setPoint: PropertyScalar };
  /** The unit the value is in: the property's own, or else that of the project. Left out when the file states neither. */
  unit?: UnitInfo;
}

/** In SI units (m, kg, s, K ...) a value is `value * factor + (offset ?? 0)`. */
export interface UnitInfo {
  /** LENGTHUNIT, AREAUNIT, THERMALTRANSMITTANCEUNIT ... */
  type: string;
  /** Name in the file: "MILLI METRE", "inch" ... */
  name: string;
  /** Left out when the file does not say how to convert the unit. */
  factor?: number;
  offset?: number;
}

export interface ElementInfo {
  id: string;
  modelId: string;
  /** Category / layer key (IFC class, DWG layer, mesh group, ...). */
  type: string;
  name: string;
  /**
   * Where the element is in its file, "node/node/name": the file's own named nodes or assemblies (glTF, STEP ...), or level,
   * type and name for files without such a tree. Added in Kubiro 1.101: check that it is there before use.
   */
  path?: string;
  storey: string;
  box: { min: Vec3; max: Vec3 };
  /**
   * The element's own id inside its file: the IFC GlobalId, a drawing entity's handle (`cad_<handle>`), or for
   * meshes and point clouds a number in file order (`mesh_<n>`, `pc_<n>`). The same file gives the same ids every time
   * it is opened, so a module can recognise an element when the file is opened again and name it to other programs
   * (BCF). Only IFC GlobalIds and drawing handles survive an edit of the file: `mesh_<n>` shifts when parts are added
   * or removed, so do not use it to pair two different versions of a file.
   * Added in Kubiro 1.87, the API version stays 1: check that it is there before use.
   */
  guid?: string;
  properties: PropertyInfo[];
  /** The type object the element is linked to. Left out when it has none; `ModelInfo.typeStatus` tells why. Added in 1.104. */
  typeInfo?: TypeInfo;
  /** Names of the assigned materials (at most 256). Left out when it has none; `ModelInfo.materialStatus` tells why. Added in 1.104. */
  materials?: string[];
  /**
   * The same assignments with what else the IFC file says of them: the set, its layers, profiles or constituents, their names
   * and categories. At most 256. Left out when it has none; `ModelInfo.materialDetailStatus` tells why. Added in 1.113.
   */
  materialDetails?: MaterialAssignment[];
  /**
   * IFC PredefinedType of the element itself (SOLIDWALL, USERDEFINED ...). Its type object may have another one, see
   * `typeInfo`. Left out when it has none; `ModelInfo.predefinedTypeStatus` tells why. Added in 1.110.
   */
  predefinedType?: string;
  /** IFC ObjectType: says what USERDEFINED stands for. Added in 1.110. */
  objectType?: string;
  /** Plain IFC attributes that are filled in. `Name` is that of the file, while `name` is never empty. Added in 1.110. */
  attributes?: IfcAttributes;
  /** Classification references of the element itself; those of its type are in `typeInfo`. Added in 1.110. */
  classifications?: Classification[];
  /** What the element is a direct part of; look the whole up with `models.object(id)` to go further up. Added in 1.110. */
  partOf?: PartOf[];
}

export interface IfcAttributes {
  GlobalId?: string;
  Name?: string;
  Description?: string;
  ObjectType?: string;
  LongName?: string;
  Tag?: string;
}

export interface Classification {
  /** Name of the classification system; empty when the file does not say. */
  system: string;
  code?: string;
  name?: string;
  /** Codes of the references above this one, the nearest first. */
  parentCodes?: string[];
}

/** One material assignment (IfcRelAssociatesMaterial) of an object or of its type; a tapering profile gives two, one for each end. */
export interface MaterialAssignment {
  /** 'material' = one material by itself, 'list' = materials without more, the others = a set with parts of that kind. */
  kind: 'material' | 'list' | 'layers' | 'profiles' | 'constituents';
  /** Name of the set. As for all these texts: left out when the file gives none, '' when it gives an empty one (since 1.113.1). */
  name?: string;
  /** In the order of the file, at most 256. */
  parts: MaterialPart[];
}

export interface MaterialPart {
  /** Name and category of the layer, profile or constituent itself (IFC4 and later). */
  name?: string;
  category?: string;
  /** Its material; left out when the file names none (an air gap ...). IFC2X3 materials have no category. */
  material?: { name?: string; category?: string };
}

export interface PartOf {
  /** 'container' = in a storey, space ...; 'voids' = an opening in a wall; 'fills' = a door in an opening; the others as IFC names them. */
  relation: 'aggregates' | 'nests' | 'group' | 'container' | 'voids' | 'fills';
  /** The whole, for `models.object(id)`. */
  id: string;
  /** IFC class of the whole in capitals. */
  type: string;
  name: string;
}

/** An object of an IFC file, with a shape or without one (a storey, a space, a group, an assembly of parts ...). */
export interface ObjectInfo {
  /** The same as `ElementInfo.id` when the object is an element of the viewer. */
  id: string;
  modelId: string;
  /** IFC class in capitals: IFCSPACE ... (`ElementInfo.type` is written as the viewer shows it). */
  type: string;
  /** Is it an element of the viewer? Then `models.element(id)` works too. */
  hasShape: boolean;
  attributes: IfcAttributes;
  properties?: PropertyInfo[];
  typeInfo?: TypeInfo;
  materials?: string[];
  /** Added in 1.113. */
  materialDetails?: MaterialAssignment[];
  predefinedType?: string;
  classifications?: Classification[];
  partOf?: PartOf[];
}

/** Filter for `models.objects`: all optional, combined with AND. */
export interface ObjectQuery {
  modelId?: string;
  /** IFC classes to keep, case-insensitive. */
  types?: string[];
  /** true: only those with a shape, false: only those without. */
  hasShape?: boolean;
  /** Only visible models (default true). */
  visibleOnly?: boolean;
  limit?: number;
  offset?: number;
  /** Adds the properties with their raw values; the rest is always there. */
  include?: 'properties'[];
  /** Leaves the type object out, for a module that does not need it. Added in 1.112.2; older versions ignore it. */
  omit?: 'typeInfo'[];
}

/** The type an element is an occurrence of (IFC: IfcWallType, IfcDoorStyle ... through IfcRelDefinesByType). */
export interface TypeInfo {
  /** Name of the type; empty when the file gives it none. */
  name: string;
  /** The property sets of the type itself. They are not repeated in the `properties` of its elements. */
  properties: PropertyInfo[];
  /** IFC PredefinedType of the type object. Added in 1.110. */
  predefinedType?: string;
  /** IFC ElementType: says what USERDEFINED stands for. Added in 1.110. */
  elementType?: string;
  /** Classification references of the type object. Added in 1.110. */
  classifications?: Classification[];
}

/**
 * What Kubiro knows of the types or materials in a file: 'read' = the file links some to its elements (one element may still
 * have none), 'none' = the file was searched and has none, 'unsupported' = not searched (a format without such data, or a
 * file whose text could not be read reliably), so nothing can be said about it.
 */
export type LinkedDataStatus = 'read' | 'none' | 'unsupported';

/** One element without its properties (fast to list thousands); `element(id)` gives the properties. */
export type ElementSummary = Omit<ElementInfo, 'properties'> & { properties?: PropertyInfo[] };

/** Filter for `models.elements`: all optional, combined with AND. */
export interface ElementQuery {
  /** Only this model. */
  modelId?: string;
  /** Category / layer keys to keep (IFC class, DWG layer, ...), case-insensitive. */
  types?: string[];
  /** Only elements whose box overlaps this box (viewer metres, Y up). */
  box?: { min: Vec3; max: Vec3 };
  /** Only visible models (default true). */
  visibleOnly?: boolean;
  /**
   * At most this many. Without it every match is returned (Kubiro 1.103+). Older versions stopped at 20000 without saying
   * so: pass `limit: Infinity` there, which works in every version.
   */
  limit?: number;
  /**
   * Leaves out this many matches first, to read a big model in parts together with `limit` (1.103+). Older versions ignore
   * it and return the first part every time: a module that reads in parts must check the version of Kubiro first, or stop
   * when a part starts with the same element as the one before, or its loop never ends.
   * The order stays the same while the same files are open. A part shorter than `limit` is the last one.
   */
  offset?: number;
  /**
   * Adds these to every element that has them (1.104+; older versions ignore it). Not given: the list stays as small as before.
   * Elements of the same type share one `typeInfo` object, and equal properties one object each: treat them as read-only.
   * 'attributes', 'classifications' and 'partOf' were added in 1.110, 'materialDetails' in 1.113.
   * 'properties' (with `data`) and 'predefinedType' (with `objectType`) were added in 1.110. Read a big model in parts then.
   */
  include?: ('typeInfo' | 'materials' | 'materialDetails' | 'properties' | 'predefinedType' | 'attributes' | 'classifications' | 'partOf')[];
}

export interface ModelInfo {
  id: string;
  fileName: string;
  visible: boolean;
  elementCount: number;
  box: { min: Vec3; max: Vec3 } | null;
  /**
   * The levels of the model. `elevation` is in metres (since 1.111.1; before that an IFC file's own length unit). It is the
   * height the IFC file states for the storey (IfcBuildingStorey.Elevation), which IFC counts from the zero level of the
   * building. It is not a viewer height: `originOffset` is not in it, nor the height at which the file places the building.
   * 0 when the file states none, and for formats without storeys.
   */
  storeys: {
    name: string;
    elevation: number;
    /**
     * Height (viewer Y, metres) at which the IFC file places the storey: to be compared with `box`, `geometry` and `spaces`.
     * Left out when the file gives the storey no placement that can be read, and for other formats. Added in 1.112.
     */
    viewerHeight?: number;
  }[];
  /**
   * Translation the viewer applied to the file's coordinates: viewer = file + originOffset (Y up). Lets a module place
   * data made from the file's own coordinates (e.g. by a command-line run) in the viewer, and the other way round.
   */
  originOffset?: Vec3;
  /**
   * Metres per length unit of the file (0.001 for a millimetre file), when the format states one: IFC project units, a
   * drawing's $INSUNITS, glTF (always 1). Left out when the file does not say (OBJ, STL, PLY ...). Property values come as
   * the file has them, so a module needs this to read stated lengths (this is about lengths only, not areas or volumes).
   * Added in Kubiro 1.89: check that it is there before use.
   */
  lengthUnit?: number;
  /** Do the file's elements have type objects (see `ElementInfo.typeInfo`)? Added in Kubiro 1.104: check that it is there. */
  typeStatus?: LinkedDataStatus;
  /** Do the file's elements have materials (see `ElementInfo.materials`)? Added in Kubiro 1.104: check that it is there. */
  materialStatus?: LinkedDataStatus;
  /** Does the file assign materials (see `ElementInfo.materialDetails`)? Added in Kubiro 1.113: check that it is there. */
  materialDetailStatus?: LinkedDataStatus;
  /** Do the properties come with `data`? Added in Kubiro 1.110: check that it is there. */
  propertyDataStatus?: LinkedDataStatus;
  /** Do elements, their types or other objects of the file have a predefined type? Added in Kubiro 1.110: check that it is there. */
  predefinedTypeStatus?: LinkedDataStatus;
  /** Were attributes, and objects without a shape, read? 'read' or 'unsupported'. Added in Kubiro 1.110: check that it is there. */
  attributeStatus?: LinkedDataStatus;
  /** Do objects or their types have classification references? Added in Kubiro 1.110: check that it is there. */
  classificationStatus?: LinkedDataStatus;
  /** Are objects parts of others? Added in Kubiro 1.110: check that it is there. */
  partOfStatus?: LinkedDataStatus;
  /** Version of IFC the file states (IFC2X3, IFC4, IFC4X3_ADD2 ...); left out for other formats. Added in Kubiro 1.110. */
  ifcSchema?: string;
  /** Units of the IFC project by kind (LENGTHUNIT, AREAUNIT ...). Added in Kubiro 1.110. */
  units?: Record<string, UnitInfo>;
}

export interface CameraInfo {
  position: Vec3;
  target: Vec3;
  /** Unit viewing direction. */
  direction: Vec3;
}

export interface ViewportApi {
  /** Model point under the screen position (client pixels), with vertex/line snapping unless `snap` is false. */
  pick(clientX: number, clientY: number, opts?: { snap?: boolean }): PickResult | null;
  /** Viewer position -> pixels inside the viewport element; null when behind the camera. */
  project(p: Vec3): { x: number; y: number } | null;
  /**
   * First model surface hit by a ray in viewer space (1.65+), e.g. to check a pipe segment for clashes;
   * only visible models are tested. Check that it exists before use.
   */
  raycast?(origin: Vec3, direction: Vec3, maxDistance?: number): { point: Vec3; distance: number; elementId: string | null; modelId: string | null } | null;
  /**
   * Moves the camera (and with it every split view) to frame a point or a box, with the usual smooth move
   * (Kubiro 1.80+; optional: check that it exists). `keepDirection` keeps the viewing direction (e.g. stays in top
   * view) instead of switching to the default oblique one. A point keeps the current distance when `keepDirection`
   * is set, otherwise it is shown from a default distance. Throws on a target that is not finite numbers.
   */
  focus?(target: { point: Vec3 } | { box: { min: Vec3; max: Vec3 } }, opts?: { keepDirection?: boolean }): void;
  /**
   * Puts the camera at `position` looking at `target` (viewer metres, Y up), with the usual smooth move, in the main view
   * (extra split views keep their own directions). Throws on values that are not finite numbers or when both points are the same. Counts as a
   * camera move by the user: the automatic framing after a load leaves it alone. The projection (perspective / parallel)
   * stays as it is; `setView` changes it. Added in Kubiro 1.89: check that it exists before use.
   */
  setCamera?(view: { position: Vec3; target: Vec3 }): void;
  /** The ray under a screen position (client pixels), for intersecting the module's own planes. */
  ray(clientX: number, clientY: number): { origin: Vec3; direction: Vec3 } | null;
  /** Adds a three.js object (made with `host.three`) to the scene; returns a function that removes it. */
  addObject(object: unknown): () => void;
  requestRender(): void;
  /**
   * The WebGL canvas, for the module's own pointermove / hover handling. While an event of an extra split view
   * (1.72+) is handled, it is that view's canvas, and `ray`, `project`, `pick` and `camera` answer for that view too.
   */
  canvas(): HTMLCanvasElement | null;
  /**
   * Called for every pointer move over the main view and the extra split views (Kubiro 1.73+; optional: check it
   * exists). During the callback `ray`, `project`, `pick`, `camera` and `canvas` answer for the view the pointer is
   * over, and `project` gives pixels relative to that view's canvas. Returns an unsubscribe function.
   */
  onPointerMove?(cb: (e: PointerEvent) => void): () => void;
  /**
   * Called for every pointerdown on the viewport before the viewer sees it; return true to take the gesture
   * (navigation stays off until `release`). One interceptor per module.
   */
  setPointerInterceptor(fn: ((e: PointerEvent) => boolean) | null): void;
  /**
   * Called for a left click on the viewport (pressed and released without dragging) before Kubiro selects anything;
   * return true to take the click. Prefer this for drawing tools: dragging keeps orbiting / panning the view.
   * Added in Kubiro 1.64 (API 1): check that it exists before use.
   */
  setClickInterceptor?(fn: ((e: PointerEvent) => boolean) | null): void;
  release(): void;
  /** Called after every rendered frame; returns an unsubscribe function. */
  onFrame(cb: () => void): () => void;
  camera(): CameraInfo | null;
  /** Changes the projection, looks straight down, or sets a cut-above section plane. Optional: absent in Kubiro < 1.66. */
  setView?(view: WorkspaceView): void;
}

/** Parts of Kubiro's own layout a workspace can hide. 'files' and 'tree' are tabs of the left sidebar: hiding either hides the sidebar. */
export type WorkspacePart = 'files' | 'tree' | 'dock' | 'properties' | 'grid';

export interface WorkspaceView {
  projection?: 'ortho' | 'perspective';
  /** 'top' looks straight down once when the workspace is entered; 'free' leaves the camera alone. */
  direction?: 'top' | 'free';
  /** Section plane that clips everything above this height (viewer Y, metres); null removes it. */
  cutAbove?: number | null;
  /** Split screen while the workspace is active: 'two' = Top + 3D, 'four' = Top, Front, Side + 3D; 'none' = one view. */
  split?: 'none' | 'two' | 'four';
}

/**
 * A workspace is a whole-window mode a module offers next to the plain viewer (like a CAD program's drawing
 * workspace). While it is active Kubiro hides the listed parts, shows the module's regions and does not use its own
 * single-letter shortcuts, so the module owns the letters. Entering saves nothing the user could lose: the viewer's
 * own panel, projection and section state is only overridden while the workspace is active and is back on leave.
 */
export interface WorkspaceSpec {
  /** Unique id; prefix it with the module id. */
  id: string;
  /** Shown in the header switch. */
  title: string;
  hide?: WorkspacePart[];
  /** Built into empty elements like a panel; each may return a cleanup function. */
  regions?: {
    left?: (el: HTMLElement) => void | (() => void);
    right?: (el: HTMLElement) => void | (() => void);
    status?: (el: HTMLElement) => void | (() => void);
  };
  view?: WorkspaceView;
}

export interface WorkspaceHandle {
  enter(): void;
  leave(): void;
  /** Unregisters the workspace (leaves it first when it is active). */
  remove(): void;
}

export interface PanelSpec {
  id: string;
  title: string;
  /** Builds the panel into an empty element; may return a cleanup function. */
  mount(el: HTMLElement): void | (() => void);
}

export interface UiApi {
  /** Floating panel over the viewport. Returns a function that removes it. */
  addPanel(spec: PanelSpec): () => void;
  /**
   * Keyboard handler that runs before Kubiro's own shortcuts (not while a text field has focus).
   * Return true when the key was used: Kubiro then ignores it.
   */
  addKeyHandler(fn: (e: KeyboardEvent) => boolean): () => void;
  notify(message: string, kind?: 'info' | 'error'): void;
  /** Registers a workspace (Kubiro >= 1.66; check it exists). Removed automatically when the module stops. */
  addWorkspace?(spec: WorkspaceSpec): WorkspaceHandle;
  /** Called with the active workspace id, or null for the plain viewer. */
  onWorkspaceChange?(cb: (id: string | null) => void): () => void;
  activeWorkspace?(): string | null;
  /** Saves a file through the browser (download) or the desktop save dialog. */
  saveFile(name: string, data: Blob | string, mime?: string): void;
}

/** The signed-in Google account (scopes openid, email, profile only). Never contains a token. */
export interface AuthUser {
  /** Stable Google account id (OpenID `sub`): use this, not the e-mail, as the key for a person. */
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture?: string;
}

export interface AuthApi {
  /** The signed-in user, or null (not signed in, or the build has no Google client). Signed out again after a reload. */
  user(): AuthUser | null;
  /** Called when the user signs in or out; returns an unsubscribe function. */
  onChange(cb: () => void): () => void;
}

export interface StorageApi {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

/** The triangles of one element. */
export interface ElementGeometry {
  /** Corners, x y z per vertex, in viewer space (metres, Y up, origin shift applied). */
  positions: Float32Array;
  /** Three vertex numbers per triangle; left out when every three vertices in `positions` are one triangle. */
  index?: Uint32Array;
  /**
   * For a part that is round all along (a round column, a pipe) read from IFC: the number of sides of the polygon that
   * stands for the circle. Kubiro corrects the volume of such a part for it; a module that wants the same volume
   * as Kubiro's own divides by that factor. Left out for other parts. Added in Kubiro 1.97: optional.
   */
  roundSides?: number;
}

export interface ModelSpaces {
  modelId: string;
  /** 'read': here they are; 'none': the file has no spaces; 'unsupported': the format has none, or the file could not be read this way. */
  status: LinkedDataStatus;
  spaces: SpaceInfo[];
  /** true when the file has more than the 20 000 spaces that are given. */
  truncated: boolean;
}

export interface SpaceInfo {
  /** For `models.object(id)`, which has the properties, the classification and what the space is a part of. */
  id: string;
  /** IFC LongName, or Name when there is none. */
  name: string;
  /** IFC Name, by custom the room number. */
  number: string;
  /** Name of its storey; empty when the file does not say. */
  storey: string;
  /** Its boundary in viewer space like `models.geometry(id)`, always with an index; null when there is none, see `missing`. */
  geometry: (ElementGeometry & { index: Uint32Array }) | null;
  /** Is the boundary a closed surface? Only then it has a volume. Its faces all look outwards then, also when the file has them mixed (1.112+). */
  closed: boolean;
  /**
   * Plan outline of the space, when the file has one ('curve') or at least a box around the space ('box': the room itself may
   * be smaller, an L-shaped one for example). Corners in viewer space at the bottom of the space, each outline closed without
   * repeating its first corner, the largest first: smaller ones inside it are holes. Outlines with arcs are not read, the
   * box is given then. Added in 1.112, like `height`; also there when `geometry` is not, but not with `shapes: false`.
   */
  footprint?: { outlines: Vec3[][]; from: 'curve' | 'box' };
  /** Height in metres of the box the file gives around the space. */
  height?: number;
  /**
   * Why `geometry` is null: 'none' = the file gives no usable shape, 'tooBig' = more than 50 000 triangles, or its model would
   * have more than 3 million, 'fileNotKept' = Kubiro keeps files up to 64 MB only. Left out with `shapes: false`.
   */
  missing?: 'none' | 'tooBig' | 'fileNotKept';
}

/** The element the user has selected (null when nothing is). */
export interface SelectionInfo {
  /** As in `models.element(id)`. */
  elementId: string;
  modelId: string;
  /** File name of the model. */
  modelName: string;
  type: string;
  name: string;
  /** The element's own id in its file (see `ElementInfo.guid`). */
  guid?: string;
}

export interface ModelsApi {
  /**
   * The element the user has selected now, or null. Added in Kubiro 1.99: optional, check that it exists.
   */
  selection?(): SelectionInfo | null;
  /**
   * Called when the user selects an element, picks another one, or clears the selection (then with null).
   * Returns an unsubscribe function. Also sent to the page as a `kubiro:select` window event whose `detail` is the
   * same value, for code that runs next to Kubiro (the page that embeds it on the same address) and is no module.
   * Added in Kubiro 1.99: optional, check that it exists.
   */
  onSelect?(cb: (selection: SelectionInfo | null) => void): () => void;
  list(): ModelInfo[];
  element(id: string): ElementInfo | null;
  /**
   * Elements of the open models with their type and box, for modules that read the building (e.g. find the columns,
   * beams and slabs of a hall). Works for every format that has elements. Optional: check that it exists.
   */
  elements?(query?: ElementQuery): ElementSummary[];
  /**
   * Objects of the open IFC files, also those without a shape, which `elements` does not list: storeys, spaces, groups,
   * assemblies ... Other formats have none; `ModelInfo.attributeStatus` tells a file that could not be read this way.
   * Added in Kubiro 1.110: optional, check that it exists. Since 1.112.1 the objects of one answer share equal types and
   * properties, as those of `elements` do: treat them as read-only.
   */
  objects?(query?: ObjectQuery): ObjectInfo[];
  /** One object with its properties. Added in Kubiro 1.110: optional, check that it exists. */
  object?(id: string): ObjectInfo | null;
  /**
   * The spaces (rooms) of the visible models, or of the one with this id. They are not drawn and are no elements. Their shapes
   * are read from the file again for every call and not kept: this takes a moment, so ask once and keep the answer.
   * `shapes: false` gives the list without them at once. Added in Kubiro 1.111: optional, check that it exists.
   */
  spaces?(query?: { modelId?: string; shapes?: boolean }): Promise<ModelSpaces[]>;
  /**
   * The triangles of one element, in viewer space, as a copy the module may keep or change. null for an element without
   * surfaces (drawing lines, points), an unknown id, or one with more triangles than `maxTriangles` when that is given.
   * Made on request and not kept by the viewer: ask for one element at a time and let the page breathe between many.
   * The same for every format. Added in Kubiro 1.89: check that it exists before use.
   */
  geometry?(id: string, opts?: { maxTriangles?: number }): ElementGeometry | null;
  /** Called when models are opened, closed or shown/hidden. */
  onChange(cb: () => void): () => void;
}

/**
 * A scriptable command: JSON-serialisable arguments in, JSON-serialisable result out. Every module action that a user
 * can do in its panel should also be a command, so scripts and AI agents can drive it (window.kubiro.run).
 */
export interface CommandSpec {
  /** "<module id>.<verb>", e.g. "kubiro-sprinkler.addPipe". Module commands must start with the module id. */
  name: string;
  description: string;
  /** JSON Schema of the arguments object (optional, shown by window.kubiro.commands()). */
  params?: Record<string, unknown>;
  run(args: Record<string, unknown>): unknown | Promise<unknown>;
}

export interface CommandInfo {
  name: string;
  description: string;
  params?: Record<string, unknown>;
}

export interface CommandsApi {
  register(spec: CommandSpec): () => void;
  /** Runs any command (Kubiro's own "kubiro.*" ones or another module's). */
  run(name: string, args?: Record<string, unknown>): Promise<unknown>;
  list(): CommandInfo[];
}

/** What Kubiro puts on `window.kubiro` for scripts, browser automation and AI agents. */
export interface KubiroScripting {
  appVersion: string;
  apiVersion: number;
  commands(): CommandInfo[];
  run(name: string, args?: Record<string, unknown>): Promise<unknown>;
}

/** One side of a clash. */
export interface ClashElementInfo {
  /** `modelId:id`, the form `models.element` takes. */
  elementId: string;
  modelId: string;
  modelName: string;
  name: string;
  type: string;
  /** Clash group (group mode only). */
  group?: string;
}

/** One result of the viewer's clash test (read only). */
export interface ClashInfo {
  id: string;
  /** Running number as shown in the clash list. */
  index: number;
  /** The viewer's own values, as text. */
  severity: string;
  status: string;
  a: ClashElementInfo;
  b: ClashElementInfo;
  /** Where the two elements overlap, viewer space. */
  center: Vec3;
  box: { min: Vec3; max: Vec3 };
  penetrationMm: number;
  /** Set when the two are too detailed to be compared fully: the overlap can be larger. Added in 1.107. */
  partial?: true;
  storey: string;
}

/** Results of the viewer's clash test. Added in Kubiro 1.89: check that `host.clash` exists before use. */
export interface ClashApi {
  /** The results of the last clash run, in list order; empty before the first run. */
  results(): ClashInfo[];
  /** True when the last run stopped at the viewer's result limit, so the list is not complete. */
  truncated(): boolean;
  /** Called when a run finishes or a status changes. Returns an unsubscribe function. */
  onChange(cb: () => void): () => void;
  /**
   * A picture of one clash as the viewer shows it: the two elements highlighted, the camera on the overlap (an
   * isometric view that fits the overlap with some of its surroundings). PNG; `width` and `height` default to the
   * size of the viewport (at most 1280 wide); a given shape is drawn in that shape, not stretched.
   * The user's camera, selection and active clash are put back right after each picture; sections and hidden
   * elements stay as the user has them, so the picture shows what the user's view would show. Pictures are taken
   * one after another and the page is given time to draw between them, so a long list can be done in a loop.
   * null when the clash is unknown or nothing can be drawn (no model on screen, viewport hidden).
   * Added in Kubiro 1.93: optional, check that it exists.
   */
  snapshot?(id: string, opts?: { width?: number; height?: number }): Promise<Blob | null>;
  /**
   * How the last run was started: null before the first run (so "no clash found" differs from "not run yet") and
   * after the results were cleared. `at` is an ISO time; `modelIds` are the files open at the start.
   * Added in Kubiro 1.97: optional, check that it exists.
   */
  lastRun?(): { at: string; modelIds: string[]; toleranceMm: number; clearanceMm: number; truncated: boolean } | null;
  /**
   * Were these two elements (ids as in `models.elements`, `modelId:id`) checked against each other in the last run, after
   * the filters it was started with: target A and B, groups, hidden types and storeys, "visible only"? Pairs that lie
   * far apart count as checked, except in a run that stopped at the result limit (`truncated`), where only the pairs it reported count. false for an element that is not known, one opened after the run, and when there was no run.
   * Added in Kubiro 1.97: optional, check that it exists.
   */
  tested?(elementIdA: string, elementIdB: string): boolean;
}

export interface ExtensionHost {
  apiVersion: number;
  appVersion: string;
  language: string;
  /** The three.js namespace Kubiro renders with; build scene objects from this, never from a second copy. */
  three: unknown;
  viewport: ViewportApi;
  models: ModelsApi;
  /** The viewer's clash results (1.89+; optional: check that it exists). */
  clash?: ClashApi;
  /** Who is signed in (added in 1.63; older Kubiro versions have no `auth`: check before use). */
  auth: AuthApi;
  ui: UiApi;
  /** Storage private to this module (IndexedDB, kept between visits). */
  storage: StorageApi;
  commands: CommandsApi;
}

export interface ExtensionManifest {
  /** Stable id, e.g. "kubiro-sprinkler". */
  id: string;
  name: string;
  version: string;
  /** Lowest API version the module needs. */
  apiVersion?: number;
}

/** What a module file (an ES module) must export. */
export interface ExtensionModule {
  manifest: ExtensionManifest;
  activate(host: ExtensionHost): void | (() => void) | Promise<void | (() => void)>;
}
