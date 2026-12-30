import { boxFitDistance } from '../utils/cameraFit';
import { wheelZoomSpeed, ZOOM_SPEED } from '../utils/wheelZoom';
import { detectSoftwareGl } from '../utils/softwareGl';
import { makeGridMaterial } from '../utils/gridMaterial';
import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { isScrollUp } from '../utils/wheelDirection';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { formatDistance } from '../utils/units';
import { angleAt, polygonArea, polygonCentroid, polygonPerimeter } from '../utils/measureMath';
import { buildClipPlane } from '../utils/clipping';
import { EdgeBudget, edgeCaps, shouldBuildMeshEdges, sortLargestFirst } from '../utils/edgePlan';
import { applyEdgeLod, EDGE_LOD_MIN_PX, maxScale, partThickness, type EdgeLodUniforms } from '../utils/edgeLod';
import { batchesOnRay } from '../utils/batchCulling';
import { resolveInstanceColor } from '../utils/colorDecision';
import { pointLod } from '../engine/pointLod';
import { patchAdaptiveFragment } from '../utils/adaptiveLine';
import { declutterLabels, shouldShowLabel } from '../utils/labelDeclutter';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { autoFrameAllowed, markUserCamera, moveKeyHeld } from '../utils/userCamera';
import { dialogOpen, isPressable, isTextEntry } from '../utils/keyTargets';
import { focusSplitViews, type SplitSceneApi } from './SplitViews';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { useTranslation } from '../i18n/useTranslation';
import { ViewCompass } from './ViewCompass';
import { ArrowDown, ArrowUp, Ruler } from 'lucide-react';
import { CategoryColorMap, defaultCategoryHex } from '../utils/categoryColors';
import {
  ActiveTool,
  CameraPreset,
  ClashRecord,
  ElementGeometry,
  IfcElementRecord,
  LoadedIfcModel,
  MeasurementRecord,
  MeasureKind,
  ModelBatchEntry,
  NavMode,
  SectionBoxState,
  SectionPlanesState,
  UnitSystem,
} from '../types/bim';
import { yieldNow } from '../utils/yieldNow';
import type { AnnotationApi } from '../utils/annotations';
import type { HostViewport } from '../extensions/host';

export interface CameraCommand {
  type: CameraPreset | 'focus-box' | 'focus-point' | 'focus-measurement' | 'viewpoint' | 'view-dir';
  /** view-dir only: direction from the target towards the camera (three.js world axes). */
  dir?: [number, number, number];
  position?: [number, number, number];
  target?: [number, number, number];
  box?: THREE.Box3;
  point?: [number, number, number];
  /** focus-box only: keep the current viewing direction (e.g. stay in top view). */
  keepView?: boolean;
  /** top only: frame the whole scene (a fresh load) instead of keeping the current target and distance. */
  refit?: boolean;
  /** The framing after a file load: skipped when the user moved the camera since this time (performance.now()). */
  autoSince?: number;
  seq: number;
}

interface BimViewportProps {
  models: LoadedIfcModel[];
  hiddenTypes: Set<string>;
  hiddenStoreys: Set<string>;
  /** Individually hidden elements (ids), e.g. after a box selection. */
  hiddenElementIds?: Set<string>;
  /** Rubber band (Shift+drag) finished: ids of the elements inside / touched; additive when Ctrl is held. */
  onBoxSelect?: (ids: string[], additive: boolean) => void;
  navMode: NavMode;
  activeTool: ActiveTool;
  walkSpeed: number;
  unitSystem: UnitSystem;
  bgColor: string;
  showGrid: boolean;
  showEdges: boolean;
  onEdgeProgress?: (pct: number | null) => void;
  /** True when the sidebar is folded: the reopen button sits top-left, so the compass moves down. */
  compassLowered?: boolean;
  xrayMode: boolean;
  /** Shaded (default), wireframe, or edges only (model surfaces hidden, edges shown). */
  displayMode?: 'shaded' | 'wireframe' | 'edges';
  colorByCategory: boolean;
  colorOverrideAll: boolean;
  categoryColors: CategoryColorMap;
  sectionEnabled: boolean;
  sectionPlanes: SectionPlanesState;
  selectedElementId: string | null;
  /** The selected record itself (needed for drawing entities, which are not kept in the model's element map). */
  selectedElement?: IfcElementRecord | null;
  clashes: ClashRecord[];
  activeClashId: string | null;
  isolateClashes: boolean;
  /** Section box (drawn with draggable face handles while enabled). */
  sectionBox?: SectionBoxState | null;
  /** Report the surface point under the cursor (viewer coordinates) for the coordinate readout; null when off the model. */
  showCoords?: boolean;
  /** Parallel projection (a very narrow field of view from far away: every tool keeps working). */
  orthoMode?: boolean;
  measureKind?: MeasureKind;
  /** 0 = normal, up to 1 = levels pulled fully apart vertically. */
  explode?: number;
  onCursorCoords?: (c: { x: number; y: number; z: number; modelId: string | null } | null) => void;
  onChangeSectionBox?: (box: SectionBoxState) => void;
  /** Element ids (`modelId:expressID`) found by the property search: highlighted, or isolated when focusIsolate is set. */
  focusIds?: Set<string> | null;
  focusIsolate?: boolean;
  cameraCommand: CameraCommand | null;
  /** Filled by the viewport so the app can read the current camera (saved viewpoints). */
  /** Toggles the measure tool (used by the touch-screen measure button). */
  onToggleMeasure?: () => void;
  /** Filled by the viewport: a small JPEG snapshot of the current view (issues). */
  snapshotGetterRef?: React.MutableRefObject<(() => string | null) | null>;
  /** Filled by the viewport: one picture from a given camera (clash pictures for modules); null when it cannot be drawn. */
  clashShotRef?: React.MutableRefObject<((shot: ClashShotView) => HTMLCanvasElement | null) | null>;
  /** Filled by the viewport: one model seen from above for the drawing comparison. */
  planRenderRef?: React.MutableRefObject<((req: PlanRequest) => PlanPicture | null) | null>;
  /** Filled by the viewport: the current view as a full-resolution PNG data URL (export). */
  pngGetterRef?: React.MutableRefObject<(() => string | null) | null>;
  /** Filled by the viewport: projection, picking and frame hooks for the markup layer. */
  annotationApiRef?: React.MutableRefObject<AnnotationApi | null>;
  /** Filled by the viewport: the generic hooks run-time modules use (see src/extensions/api.ts). */
  /** Filled with what extra views (split screen) need to draw the same scene with their own cameras. */
  splitApiRef?: React.MutableRefObject<SplitSceneApi | null>;
  /** True / map north in the file's XY plane (from the IFC georeference), shown by the compass; null = the model's +Y. */
  northVec?: [number, number] | null;
  extensionViewportRef?: React.MutableRefObject<HostViewport | null>;
  cameraStateGetterRef?: React.MutableRefObject<(() => { position: [number, number, number]; target: [number, number, number] }) | null>;
  measurements: MeasurementRecord[];
  showMeasureLabels: boolean;
  onSelectElement: (element: IfcElementRecord | null) => void;
  onAddMeasurement: (m: Omit<MeasurementRecord, 'id' | 'label'>) => void;
  onPointerLockChange?: (locked: boolean) => void;
  onWalkSpeedChange?: (speed: number) => void;
  /** Jump to a box (used by the red markers of far-away CAD objects). */
  onFocusBox?: (box: THREE.Box3) => void;
  /** Rotation lock (only effective while looking straight along a world axis; pan and zoom stay). */
  rotateLock?: boolean;
  /** Reports whether the view looks straight along a world axis (top/front/right/... or a flat drawing). */
  onAxisAlignedChange?: (aligned: boolean) => void;
  /** Active "sheet" (far-away cluster) per CAD model; missing/null = the main drawing. */
  activeSheets?: Record<string, string | null>;
  onSelectSheet?: (modelId: string, sheetId: string | null) => void;
  /** Click on a measurement line in the viewport (opens the Measure tab and flashes the entry). */
  onPickMeasurement?: (id: string) => void;
  measureLabelSize?: number;
  flashMeasureId?: { id: string; n: number } | null;
}

interface StrayMark {
  id: string;
  x: number;
  y: number;
  /** True when the group is off screen: drawn as an arrow at the screen edge. */
  edge: boolean;
  angle: number;
  label: string;
  box: THREE.Box3;
  modelId: string;
  /** null = the main drawing of the model. */
  sheetId: string | null;
}

/** Clipping planes of a drawing's lines/text: the section planes plus, while a far-away cluster ("sheet") is active, its box. */
function cadPlanesFor(model: LoadedIfcModel, section: THREE.Plane[], activeSheets?: Record<string, string | null>): THREE.Plane[] {
  const sid = activeSheets?.[model.id];
  const g = sid ? model.strayGroups?.find((x) => x.id === sid) : undefined;
  if (!g) return section;
  const d = g.box.min.distanceTo(g.box.max);
  const pad = Math.max(d * 0.02, Math.min(0.05, d * 0.1)); // 5 cm around a building, a tenth of a small part
  const { min, max } = g.box;
  return [
    ...section,
    new THREE.Plane(new THREE.Vector3(1, 0, 0), -(min.x - pad)),
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), max.x + pad),
    new THREE.Plane(new THREE.Vector3(0, 1, 0), -(min.y - pad)),
    new THREE.Plane(new THREE.Vector3(0, -1, 0), max.y + pad),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), -(min.z - pad)),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), max.z + pad),
  ];
}

interface ProjectedLabel {
  id: string;
  x: number;
  y: number;
  text: string;
  subtext?: string;
  isPreview?: boolean;
}

type AdaptiveUniforms = { bg: { value: THREE.Texture | null }; size: { value: THREE.Vector2 } };

/** Fat-line material whose colour adapts to the picture behind it (see utils/adaptiveLine.ts). */
function makeAdaptiveLineMaterial(adaptive: AdaptiveUniforms, width: number, outline: boolean): LineMaterial {
  const mat = new LineMaterial({ color: 0xffffff, linewidth: width, depthTest: false, transparent: false });
  mat.uniforms.uBg = adaptive.bg;
  mat.uniforms.uBgSize = adaptive.size;
  mat.uniforms.uOutline = { value: outline ? 1 : 0 };
  mat.fragmentShader = patchAdaptiveFragment(mat.fragmentShader);
  return mat;
}

/** CAD-style cross (outline + line) with a fixed on-screen size; scaled every frame via userData.screenPx. */
function makeAdaptiveCross(adaptive: AdaptiveUniforms, screenPx: number): THREE.Group {
  const cross = new THREE.Group();
  cross.userData.screenPx = screenPx;
  const geom = new LineSegmentsGeometry().setPositions([-1, 0, 0, 1, 0, 0, 0, -1, 0, 0, 1, 0]);
  for (const [outline, order, width] of [[true, 981, 5], [false, 982, 3]] as const) {
    const l = new LineSegments2(geom, makeAdaptiveLineMaterial(adaptive, width, outline));
    l.renderOrder = order;
    l.raycast = () => {};
    cross.add(l);
  }
  return cross;
}

const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _move = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _instMat = new THREE.Matrix4();
const _tmpColor = new THREE.Color();
const _hsl = { h: 0, s: 0, l: 0 };

export { formatDistance };

/** One model seen from above, alone: the window (centre and size, viewer metres) and the picture size (pixels). */
export interface PlanRequest {
  modelId: string;
  cx: number;
  cz: number;
  sizeX: number;
  sizeZ: number;
  width: number;
  height: number;
}

/** The picture (RGBA, top row first) and the texts of the model placed in it (pixels). */
export interface PlanPicture {
  width: number;
  height: number;
  rgba: Uint8Array;
  texts: { s: string; x: number; y: number }[];
}

/** Where and how big a picture of a clash is taken: the camera looks at `center` from far enough to fit `radius`. */
export interface ClashShotView {
  center: [number, number, number];
  radius: number;
  width?: number;
  height?: number;
  /** Everything closer to the camera than this many metres in front of `center` is cut away, so walls do not hide the subject. */
  cut?: number;
}

/** Smallest radius (m) a view is framed for: a part of 1 mm fills the screen. Smaller things are not framed tighter. */
const MIN_FIT_RADIUS = 0.0005;
/** Closest distance (m) the zoom-extents command moves the camera to. */
const MIN_FIT_DISTANCE = 0.05;


/** On-screen walk joystick for touch devices. Drives the same key handlers as WASD / Q / E. */
const TouchJoystick: React.FC = () => {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const activeKeys = useRef<Set<string>>(new Set());
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const setKey = (code: string, down: boolean) => {
    const set = activeKeys.current;
    if (down && !set.has(code)) {
      set.add(code);
      window.dispatchEvent(new KeyboardEvent('keydown', { code }));
    } else if (!down && set.has(code)) {
      set.delete(code);
      window.dispatchEvent(new KeyboardEvent('keyup', { code }));
    }
  };
  const releaseAll = () => {
    for (const c of Array.from(activeKeys.current)) setKey(c, false);
    setKnob({ x: 0, y: 0 });
  };
  useEffect(() => releaseAll, []);

  const update = (e: React.PointerEvent) => {
    const el = baseRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const radius = r.width / 2;
    let dx = (e.clientX - (r.left + radius)) / radius;
    let dy = (e.clientY - (r.top + radius)) / radius;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    setKnob({ x: dx, y: dy });
    const th = 0.3;
    setKey('KeyW', dy < -th);
    setKey('KeyS', dy > th);
    setKey('KeyA', dx < -th);
    setKey('KeyD', dx > th);
    setKey('ShiftLeft', Math.hypot(dx, dy) > 0.95);
  };

  const holdButton = (code: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      setKey(code, true);
    },
    onPointerUp: () => setKey(code, false),
    onPointerCancel: () => setKey(code, false),
  });
  const btn =
    'w-12 h-12 rounded-full bg-[#141922]/90 border border-white/20 text-slate-200 flex items-center justify-center touch-none select-none';

  return (
    <>
      <div
        ref={baseRef}
        className="absolute left-4 bottom-24 z-20 w-32 h-32 rounded-full bg-[#141922]/70 border border-white/20 touch-none select-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          update(e);
        }}
        onPointerMove={(e) => {
          if (e.buttons || e.pointerType === 'touch') update(e);
        }}
        onPointerUp={releaseAll}
        onPointerCancel={releaseAll}
      >
        <div
          className="absolute w-12 h-12 rounded-full bg-sky-500/70 border border-sky-300"
          style={{
            left: `calc(50% - 1.5rem + ${knob.x * 40}px)`,
            top: `calc(50% - 1.5rem + ${knob.y * 40}px)`,
          }}
        />
      </div>
      <div className="absolute left-4 bottom-[15.5rem] z-20 flex gap-2">
        <button className={btn} {...holdButton('KeyE')}>
          <ArrowUp className="w-5 h-5" />
        </button>
        <button className={btn} {...holdButton('KeyQ')}>
          <ArrowDown className="w-5 h-5" />
        </button>
      </div>
    </>
  );
};

/**
 * Walk-mode heading and pitch from the camera's view direction. Euler angles of a quaternion are unstable when the
 * camera looks (almost) straight down or up, which made a Top view tilt after the first WASD move.
 */
function walkAnglesFor(camera: THREE.Camera): { yaw: number; pitch: number } {
  const fw = camera.getWorldDirection(new THREE.Vector3());
  // looking (almost) straight down or up there is no horizontal view direction: the screen's up (down when looking
  // up) is where "forward" points then, so the view keeps the turn it had in the Top view
  let h = new THREE.Vector3(fw.x, 0, fw.z);
  if (h.length() < 1e-3) {
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    h = new THREE.Vector3(up.x, 0, up.z).multiplyScalar(fw.y < 0 ? 1 : -1);
  }
  const yaw = h.length() > 1e-9 ? Math.atan2(-h.x, -h.z) : 0;
  const pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(fw.y, -1, 1)), -Math.PI / 2 + 0.001, Math.PI / 2 - 0.001);
  return { yaw, pitch };
}

export const BimViewport: React.FC<BimViewportProps> = ({
  models,
  hiddenTypes,
  hiddenStoreys,
  hiddenElementIds,
  onBoxSelect,
  navMode,
  activeTool,
  walkSpeed,
  unitSystem,
  bgColor,
  showGrid,
  showEdges,
  onEdgeProgress,
  compassLowered = false,
  displayMode = 'shaded',
  xrayMode,
  colorByCategory,
  colorOverrideAll,
  categoryColors,
  sectionEnabled,
  sectionPlanes,
  selectedElementId,
  selectedElement,
  clashes,
  activeClashId,
  isolateClashes,
  sectionBox,
  onChangeSectionBox,
  showCoords,
  orthoMode,
  measureKind,
  explode,
  onCursorCoords,
  focusIds,
  focusIsolate,
  cameraCommand,
  cameraStateGetterRef,
  snapshotGetterRef,
  pngGetterRef,
  clashShotRef,
  planRenderRef,
  annotationApiRef,
  extensionViewportRef,
  splitApiRef,
  northVec,
  onToggleMeasure,
  measurements,
  showMeasureLabels,
  onSelectElement,
  onAddMeasurement,
  onPointerLockChange,
  onWalkSpeedChange,
  onFocusBox,
  activeSheets,
  onSelectSheet,
  onPickMeasurement,
  measureLabelSize = 14,
  flashMeasureId,
  rotateLock = false,
  onAxisAlignedChange,
}) => {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  // label elements and their world anchors: positions are refreshed every frame, straight on the DOM node
  const labelEls = useRef(new Map<string, HTMLDivElement>());
  const labelWorld = useRef(new Map<string, THREE.Vector3>());
  const [projectedLabels, setProjectedLabels] = useState<ProjectedLabel[]>([]);
  const flashRef = useRef(flashMeasureId);
  flashRef.current = flashMeasureId;
  const [strayMarks, setStrayMarks] = useState<StrayMark[]>([]);
  // screen-space direction of the world axes (X, Y, Z in CAD/IFC convention) for the compass
  const [compass, setCompass] = useState<{ k: string; x: number; y: number; z: number }[]>([]);
  const pointerPos = useRef<{ x: number; y: number } | null>(null);
  const lastLabelUpdate = useRef(0);
  const [edgesLimited, setEdgesLimited] = useState(false);
  const [isCoarsePointer, setIsCoarsePointer] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)');
    const update = () => setIsCoarsePointer(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  const [snapHint, setSnapHint] = useState<string | null>(null);
  const [snapKind, setSnapKind] = useState<'none' | 'surface' | 'vertex'>('none');

  const lastCameraSeqRef = useRef<number | null>(null);
  const stateRef = useRef({
    models,
    hiddenTypes,
    hiddenStoreys,
    hiddenElementIds,
    onBoxSelect,
    navMode,
    activeTool,
    walkSpeed,
    unitSystem,
    bgColor,
    showEdges,
    xrayMode,
    sectionEnabled,
    sectionPlanes,
    selectedElementId,
    clashes,
    activeClashId,
    isolateClashes,
    sectionBox,
    onChangeSectionBox,
    showCoords,
    orthoMode,
  measureKind,
    onCursorCoords,
    focusIds,
    focusIsolate,
    measurements,
    showMeasureLabels,
    activeSheets,
    onSelectSheet,
    onPickMeasurement,
    onSelectElement,
    onAddMeasurement,
    onPointerLockChange,
    onWalkSpeedChange,
  });
  stateRef.current = {
    models,
    hiddenTypes,
    hiddenStoreys,
    hiddenElementIds,
    onBoxSelect,
    navMode,
    activeTool,
    walkSpeed,
    unitSystem,
    bgColor,
    showEdges,
    xrayMode,
    sectionEnabled,
    sectionPlanes,
    selectedElementId,
    clashes,
    activeClashId,
    isolateClashes,
    sectionBox,
    onChangeSectionBox,
    showCoords,
    orthoMode,
  measureKind,
    onCursorCoords,
    focusIds,
    focusIsolate,
    measurements,
    showMeasureLabels,
    activeSheets,
    onSelectSheet,
    onPickMeasurement,
    onSelectElement,
    onAddMeasurement,
    onPointerLockChange,
    onWalkSpeedChange,
  };

  const sceneRefs = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    modelsGroup: THREE.Group;
    edgeGroup: THREE.Group;
    selectionGroup: THREE.Group;
    clashGroup: THREE.Group;
    measureGroup: THREE.Group;
    overlayScene: THREE.Scene;
    adaptive: { bg: { value: THREE.Texture | null }; size: { value: THREE.Vector2 } };
    grid: THREE.Mesh;
    clipPlanes: { y: THREE.Plane; x: THREE.Plane; z: THREE.Plane };
    activeClipPlanes: THREE.Plane[];
    boxPlanes: THREE.Plane[];
    snapMarker: THREE.Sprite;
    snapTex: { vertex: THREE.CanvasTexture; surface: THREE.CanvasTexture };
    pendingMarker: THREE.Group;
    previewLine: THREE.Line;
    pendingPoint: THREE.Vector3 | null;
    multiPts: THREE.Vector3[];
    multiLine: THREE.Line;
    hoverPoint: THREE.Vector3 | null;
    transition: {
      active: boolean;
      targetPos: THREE.Vector3;
      targetLook: THREE.Vector3;
      keepOrientation: boolean;
    };
    walkYaw: number;
    walkPitch: number;
    edgeMat: THREE.LineBasicMaterial;
    edgeGeomCache: WeakMap<ElementGeometry, Float32Array>;
    /** Edges only where they help: per-part size on every edge, hidden by the GPU when the part is tiny on screen. */
    edgeLod: EdgeLodUniforms;
    /** "edges only" display mode shows every edge (surfaces are hidden there, so nothing else shows the part). */
    edgeLodOff: boolean;
    thicknessCache: WeakMap<ElementGeometry, number>;
    requestRender: () => void;
    renderNow: () => void;
    /** One picture from a given camera; the user's own camera is put back before anything is drawn on screen. */
    captureFrom: (shot: ClashShotView) => HTMLCanvasElement | null;
    /** One model seen from above, alone, as a picture of how much is drawn where (drawing comparison). */
    renderPlan: (req: PlanRequest) => PlanPicture | null;
    applyCameraCommand: (cmd: Omit<CameraCommand, 'seq'>) => void;
    syncSceneScale: () => void;
  } | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();

    const width = container.clientWidth || 1280;
    const height = container.clientHeight || 720;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = false;
    renderer.localClippingEnabled = false;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(stateRef.current.bgColor);

    // Bright neutral studio environment for clear metallic/grey BIM readability
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.7;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(50, width / height, 0.15, 8000);
    camera.position.set(22, 16, 24);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.085;
    controls.screenSpacePanning = true;
    controls.zoomToCursor = true;
    // CAD style mouse: middle-drag pans, Shift (or Ctrl) + middle-drag orbits (OrbitControls swaps PAN to rotate with a
    // modifier); left-drag still orbits, so touchpads keep working as before. Clicks stay free for the active tool.
    controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
    controls.zoomSpeed = ZOOM_SPEED;
    controls.panSpeed = 1.15;
    controls.rotateSpeed = 0.9;
    controls.minDistance = 0.15;
    controls.maxDistance = 4000;
    controls.target.set(0, 2.5, 0);
    controls.update();

    // Balanced 3-Point Architectural Lighting (eliminates dark black faces on grey MEP/steel)
    const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x64748b, 1.18);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.45);
    keyLight.position.set(45, 70, 38);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xe2e8f0, 0.85);
    fillLight.position.set(-40, 30, -36);
    scene.add(fillLight);

    // Infinite adaptive grid: one large plane that follows the camera; the fragment shader draws line levels at
    // 10x steps (cell = 10^n m) and fades each level by its on-screen spacing, so detail appears while zooming in,
    // coarser levels take over when zooming out, and everything melts away toward the horizon.
    const gridMat = makeGridMaterial('xz');
    const gridGeo = new THREE.PlaneGeometry(1, 1);
    gridGeo.rotateX(-Math.PI / 2);
    const grid = new THREE.Mesh(gridGeo, gridMat);
    grid.frustumCulled = false;
    grid.renderOrder = -1;
    let gridY = -0.02;
    const updateGrid = () => {
      const far = camera.far;
      grid.scale.set(far * 2, 1, far * 2);
      grid.position.set(camera.position.x, gridY, camera.position.z);
      gridMat.uniforms.uCam.value.set(camera.position.x, camera.position.z);
      // a parallel-projection camera sits far back with a narrow field of view: use the equivalent perspective distance
      const toTarget = camera.position.distanceTo(controls.target);
      const eqDist = (toTarget * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.tan(THREE.MathUtils.degToRad(50) / 2);
      const ortho = camera.fov < 10;
      gridMat.uniforms.uFade.value = ortho ? far * 2 : Math.min(far * 0.9, Math.max(200, toTarget * 60));
      const d = Math.max(0.02, ortho ? eqDist * 0.5 : Math.abs(camera.position.y - gridY), eqDist * 0.5);
      gridMat.uniforms.uLevel.value = Math.log10(d);
    };
    scene.add(grid);

    const modelsGroup = new THREE.Group();
    scene.add(modelsGroup);

    const edgeGroup = new THREE.Group();
    scene.add(edgeGroup);

    const selectionGroup = new THREE.Group();
    scene.add(selectionGroup);

    const clashGroup = new THREE.Group();
    scene.add(clashGroup);

    // Measurement lines live in their own overlay scene: they are drawn after the model in a second pass that
    // samples the finished picture, so the line colour can adapt to what is behind it (see adaptiveLine.ts).
    const measureGroup = new THREE.Group();
    const overlayScene = new THREE.Scene();
    overlayScene.add(measureGroup);
    const adaptive = { bg: { value: null as THREE.Texture | null }, size: { value: new THREE.Vector2(1, 1) } };
    let bgTexture: THREE.FramebufferTexture | null = null;
    const _dbSize = new THREE.Vector2();
    const _zero = new THREE.Vector2(0, 0);
    const annotListeners = new Set<() => void>();
    function renderFrame() {
      renderFrameCore();
      for (const cb of annotListeners) cb();
    }
    function renderFrameCore() {
      normalizeOrtho();
      // the grid is hidden while the camera flies (it would stream past underneath) and redrawn on arrival
      grid.visible = grid.userData.wanted !== false && !transition.active;
      updateGrid();
      updateBoxVisual();
      applyMarkerScale(camera, renderer.domElement.clientHeight);
      renderer.render(scene, camera);
      renderer.domElement.dataset.drawCalls = String(renderer.info.render.calls);
      if (measureGroup.children.length === 0 && !pendingMarker.visible) return; // nothing to draw: no extra pass, no copy
      renderer.getDrawingBufferSize(_dbSize);
      const w = Math.max(1, Math.floor(_dbSize.x));
      const h = Math.max(1, Math.floor(_dbSize.y));
      if (!bgTexture || bgTexture.image.width !== w || bgTexture.image.height !== h) {
        bgTexture?.dispose();
        bgTexture = new THREE.FramebufferTexture(w, h);
        adaptive.bg.value = bgTexture;
        adaptive.size.value.set(w, h);
      }
      renderer.copyFramebufferToTexture(bgTexture, _zero);
      const prevAuto = renderer.autoClear;
      renderer.autoClear = false;
      renderer.render(overlayScene, camera);
      renderer.autoClear = prevAuto;
    }

    const clipPlanes = {
      y: new THREE.Plane(new THREE.Vector3(0, -1, 0), 10),
      x: new THREE.Plane(new THREE.Vector3(-1, 0, 0), 10),
      z: new THREE.Plane(new THREE.Vector3(0, 0, -1), 10),
    };

    // Section box: 6 clip planes plus a wireframe with a handle on every face (dragged along its axis)
    const boxPlanes = Array.from({ length: 6 }, () => new THREE.Plane(new THREE.Vector3(1, 0, 0), 0));
    const boxGroup = new THREE.Group();
    boxGroup.visible = false;
    const boxLineMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, depthTest: false, transparent: true, opacity: 0.9 });
    const boxLines = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), boxLineMat);
    boxLines.renderOrder = 998;
    boxGroup.add(boxLines);
    const boxHandles: THREE.Mesh[] = [];
    const handleGeo = new THREE.SphereGeometry(1, 14, 10);
    for (let axis = 0; axis < 3; axis++) {
      for (const sign of [0, 1]) {
        const h = new THREE.Mesh(handleGeo, new THREE.MeshBasicMaterial({ color: 0x38bdf8, depthTest: false, transparent: true, opacity: 0.95 }));
        h.renderOrder = 999;
        h.userData.boxHandle = { axis, sign };
        boxGroup.add(h);
        boxHandles.push(h);
      }
    }
    scene.add(boxGroup);
    const _boxCenter = new THREE.Vector3();
    function updateBoxVisual() {
      const s = stateRef.current;
      const b = s.sectionBox;
      const on = !!b && b.enabled && s.sectionEnabled;
      boxGroup.visible = on;
      if (!on || !b) return;
      _boxCenter.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
      boxLines.position.copy(_boxCenter);
      boxLines.scale.set(Math.max(1e-4, b.max[0] - b.min[0]), Math.max(1e-4, b.max[1] - b.min[1]), Math.max(1e-4, b.max[2] - b.min[2]));
      for (const h of boxHandles) {
        const { axis, sign } = h.userData.boxHandle as { axis: number; sign: number };
        const p = _boxCenter.clone();
        p.setComponent(axis, sign ? b.max[axis] : b.min[axis]);
        h.position.copy(p);
        h.scale.setScalar(Math.max(1e-6, camera.position.distanceTo(p) * 0.014));
      }
    }

    // Measurement interactive helpers
    // CAD-style hover markers drawn as fixed-size screen sprites (never grow with distance)
    const makeSnapTexture = (kind: 'vertex' | 'surface') => {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const g = c.getContext('2d')!;
      g.lineJoin = 'round';
      const draw = (color: string, w: number) => {
        g.strokeStyle = color;
        g.lineWidth = w;
        if (kind === 'vertex') {
          g.strokeRect(14, 14, 36, 36);
        } else {
          g.beginPath();
          g.arc(32, 32, 14, 0, Math.PI * 2);
          g.stroke();
          g.beginPath();
          g.moveTo(32, 22); g.lineTo(32, 42);
          g.moveTo(22, 32); g.lineTo(42, 32);
          g.stroke();
        }
      };
      draw('#0b1220', 8);
      draw(kind === 'vertex' ? '#22d3ee' : '#f8fafc', 4);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };
    const snapTex = { vertex: makeSnapTexture('vertex'), surface: makeSnapTexture('surface') };
    const snapMarker = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: snapTex.surface, depthTest: false, sizeAttenuation: false })
    );
    snapMarker.renderOrder = 999;
    snapMarker.visible = false;
    scene.add(snapMarker);

    // First measurement point: the same small cross as a finished measurement (drawn in the overlay pass)
    const pendingMarker = makeAdaptiveCross(adaptive, 7);
    pendingMarker.visible = false;
    overlayScene.add(pendingMarker);

    const previewGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const previewMat = new THREE.LineDashedMaterial({
      color: 0x38bdf8,
      dashSize: 0.25,
      gapSize: 0.14,
      depthTest: false,
    });
    const previewLine = new THREE.Line(previewGeom, previewMat);
    previewLine.renderOrder = 998;
    previewLine.visible = false;
    scene.add(previewLine);

    // Multi-point measurements (angle / area): the polyline of the points placed so far (+ closing edge for area).
    const multiLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, depthTest: false, transparent: true }),
    );
    multiLine.renderOrder = 997;
    multiLine.visible = false;
    multiLine.frustumCulled = false;
    scene.add(multiLine);

    const edgeMat = new THREE.LineBasicMaterial({
      color: 0x1a1a1a,
      transparent: false,
      opacity: 1,
    });
    const edgeLod = applyEdgeLod(edgeMat);

    const transition = {
      active: false,
      targetPos: camera.position.clone(),
      targetLook: controls.target.clone(),
      keepOrientation: false,
    };

    const euler = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const keys = new Set<string>();
    // Shift is also the run key in Walk mode: while walking (a movement key held) Shift + drag keeps turning the view
    const walkingNow = () =>
      ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyQ', 'KeyE', 'Space', 'KeyC', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some((k) => keys.has(k));
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };
    let lastCoordTime = 0;
    let suppressNextUp = false; // a section-box handle drag must not count as a click
    let pointerDownTime = 0;
    let isLooking = false;
    let lastLookPos = { x: 0, y: 0 };
    let lastHoverTime = 0;
    let lastMiddleClickTime = 0;
    let lastRightTapTime = 0;
    let lastTouchTwoFingerTapTime = 0;
    let twoFingerTouch: {
      time: number;
      x0: number;
      y0: number;
      x1: number;
      y1: number;
      moved: boolean;
    } | null = null;
    const activeTouchPointers = new Set<number>();
    let suppressTouchSelect = false;

    function computeVisibleSceneBox(allowFallback = true): THREE.Box3 {
      const s = stateRef.current;
      const box = new THREE.Box3();
      const hasClashFilter = s.isolateClashes && s.clashes.length > 0;
      const hasLayerFilter = s.hiddenTypes.size > 0 || s.hiddenStoreys.size > 0;
      const focus = s.focusIsolate && s.focusIds && s.focusIds.size > 0 ? s.focusIds : null;
      const hasFilter = hasLayerFilter || hasClashFilter || !!focus;

      let clashRoleMap: Set<string> | null = null;
      if (hasClashFilter) {
        clashRoleMap = new Set<string>();
        for (const c of s.clashes) {
          clashRoleMap.add(`${c.modelAId}:${c.elementAExpressID}`);
          clashRoleMap.add(`${c.modelBId}:${c.elementBExpressID}`);
        }
      }

      for (const m of s.models) {
        if (!m.visible) continue;
        const sb = sheetBoxOf(m);
        if (!hasFilter && !sb.isEmpty()) {
          box.union(sb);
        } else {
          for (const el of m.elements.values()) {
            if (
              s.hiddenTypes.has(el.ifcType) ||
              s.hiddenStoreys.has(el.storeyName) ||
              !!s.hiddenElementIds?.has(el.id) ||
              el.worldBox.isEmpty()
            ) {
              continue;
            }
            if (focus && !focus.has(el.id) && s.selectedElementId !== el.id) continue;
            if (hasClashFilter) {
              const hasRole = clashRoleMap?.has(el.id);
              const isSelected = s.selectedElementId === el.id;
              if (!hasRole && !isSelected) continue;
            }
            box.union(el.worldBox);
          }
        }
      }
      if (box.isEmpty() && allowFallback) {
        box.set(new THREE.Vector3(-10, 0, -10), new THREE.Vector3(10, 8, 10));
      }
      return box;
    }

    /** Box of the active sheet (far-away cluster) of a CAD model, else its main box. */
    function sheetBoxOf(m: LoadedIfcModel): THREE.Box3 {
      const id = stateRef.current.activeSheets?.[m.id];
      if (id && m.strayGroups) {
        const g = m.strayGroups.find((x) => x.id === id);
        if (g) return g.box;
      }
      return m.worldBox;
    }

    // Parallel projection is a perspective camera with a very narrow field of view placed far back, so selection,
    // measuring, sections, fit and every format keep working unchanged. Zooming moves the camera; when it would
    // come closer than the content (and clip it) the field of view narrows instead, so the picture is the same.
    const ORTHO_FOV = 1;
    const PERSP_FOV = 50;
    let sceneRadius = 10;
    const sceneCenter = new THREE.Vector3();
    const tanHalf = (deg: number) => Math.tan(THREE.MathUtils.degToRad(deg) / 2);
    function setFovKeepingView(nextFov: number) {
      const offset = camera.position.clone().sub(controls.target);
      const dist = offset.length();
      if (dist < 1e-9) return;
      const h = 2 * dist * tanHalf(camera.fov);
      camera.fov = nextFov;
      camera.position.copy(controls.target).addScaledVector(offset.normalize(), h / (2 * tanHalf(nextFov)));
      camera.updateProjectionMatrix();
    }
    function normalizeOrtho() {
      if (!stateRef.current.orthoMode) return;
      const offset = camera.position.clone().sub(controls.target);
      const dist = offset.length();
      if (dist < 1e-9) return;
      const h = 2 * dist * tanHalf(camera.fov);
      const rTot = sceneRadius + controls.target.distanceTo(sceneCenter);
      const dMin = Math.max(rTot * 2.2, 2);
      const dIdeal = Math.max(dMin, h / (2 * tanHalf(ORTHO_FOV)));
      const fov = THREE.MathUtils.radToDeg(2 * Math.atan(h / (2 * dIdeal)));
      // the visible window itself spans depth too (the ground plane runs towards and away from the camera)
      const near = Math.max(0.05, dIdeal - rTot * 1.15 - h * 3);
      const far = dIdeal + rTot * 1.5 + h * 3 + 10;
      if (Math.abs(dIdeal - dist) > dist * 1e-4 || Math.abs(fov - camera.fov) > fov * 1e-4) {
        camera.position.copy(controls.target).addScaledVector(offset.normalize(), dIdeal);
        camera.fov = fov;
      }
      if (Math.abs(camera.near - near) > near * 0.02 || Math.abs(camera.far - far) > far * 0.02) {
        camera.near = near;
        camera.far = far;
      }
      camera.updateProjectionMatrix();
    }

    function syncSceneScale() {
      const box = computeVisibleSceneBox();
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      sceneRadius = size.length() / 2;
      sceneCenter.copy(center);
      const extent = Math.max(size.length(), 20);
      // a flat drawing has one depth only, so it can use a much nearer near plane and be inspected up close
      const flat = size.y < Math.max(size.x, size.z) * 0.01;
      // below 3 m the near plane and the closest distance shrink with the content, so a part of a few millimetres can be
      // looked at as closely as a machine
      const small = Math.max(size.length(), MIN_FIT_RADIUS);
      const nextNear = Math.min(small / 300, flat ? Math.max(0.003, Math.min(0.45, extent / 60000)) : Math.max(0.01, Math.min(0.45, extent / 3000)));
      const nextFar = Math.max(5000, extent * 25);
      if (
        Math.abs(camera.near - nextNear) > Math.max(Math.min(0.002, nextNear * 0.2), camera.near * 0.2) ||
        Math.abs(camera.far - nextFar) > 500
      ) {
        camera.near = nextNear;
        camera.far = nextFar;
        camera.updateProjectionMatrix();
      }
      controls.minDistance = Math.min(small / 100, flat ? Math.max(0.01, nextNear * 2.5) : Math.min(0.3, Math.max(0.03, extent * 0.0005)));
      controls.maxDistance = stateRef.current.orthoMode ? 1e7 : Math.max(1500, extent * 10);

      gridY = box.min.y - 0.03;
    }

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    /** Keeps the measurement labels glued to their anchors on every frame (no React round trip, sub-pixel). */
    function moveLabels() {
      const el = containerRef.current;
      if (!el || labelEls.current.size === 0) return;
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      const v = new THREE.Vector3();
      camera.updateMatrixWorld();
      for (const [id, node] of labelEls.current) {
        const world = labelWorld.current.get(id);
        if (!world) continue;
        v.copy(world).project(camera);
        if (v.z > 1 || v.z < -1) continue;
        const x = ((v.x + 1) / 2) * w;
        const y = ((1 - v.y) / 2) * h;
        node.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) translate(-50%, -120%)`;
      }
    }

    let trailingLabelSync = 0;
    const publishCamDist = () => {
      // diagnostics/tests: camera-to-target distance
      renderer.domElement.dataset.camDist = camera.position.distanceTo(controls.target).toFixed(5);
      renderer.domElement.dataset.camHeight = camera.position.y.toFixed(5);
      renderer.domElement.dataset.camPos = camera.position.toArray().map((v) => v.toFixed(4)).join(",");
      renderer.domElement.dataset.camTarget = controls.target.toArray().map((v) => v.toFixed(4)).join(",");
      renderer.domElement.dataset.camQuat = camera.quaternion.toArray().map((v) => v.toFixed(4)).join(",");
      renderer.domElement.dataset.camProj = camera.fov < 10 ? "ortho" : "persp";
    };
    function updateProjectedLabels() {
      const s = stateRef.current;
      const ref = sceneRefs.current;
      const el = containerRef.current;
      if (!ref || !el) return;
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      const next: ProjectedLabel[] = [];

      const projectPoint = (pt: THREE.Vector3) => {
        const v = pt.clone().project(camera);
        if (v.z > 1 || v.z < -1) return null;
        return {
          x: ((v.x + 1) / 2) * w,
          y: (-(v.y - 1) / 2) * h,
        };
      };

      // Declutter: far-away / tiny measurements lose their labels (CAD-style). A measurement
      // is "hovered" when the pointer is near its line or label; hovered ones always show in full.
      const ptr = pointerPos.current;
      const cands: {
        id: string; x: number; y: number; text: string; subtext?: string;
        camDist: number; hovered: boolean; w: number; h: number; world: THREE.Vector3;
      }[] = [];
      for (const m of s.measurements) {
        if (m.points && m.points.length >= 3 && (m.kind === 'angle' || m.kind === 'area')) {
          const anchorArr = m.kind === 'angle' ? m.points[1] : polygonCentroid(m.points);
          const anchor = new THREE.Vector3(anchorArr[0], anchorArr[1], anchorArr[2]);
          const ap = projectPoint(anchor);
          if (!ap) continue;
          const hov = !!ptr && Math.hypot(ptr.x - ap.x, ptr.y - ap.y) < 40;
          const hovered2 = hov || flashRef.current?.id === m.id;
          if (!shouldShowLabel({ hovered: hovered2, showLabels: s.showMeasureLabels, lineLengthPx: 999 })) continue;
          cands.push({
            id: m.id, x: ap.x, y: ap.y, text: m.label,
            camDist: anchor.distanceTo(camera.position), hovered: hovered2, world: anchor,
            w: m.label.length * 7.5 + 22, h: 24,
          });
          continue;
        }
        const a = projectPoint(new THREE.Vector3(m.p1[0], m.p1[1], m.p1[2]));
        const b = projectPoint(new THREE.Vector3(m.p2[0], m.p2[1], m.p2[2]));
        if (!a || !b) continue;
        const lenPx = Math.hypot(a.x - b.x, a.y - b.y);
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        let hovered = false;
        if (ptr) {
          const abx = b.x - a.x, aby = b.y - a.y;
          const l2 = abx * abx + aby * aby;
          const tt = l2 > 0 ? Math.max(0, Math.min(1, ((ptr.x - a.x) * abx + (ptr.y - a.y) * aby) / l2)) : 0;
          const dLine = Math.hypot(ptr.x - (a.x + abx * tt), ptr.y - (a.y + aby * tt));
          hovered = dLine < 12 || Math.hypot(ptr.x - mx, ptr.y - my) < 40;
        }
        if (flashRef.current?.id === m.id) hovered = true;
        if (!shouldShowLabel({ hovered, showLabels: s.showMeasureLabels, lineLengthPx: lenPx })) continue;
        const text = formatDistance(m.distance, s.unitSystem, m.distance);
        const subtext = hovered
          ? `ΔX ${formatDistance(m.dx, s.unitSystem, m.distance)} · ΔY ${formatDistance(m.dy, s.unitSystem, m.distance)} · ΔZ ${formatDistance(m.dz, s.unitSystem, m.distance)}`
          : undefined;
        const mid3 = new THREE.Vector3((m.p1[0] + m.p2[0]) / 2, (m.p1[1] + m.p2[1]) / 2, (m.p1[2] + m.p2[2]) / 2);
        cands.push({
          id: m.id, x: mx, y: my, text, subtext,
          camDist: mid3.distanceTo(camera.position), hovered, world: mid3,
          w: Math.max(text.length * 7.5, subtext ? subtext.length * 6 : 0) + 22,
          h: subtext ? 44 : 24,
        });
      }
      // Overlaps: hovered first, then nearer to the camera wins
      const worldMap = new Map<string, THREE.Vector3>();
      for (const c of declutterLabels(cands)) {
        next.push({ id: c.id, x: c.x, y: c.y, text: c.text, subtext: c.subtext });
        worldMap.set(c.id, c.world);
      }

      if (ref.pendingPoint && ref.hoverPoint && s.activeTool === 'measure') {
        const mid = ref.pendingPoint.clone().lerp(ref.hoverPoint, 0.5);
        const pos = projectPoint(mid);
        const d = ref.pendingPoint.distanceTo(ref.hoverPoint);
        // no "0.000 m" while the cursor still sits on the first point
        if (pos && d >= Math.min(0.001, sceneRadius * 0.001)) {
          worldMap.set('preview', mid);
          next.push({
            id: 'preview',
            x: pos.x,
            y: pos.y,
            text: formatDistance(d, s.unitSystem, d),
            isPreview: true,
          });
        }
      }

      labelWorld.current = worldMap;
      setProjectedLabels(next);

      {
        const inv = camera.quaternion.clone().invert();
        // IFC / CAD axes in three.js space: X = +x, Y = -z (north), Z = +y (up)
        const axes: [string, THREE.Vector3][] = [
          ['X', new THREE.Vector3(1, 0, 0)],
          ['Y', new THREE.Vector3(0, 0, -1)],
          ['Z', new THREE.Vector3(0, 1, 0)],
        ];
        const nextCompass = axes.map(([k, v]) => {
          const c = v.clone().applyQuaternion(inv);
          return { k, x: Math.round(c.x * 100) / 100, y: Math.round(-c.y * 100) / 100, z: Math.round(c.z * 100) / 100 };
        });
        setCompass((prev) =>
          prev.length === 3 && prev.every((p, i) => p.x === nextCompass[i].x && p.y === nextCompass[i].y && p.z === nextCompass[i].z)
            ? prev
            : nextCompass
        );
      }

      // Far-away CAD objects: a red ring on them, or an arrow at the screen edge pointing to them.
      // Projected by hand because they lie beyond the far plane at the usual viewing distance.
      const marks: StrayMark[] = [];
      for (const model of s.models) {
        if (!model.visible || !model.strayGroups) continue;
        const activeId = s.activeSheets?.[model.id] ?? null;
        const entries: { id: string; sheetId: string | null; box: THREE.Box3; name: string }[] = model.strayGroups
          .filter((g) => g.id !== activeId)
          .map((g) => ({ id: g.id, sheetId: g.id, box: g.box, name: t.stray.label }));
        if (activeId) entries.push({ id: `${model.id}:main`, sheetId: null, box: model.worldBox, name: t.stray.main });
        for (const g of entries) {
          const c = g.box.getCenter(new THREE.Vector3());
          const pc = c.clone().applyMatrix4(camera.matrixWorldInverse);
          const inFront = pc.z < 0;
          const ndc = c.clone().applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
          // perspective divide (applyMatrix4 divides by w, which flips sign behind the camera)
          let nx = ndc.x;
          let ny = ndc.y;
          if (!inFront) {
            nx = -nx;
            ny = -ny;
          }
          const onScreen = inFront && Math.abs(nx) <= 0.96 && Math.abs(ny) <= 0.92;
          const d = c.distanceTo(camera.position);
          const label = `${formatDistance(d, s.unitSystem)}`;
          if (onScreen) {
            marks.push({ id: g.id, x: ((nx + 1) / 2) * w, y: ((1 - ny) / 2) * h, edge: false, angle: 0, label: `${g.name} · ${label}`, box: g.box, modelId: model.id, sheetId: g.sheetId });
          } else {
            const len = Math.hypot(nx, ny) || 1;
            const dx = nx / len;
            const dy = ny / len;
            const k = Math.min(0.92 / Math.max(Math.abs(dx), 1e-6), 0.86 / Math.max(Math.abs(dy), 1e-6));
            marks.push({
              id: g.id,
              x: ((dx * k + 1) / 2) * w,
              y: ((1 - dy * k) / 2) * h,
              edge: true,
              angle: (Math.atan2(-dy, dx) * 180) / Math.PI,
              label: `${g.name} · ${label}`,
              box: g.box,
              modelId: model.id,
              sheetId: g.sheetId,
            });
          }
        }
      }
      setStrayMarks((prev) => (prev.length === 0 && marks.length === 0 ? prev : marks));
    }

    // Measurement end markers keep a fixed on-screen size: each frame their scale is set from the
    // camera distance, and they turn to face the camera.
    function updateMeasureMarkers(cam: THREE.Camera = camera, cwIn?: number, hIn?: number) {
      const cw = Math.max(1, cwIn ?? renderer.domElement.clientWidth);
      const h = Math.max(1, hIn ?? renderer.domElement.clientHeight);
      // Fat-line materials need the viewport size in CSS pixels to keep their width in pixels.
      measureGroup.traverse((o) => {
        if (o instanceof LineSegments2) (o.material as LineMaterial).resolution.set(cw, h);
      });
      pendingMarker.traverse((o) => {
        if (o instanceof LineSegments2) (o.material as LineMaterial).resolution.set(cw, h);
      });
      for (const ch of [...measureGroup.children, pendingMarker]) {
        const px = ch.userData.screenPx as number | undefined;
        if (!px) continue;
        const dist = cam.position.distanceTo(ch.position);
        const worldPerPx = viewWorldPerPx(dist, h, cam);
        ch.quaternion.copy(cam.quaternion);
        ch.scale.setScalar(px * worldPerPx);
      }
    }

    let lastLabelSync = 0;
    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        if (stateRef.current.navMode === 'orbit') {
          controls.update();
        }
        updateMeasureMarkers();
        moveLabels();
        publishCamDist();
        renderFrame();

        const now = performance.now();
        if (now - lastLabelSync > 45) {
          lastLabelSync = now;
          updateProjectedLabels();
        } else if (!trailingLabelSync) {
          // the last frame of a camera move can fall inside the throttle window: sync once more afterwards so the
          // compass and labels never stay at a stale (slightly tilted) camera state
          trailingLabelSync = window.setTimeout(() => {
            trailingLabelSync = 0;
            if (disposed) return;
            lastLabelSync = performance.now();
            updateProjectedLabels();
          }, 70);
        }

        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    let activeLoopId = 0;
    let lastTime = performance.now();

    const stepMotion = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      let needsMore = false;
      const s = stateRef.current;
      const ref = sceneRefs.current;

      const hasMoveKey = moveKeyHeld(keys);

      if (hasMoveKey && ref) {
        markUserCamera(); // walking is the user's own move: the framing after a load must not override it
        transition.active = false;
        transition.keepOrientation = false;
        needsMore = true;

        const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3.2 : 1.0;
        const speed = s.walkSpeed * boost * dt;

        camera.getWorldDirection(_forward);
        if (s.navMode === 'orbit') {
          _forward.y = 0;
          if (_forward.lengthSq() > 1e-6) _forward.normalize();
          else _forward.set(0, 0, -1);
        }
        _right.crossVectors(_forward, _up).normalize();

        _move.set(0, 0, 0);
        if (keys.has('KeyW') || keys.has('ArrowUp')) _move.add(_forward);
        if (keys.has('KeyS') || keys.has('ArrowDown')) _move.sub(_forward);
        if (keys.has('KeyD') || keys.has('ArrowRight')) _move.add(_right);
        if (keys.has('KeyA') || keys.has('ArrowLeft')) _move.sub(_right);
        if (keys.has('KeyE') || keys.has('Space')) _move.y += 1;
        if (keys.has('KeyQ') || keys.has('KeyC')) _move.y -= 1;

        if (_move.lengthSq() > 0) {
          _move.normalize().multiplyScalar(speed);
          camera.position.add(_move);
          if (s.navMode === 'orbit') {
            controls.target.add(_move);
          }
        }
        requestRender();
      }

      if (transition.active) {
        needsMore = true;
        const lambda = isSoftwareGl ? 18 : 9.5;
        camera.position.x = THREE.MathUtils.damp(
          camera.position.x,
          transition.targetPos.x,
          lambda,
          dt
        );
        camera.position.y = THREE.MathUtils.damp(
          camera.position.y,
          transition.targetPos.y,
          lambda,
          dt
        );
        camera.position.z = THREE.MathUtils.damp(
          camera.position.z,
          transition.targetPos.z,
          lambda,
          dt
        );

        controls.target.x = THREE.MathUtils.damp(
          controls.target.x,
          transition.targetLook.x,
          lambda,
          dt
        );
        controls.target.y = THREE.MathUtils.damp(
          controls.target.y,
          transition.targetLook.y,
          lambda,
          dt
        );
        controls.target.z = THREE.MathUtils.damp(
          controls.target.z,
          transition.targetLook.z,
          lambda,
          dt
        );

        if (s.navMode === 'walk' && ref) {
          if (!transition.keepOrientation) {
            camera.lookAt(controls.target);
            const a = walkAnglesFor(camera);
            ref.walkYaw = a.yaw;
            ref.walkPitch = a.pitch;
          }
        }

        const eps = Math.max(Math.min(0.03, sceneRadius * 0.02), transition.targetPos.distanceTo(transition.targetLook) * 0.002);
        if (
          camera.position.distanceTo(transition.targetPos) < eps &&
          controls.target.distanceTo(transition.targetLook) < eps
        ) {
          camera.position.copy(transition.targetPos);
          controls.target.copy(transition.targetLook);
          transition.active = false;
          transition.keepOrientation = false;
        }
        requestRender();
      }

      if (needsMore) {
        activeLoopId = requestAnimationFrame(stepMotion);
      } else {
        activeLoopId = 0;
      }
    };

    const ensureMotionLoop = () => {
      if (!activeLoopId) {
        lastTime = performance.now();
        activeLoopId = requestAnimationFrame(stepMotion);
      }
    };

    // In a portrait view (a phone) a model is framed by its real outline: the sphere used in wide views leaves most of it empty.
    const portraitDistance = (size: THREE.Vector3, back: THREE.Vector3) =>
      Math.max(boxFitDistance(size, back, camera.fov, camera.aspect) * 1.08, MIN_FIT_DISTANCE);

    const applyCameraCommand = (cmd: Omit<CameraCommand, 'seq'>) => {
      if (cmd.autoSince !== undefined) {
        if (!autoFrameAllowed(cmd.autoSince)) return;
      } else markUserCamera();
      syncSceneScale();
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();

      if (cmd.type === 'viewpoint' && cmd.position && cmd.target) {
        transition.targetPos.set(...cmd.position);
        transition.targetLook.set(...cmd.target);
        if (stateRef.current.orthoMode) {
          // saved views hold the equivalent perspective camera: move it back to the parallel-projection distance
          if (camera.fov > ORTHO_FOV * 1.001) setFovKeepingView(ORTHO_FOV);
          const dir = transition.targetPos.clone().sub(transition.targetLook);
          const d50 = dir.length();
          if (d50 > 1e-9) {
            const h = 2 * d50 * tanHalf(PERSP_FOV);
            transition.targetPos.copy(transition.targetLook).addScaledVector(dir.normalize(), h / (2 * tanHalf(ORTHO_FOV)));
          }
        }
        transition.keepOrientation = false;
        transition.active = true;
      } else if (cmd.type === 'focus-box' && cmd.box) {
        cmd.box.getCenter(center);
        cmd.box.getSize(size);
        // focusing a small element of a building keeps its 1.5 m floor; in a small model the floor shrinks with the model
        const radius = Math.max(size.length() * 0.5, Math.min(1.5, Math.max(MIN_FIT_RADIUS, sceneRadius * 0.05)));
        const fovRad = THREE.MathUtils.degToRad(camera.fov);
        const fitV = radius / Math.sin(fovRad / 2);
        const fitH = fitV / Math.max(camera.aspect, 0.5);
        const dist = Math.max(fitV, fitH) * 1.15;
        transition.targetLook.copy(center);
        // keepView keeps the viewing direction (e.g. stay in top view), only moves over to the box
        const dir = cmd.keepView ? camera.position.clone().sub(controls.target) : new THREE.Vector3(0.68, 0.52, 0.68);
        if (dir.lengthSq() < 1e-12) dir.set(0.68, 0.52, 0.68);
        if (cmd.keepView) dir.normalize();
        if (camera.aspect < 1 && radius <= size.length() * 0.5) {
          dir.normalize();
          transition.targetPos.copy(center).addScaledVector(dir, portraitDistance(size, dir));
        } else {
          transition.targetPos.copy(center).addScaledVector(dir, dist);
        }
        transition.keepOrientation = false;
        transition.active = true;
      } else if (cmd.type === 'focus-measurement' && cmd.box) {
        // First click: slide the view so the measurement is centred (no zoom, no rotation); if it is
        // already centred, the next click zooms in on it. Never turns the camera.
        cmd.box.getCenter(center);
        cmd.box.getSize(size);
        const viewDir = camera.getWorldDirection(new THREE.Vector3());
        const rel = center.clone().sub(camera.position);
        const depth = rel.dot(viewDir);
        const ndc = center.clone().project(camera);
        const centred = depth > 0 && Math.hypot(ndc.x, ndc.y) < 0.12;
        if (centred) {
          const radius = Math.max(size.length() * 0.5, Math.min(1.5, Math.max(MIN_FIT_RADIUS, sceneRadius)));
          const fovRad = THREE.MathUtils.degToRad(camera.fov);
          const fitV = radius / Math.sin(fovRad / 2);
          const fitH = fitV / Math.max(camera.aspect, 0.5);
          const dist = Math.max(fitV, fitH) * 1.15;
          transition.targetLook.copy(center);
          transition.targetPos.copy(center).addScaledVector(viewDir, -dist);
        } else {
          const shift = rel.clone().addScaledVector(viewDir, -depth); // sideways part only
          const minDepth = Math.max(camera.position.distanceTo(controls.target) * 0.5, size.length() * 1.5, Math.min(1.5, sceneRadius));
          const back = depth < minDepth ? minDepth - depth : 0; // behind / too close: push the camera back
          shift.addScaledVector(viewDir, -back);
          transition.targetPos.copy(camera.position).add(shift);
          transition.targetLook.copy(controls.target).add(shift);
        }
        transition.keepOrientation = false;
        transition.active = true;
      } else if (cmd.type === 'focus-point' && cmd.point) {
        center.set(...cmd.point);
        transition.targetLook.copy(center);
        if (cmd.keepView) {
          // keep the viewing direction and distance: only move over to the point
          const dir = camera.position.clone().sub(controls.target);
          if (dir.lengthSq() < 1e-12) dir.set(3.4, 2.3, 3.4);
          transition.targetPos.copy(center).add(dir);
        } else {
          // a small model is shown from nearer, or it would be a dot
          const scale = Math.min(1, Math.max(MIN_FIT_RADIUS, sceneRadius) / 0.5);
          transition.targetPos.copy(center).add(new THREE.Vector3(3.4, 2.3, 3.4).multiplyScalar(scale));
        }
        transition.keepOrientation = false;
        transition.active = true;
      } else if (cmd.type === 'fit') {
        const sceneBox = computeVisibleSceneBox(false);
        // Nothing visible (no models, all hidden): leave the camera untouched.
        if (sceneBox.isEmpty()) return;
        sceneBox.getCenter(center);

        // Compute camera direction vectors from current orientation
        const camBack = new THREE.Vector3(0, 0, 1).applyQuaternion(camera.quaternion).normalize();
        if (Math.abs(camBack.x) < 0.0001 && Math.abs(camBack.z) < 0.0001) {
          camBack.z = camBack.y >= 0 ? 0.001 : -0.001;
          camBack.normalize();
        }
        const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
        const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).normalize();

        const corners = [
          new THREE.Vector3(sceneBox.min.x, sceneBox.min.y, sceneBox.min.z),
          new THREE.Vector3(sceneBox.min.x, sceneBox.min.y, sceneBox.max.z),
          new THREE.Vector3(sceneBox.min.x, sceneBox.max.y, sceneBox.min.z),
          new THREE.Vector3(sceneBox.min.x, sceneBox.max.y, sceneBox.max.z),
          new THREE.Vector3(sceneBox.max.x, sceneBox.min.y, sceneBox.min.z),
          new THREE.Vector3(sceneBox.max.x, sceneBox.min.y, sceneBox.max.z),
          new THREE.Vector3(sceneBox.max.x, sceneBox.max.y, sceneBox.min.z),
          new THREE.Vector3(sceneBox.max.x, sceneBox.max.y, sceneBox.max.z),
        ];

        let fitDistance: number;
        const persCam = camera as THREE.PerspectiveCamera;
        if (persCam.isPerspectiveCamera) {
          const fovRad = THREE.MathUtils.degToRad(persCam.fov || 50);
          const aspect = Math.max(persCam.aspect || 1.0, 0.2);
          const tanHalfFovY = Math.tan(fovRad / 2);
          const tanHalfFovX = tanHalfFovY * aspect;

          let maxRequiredDist = 0;
          for (const corner of corners) {
            const d = corner.clone().sub(center);
            const x = Math.abs(d.dot(camRight));
            const y = Math.abs(d.dot(camUp));
            const z = d.dot(camBack);

            // In camera view space, distance from camera to point along view axis is (D - z).
            // For point to be inside view frustum:
            // y / (D - z) <= tanHalfFovY  =>  D >= z + y / tanHalfFovY
            // x / (D - z) <= tanHalfFovX  =>  D >= z + x / tanHalfFovX
            const reqY = z + y / tanHalfFovY;
            const reqX = z + x / tanHalfFovX;
            const req = Math.max(reqY, reqX);
            if (req > maxRequiredDist) {
              maxRequiredDist = req;
            }
          }

          // 8% margin padding so visible elements fit nicely like AutoCAD/Revit
          fitDistance = Math.max(maxRequiredDist * 1.08, MIN_FIT_DISTANCE);
        } else {
          const orthoCam = camera as unknown as THREE.OrthographicCamera;
          const viewWidth = Math.abs(orthoCam.right - orthoCam.left);
          const viewHeight = Math.abs(orthoCam.top - orthoCam.bottom);

          let maxHalfX = 0;
          let maxHalfY = 0;
          let maxZ = 0;
          for (const corner of corners) {
            const d = corner.clone().sub(center);
            const x = Math.abs(d.dot(camRight));
            const y = Math.abs(d.dot(camUp));
            const z = d.dot(camBack);
            if (x > maxHalfX) maxHalfX = x;
            if (y > maxHalfY) maxHalfY = y;
            if (z > maxZ) maxZ = z;
          }

          const zoomX = (viewWidth / 2) / (Math.max(maxHalfX, MIN_FIT_RADIUS) * 1.08);
          const zoomY = (viewHeight / 2) / (Math.max(maxHalfY, MIN_FIT_RADIUS) * 1.08);
          orthoCam.zoom = Math.min(zoomX, zoomY);
          orthoCam.updateProjectionMatrix();

          fitDistance = Math.max(maxZ + 50, 100);
        }

        if (!Number.isFinite(fitDistance) || !Number.isFinite(center.x + center.y + center.z)) return;
        transition.targetLook.copy(center);
        transition.targetPos.copy(center).addScaledVector(camBack, fitDistance);
        transition.keepOrientation = true;
        transition.active = true;
      } else {
        const sceneBox = computeVisibleSceneBox();
        sceneBox.getCenter(center);
        sceneBox.getSize(size);
        // a part of a few centimetres fills the view like a building does: only a model that is a point gets a floor
        const radius = Math.max(size.length() * 0.5, MIN_FIT_RADIUS);
        const fovRad = THREE.MathUtils.degToRad(camera.fov);
        const fitV = radius / Math.sin(fovRad / 2);
        const fitH = fitV / Math.max(camera.aspect, 0.5);
        const dist = Math.max(fitV, fitH) * 1.06;
        const portrait = camera.aspect < 1 && size.length() * 0.5 >= MIN_FIT_RADIUS;

        transition.targetLook.copy(center);
        transition.keepOrientation = false;
        switch (cmd.type) {
          case 'top': {
            // Look straight down at the current target at the current distance, so pressing
            // "Top" never throws the view somewhere else (use zoom-extents to refit).
            const cur = camera.position.distanceTo(controls.target);
            const keep = !cmd.refit && Number.isFinite(cur) && cur > Math.min(0.5, dist * 0.1) && cur < dist * 4;
            // keep the current heading, snapped to the nearest 90 degrees (a rotated drawing is only straightened)
            const fw = camera.getWorldDirection(new THREE.Vector3());
            let hx = fw.x;
            let hz = fw.z;
            if (Math.hypot(hx, hz) < 0.3) {
              const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
              hx = up.x;
              hz = up.z;
            }
            if (Math.hypot(hx, hz) < 1e-6) {
              hx = 0;
              hz = -1;
            }
            if (cmd.refit) {
              hx = 0;
              hz = -1;
            }
            if (Math.abs(hx) > Math.abs(hz)) {
              hx = Math.sign(hx);
              hz = 0;
            } else {
              hx = 0;
              hz = Math.sign(hz);
            }
            if (keep) {
              transition.targetLook.copy(controls.target);
              transition.targetPos.set(controls.target.x - hx * cur * 1e-4, controls.target.y + cur, controls.target.z - hz * cur * 1e-4);
            } else {
              transition.targetPos.set(center.x, center.y + dist * 1.08, center.z + dist * 1.08 * 1e-4);
              if (portrait) {
                const d = portraitDistance(size, new THREE.Vector3(0, 1, 0));
                transition.targetPos.set(center.x, center.y + d, center.z + d * 1e-4);
              }
            }
            break;
          }
          case 'view-dir': {
            // look from the given direction at the current target, keeping the distance
            const d = new THREE.Vector3(...(cmd.dir ?? [0, 1, 0]));
            if (d.lengthSq() < 1e-9) d.set(0, 1, 0);
            d.normalize();
            if (Math.abs(d.x) < 1e-6 && Math.abs(d.z) < 1e-6) d.z = 0.0005 * Math.sign(d.y || 1); // keep "north up" in top/bottom
            const cur = camera.position.distanceTo(controls.target);
            const keep = Number.isFinite(cur) && cur > Math.min(0.5, dist * 0.1) && cur < dist * 4;
            const len = keep ? cur : dist;
            transition.targetLook.copy(keep ? controls.target : center);
            transition.targetPos.copy(transition.targetLook).addScaledVector(d.normalize(), len);
            break;
          }
          case 'front':
            transition.targetPos.set(center.x, center.y + size.y * 0.12, center.z + dist * 1.02);
            break;
          case 'right':
            transition.targetPos.set(center.x + dist * 1.02, center.y + size.y * 0.12, center.z);
            break;
          case 'iso':
          default: {
            const len = Math.sqrt(0.75 * 0.75 + 0.52 * 0.52 + 0.75 * 0.75);
            const k = (portrait ? portraitDistance(size, new THREE.Vector3(0.75, 0.52, 0.75)) : dist) / len;
            transition.targetPos.set(
              center.x + 0.75 * k,
              center.y + 0.52 * k,
              center.z + 0.75 * k
            );
            break;
          }
        }
        transition.active = true;
      }

      ensureMotionLoop();
    };

    sceneRefs.current = {
      scene,
      camera,
      renderer,
      controls,
      modelsGroup,
      edgeGroup,
      selectionGroup,
      clashGroup,
      measureGroup,
      overlayScene,
      adaptive,
      grid,
      clipPlanes,
      boxPlanes,
      activeClipPlanes: [],
      snapMarker,
      snapTex,
      pendingMarker,
      previewLine,
      pendingPoint: null,
      multiPts: [],
      multiLine,
      hoverPoint: null,
      transition,
      walkYaw: euler.y,
      walkPitch: euler.x,
      edgeMat,
      edgeGeomCache: new WeakMap(),
      edgeLod,
      edgeLodOff: false,
      thicknessCache: new WeakMap(),
      requestRender,
      renderNow: renderFrame,
      renderPlan: (req) => {
        const model = stateRef.current.models.find((m) => m.id === req.modelId);
        if (!model || req.width < 1 || req.height < 1) return null;
        const hidden: [THREE.Object3D, boolean][] = [];
        const rt = new THREE.WebGLRenderTarget(req.width, req.height, { samples: isSoftwareGl ? 0 : 4 });
        const prevTarget = renderer.getRenderTarget();
        const prevBackground = scene.background;
        const prevClear = renderer.getClearColor(new THREE.Color());
        const prevAlpha = renderer.getClearAlpha();
        try {
          // only this model: everything else in the scene (other models, grid, markers, clashes) is off for the picture
          for (const o of scene.children) {
            if (o === modelsGroup || (o as THREE.Light).isLight) continue;
            hidden.push([o, o.visible]);
            o.visible = false;
          }
          for (const m of stateRef.current.models) {
            hidden.push([m.group, m.group.visible]);
            m.group.visible = m.id === req.modelId;
          }
          scene.background = null;
          renderer.setClearColor(0x000000, 0);
          const cam = new THREE.OrthographicCamera(-req.sizeX / 2, req.sizeX / 2, req.sizeZ / 2, -req.sizeZ / 2, 0.1, 1e6);
          const top = Math.max(model.worldBox.max.y, 0) + 10;
          cam.position.set(req.cx, top, req.cz);
          cam.up.set(0, 0, -1);
          cam.lookAt(req.cx, 0, req.cz);
          cam.far = top - Math.min(model.worldBox.min.y, 0) + 100;
          cam.updateProjectionMatrix();
          cam.updateMatrixWorld(true);
          renderer.setRenderTarget(rt);
          renderer.clear();
          renderer.render(scene, cam);
          const rgba = new Uint8Array(req.width * req.height * 4);
          renderer.readRenderTargetPixels(rt, 0, 0, req.width, req.height, rgba);
          // the target is read bottom row first
          const flipped = new Uint8Array(rgba.length);
          const row = req.width * 4;
          for (let y = 0; y < req.height; y++) flipped.set(rgba.subarray((req.height - 1 - y) * row, (req.height - y) * row), y * row);
          const texts: PlanPicture['texts'] = [];
          const v = new THREE.Vector3();
          model.group.updateMatrixWorld(true);
          model.group.traverse((o) => {
            const list = o.userData?.cadTexts as { s: string; o: [number, number, number] }[] | undefined;
            if (!list) return;
            for (const t of list) {
              v.set(t.o[0], t.o[1], t.o[2]).applyMatrix4(o.matrixWorld);
              texts.push({ s: t.s, x: ((v.x - (req.cx - req.sizeX / 2)) / req.sizeX) * req.width, y: ((v.z - (req.cz - req.sizeZ / 2)) / req.sizeZ) * req.height });
            }
          });
          return { width: req.width, height: req.height, rgba: flipped, texts };
        } finally {
          renderer.setRenderTarget(prevTarget);
          rt.dispose();
          scene.background = prevBackground;
          renderer.setClearColor(prevClear, prevAlpha);
          for (const [o, was] of hidden) o.visible = was;
          requestRender();
        }
      },
      captureFrom: (shot) => {
        const w = renderer.domElement.width;
        const h = renderer.domElement.height;
        if (!w || !h || !renderer.domElement.clientWidth) return null;
        const saved = {
          pos: camera.position.clone(),
          quat: camera.quaternion.clone(),
          up: camera.up.clone(),
          fov: camera.fov,
          near: camera.near,
          far: camera.far,
          zoom: camera.zoom,
          aspect: camera.aspect,
        };
        const wasOrtho = stateRef.current.orthoMode;
        const savedViewport = renderer.getViewport(new THREE.Vector4());
        stateRef.current.orthoMode = false; // the parallel-projection upkeep would move this camera back
        try {
          // looking at a part from close by: the field of view of a normal perspective camera, whatever the user has now
          camera.fov = PERSP_FOV;
          camera.zoom = 1;
          const outW = Math.max(1, Math.min(4096, Math.round(shot.width ?? Math.min(w, 1280))));
          const outH = Math.max(1, Math.min(4096, Math.round(shot.height ?? (outW * h) / w)));
          const outAspect = outW / outH;
          const r = Math.max(shot.radius, MIN_FIT_RADIUS);
          const dist = (r / Math.sin(THREE.MathUtils.degToRad(PERSP_FOV) / 2)) * 1.15 * Math.max(1, 1 / Math.max(outAspect, 0.5));
          const center = new THREE.Vector3(...shot.center);
          const dir = new THREE.Vector3(0.68, 0.52, 0.68).normalize();
          camera.position.copy(center).addScaledVector(dir, dist);
          camera.lookAt(center);
          // everything closer than `cut` in front of the centre is cut away by the near plane (a clipping plane would
          // make every material compile its shaders again, twice per picture)
          camera.near = shot.cut !== undefined ? Math.max(1e-6, dist - shot.cut) : Math.max(1e-6, Math.min(saved.near, dist * 0.02));
          camera.far = Math.max(saved.far, dist + sceneRadius * 3);
          camera.aspect = outAspect;
          camera.updateProjectionMatrix();
          camera.updateMatrixWorld(true);
          // Only the corner of the canvas the picture needs is drawn (a small picture costs far less than a full frame),
          // in the picture's own shape; a picture larger than the canvas is drawn as large as fits and scaled up.
          const k = Math.min(1, w / outW, h / outH);
          const rw = Math.max(1, Math.round(outW * k));
          const rh = Math.max(1, Math.round(outH * k));
          const pr = renderer.getPixelRatio();
          renderer.setViewport(0, 0, rw / pr, rh / pr);
          renderer.setScissor(0, 0, rw / pr, rh / pr);
          renderer.setScissorTest(true);
          grid.visible = grid.userData.wanted !== false;
          updateGrid();
          updateBoxVisual();
          applyMarkerScale(camera, rh / pr);
          renderer.render(scene, camera);
          const out = document.createElement('canvas');
          out.width = outW;
          out.height = outH;
          const g = out.getContext('2d');
          if (!g) return null;
          g.drawImage(renderer.domElement, 0, h - rh, rw, rh, 0, 0, outW, outH);
          return out;
        } finally {
          stateRef.current.orthoMode = wasOrtho;
          renderer.setScissorTest(false);
          renderer.setViewport(savedViewport);
          camera.aspect = saved.aspect;
          camera.position.copy(saved.pos);
          camera.quaternion.copy(saved.quat);
          camera.up.copy(saved.up);
          camera.fov = saved.fov;
          camera.near = saved.near;
          camera.far = saved.far;
          camera.zoom = saved.zoom;
          camera.updateProjectionMatrix();
          camera.updateMatrixWorld(true);
          renderFrameCore(); // the buffer shows the user's view again before the page paints
        }
      },
      applyCameraCommand,
      syncSceneScale,
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    controls.addEventListener('change', () => {
      requestRender();
    });
    controls.addEventListener('start', () => {
      markUserCamera();
      transition.active = false;
      transition.keepOrientation = false;
      pointLod.moving = true;
    });
    controls.addEventListener('end', () => {
      // point clouds: draw every point again once the camera rests
      pointLod.moving = false;
      requestRender();
    });

    const isTextInputFocused = () => isTextEntry(document.activeElement);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') altDown = true;
      if (isTextInputFocused()) return;
      // a dialog is in front: the keys are for it (Escape is handled by the dialog)
      if (dialogOpen() && e.code !== 'Escape') return;
      // Space presses the focused button; it must not also fly the camera up
      if (e.code === 'Space' && isPressable(document.activeElement)) return;
      if ((e.code === 'Enter' || e.code === 'NumpadEnter') && stateRef.current.activeTool === 'measure' && s_kind() === 'area' && (sceneRefs.current?.multiPts.length ?? 0) >= 3) {
        e.preventDefault();
        finishMulti();
        return;
      }
      if (e.code === 'Escape') {
        // CAD-style: first Esc cancels a pending measurement / FPS lock, next Esc deselects.
        const ref = sceneRefs.current;
        let cancelled = false;
        if (ref && ref.pendingPoint) {
          resetMeasureInput();
          requestRender();
          updateProjectedLabels();
          cancelled = true;
        }
        if (document.pointerLockElement) {
          document.exitPointerLock();
          cancelled = true;
        }
        if (!cancelled && stateRef.current.selectedElementId) stateRef.current.onSelectElement(null);
        return;
      }
      if (e.code === 'KeyL' && stateRef.current.navMode === 'walk') {
        if (document.pointerLockElement === renderer.domElement) {
          document.exitPointerLock?.();
        } else {
          renderer.domElement.requestPointerLock?.();
        }
        return;
      }
      if (
        e.code === 'Space' &&
        (stateRef.current.navMode === 'walk' || keys.has('KeyW'))
      ) {
        e.preventDefault();
      }
      keys.add(e.code);
      ensureMotionLoop();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') altDown = false;
      keys.delete(e.code);
    };

    const onBlur = () => {
      altDown = false;
      keys.clear();
      isLooking = false;
      activeTouchPointers.clear();
      suppressTouchSelect = false;
    };

    let altDown = false;

    // Extra split views (top/front/side) pick through their own camera and canvas: the pick code below reads the
    // "view" through these helpers, which fall back to the main camera.
    let viewOv = null as { camera: THREE.Camera; el: HTMLElement; target: THREE.Vector3 } | null;
    const vcam = (): THREE.PerspectiveCamera => (viewOv ? viewOv.camera : camera) as THREE.PerspectiveCamera;
    const vrect = () => (viewOv ? viewOv.el : renderer.domElement).getBoundingClientRect();
    const vtarget = () => (viewOv ? viewOv.target : controls.target);
    const viewWorldPerPx = (dist: number, hPx: number, camIn?: THREE.Camera) => {
      const c = camIn ?? (vcam() as unknown as THREE.Camera);
      if ((c as THREE.OrthographicCamera).isOrthographicCamera) {
        const o = c as THREE.OrthographicCamera;
        return (o.top - o.bottom) / o.zoom / Math.max(1, hPx);
      }
      return (2 * Math.tan(THREE.MathUtils.degToRad((c as THREE.PerspectiveCamera).fov / 2)) * dist) / Math.max(1, hPx);
    };
    // The snap marker is a screen-size sprite: its scale depends on the camera that draws it (a parallel camera needs a world size).
    const applyMarkerScale = (c: THREE.Camera, hPx: number) => {
      const h = Math.max(1, hPx);
      const sc = (c as THREE.OrthographicCamera).isOrthographicCamera
        ? ((c as THREE.OrthographicCamera).top - (c as THREE.OrthographicCamera).bottom) / (c as THREE.OrthographicCamera).zoom * (22 / h)
        : (22 / h) * 2 * Math.tan(THREE.MathUtils.degToRad((c as THREE.PerspectiveCamera).fov) / 2);
      snapMarker.scale.set(sc, sc, 1);
    };

    type SnapResult = {
      hit: THREE.Intersection;
      element: IfcElementRecord | null;
      point: THREE.Vector3;
      snapped: boolean;
      /** Hit drawing line (world space) and hit face normal (world), used for perpendicular hints. */
      seg?: { a: THREE.Vector3; b: THREE.Vector3 };
      normal?: THREE.Vector3;
    };

    // Picks the nearest visible 2D drawing line (DWG/DXF) under the pointer; snaps to
    // endpoints and midpoints within a few screen pixels, otherwise to the line itself.
    const pickCadLine = (clientX: number, clientY: number, enableSnap: boolean): SnapResult | null => {
      const lines: THREE.LineSegments[] = [];
      const lineModel = new Map<THREE.Object3D, LoadedIfcModel>();
      const textMeshes: { mesh: THREE.Object3D; model: LoadedIfcModel }[] = [];
      for (const m of stateRef.current.models) {
        if (!m.visible) continue;
        for (const child of m.group.children) {
          if (child.userData.cadLayer === undefined || !child.visible) continue;
          if ((child as THREE.LineSegments).isLineSegments) {
            lines.push(child as THREE.LineSegments);
            lineModel.set(child, m);
          } else if (child.userData.cadTexts) textMeshes.push({ mesh: child, model: m });
        }
      }
      if (lines.length === 0 && textMeshes.length === 0) return null;
      const rect = vrect();
      const h = Math.max(1, rect.height);
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, vcam());
      // Pixel size in the world at the depth of the drawing itself. The orbit target can sit far nearer than a
      // flat drawing (after zoom-to-cursor), which made the pick radius collapse to nothing on big drawings.
      let camDist = vcam().position.distanceTo(vtarget());
      if (lines.length > 0) {
        const g = lines[0].geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        if (g.boundingBox) {
          const wb = g.boundingBox.clone().applyMatrix4(lines[0].matrixWorld);
          const sz = wb.getSize(new THREE.Vector3());
          if (sz.y < Math.max(sz.x, sz.z) * 0.02) {
            const fwd = vcam().getWorldDirection(new THREE.Vector3());
            const t = ((wb.min.y + wb.max.y) / 2 - vcam().position.y) / (Math.abs(fwd.y) > 1e-6 ? fwd.y : NaN);
            if (Number.isFinite(t) && t > 1e-4) camDist = t; // distance along the view axis to the drawing plane
          }
        }
      }
      const worldPerPx = viewWorldPerPx(camDist, h);
      const prevThr = raycaster.params.Line.threshold;
      raycaster.params.Line.threshold = worldPerPx * 8;
      const refClip = sceneRefs.current;
      const planes = stateRef.current.sectionEnabled && refClip ? refClip.activeClipPlanes : [];
      let best: THREE.Intersection | null = null;
      for (const line of lines) {
        const out: THREE.Intersection[] = [];
        THREE.LineSegments.prototype.raycast.call(line, raycaster, out);
        for (const o of out) {
          if (planes.length && !planes.every((p) => p.distanceToPoint(o.point) >= -0.01)) continue;
          if (!best || o.distanceToRay! < best.distanceToRay!) best = o;
        }
      }
      raycaster.params.Line.threshold = prevThr;
      if (!best && !enableSnap) {
        // selection click on drawing text: the pointer inside a text line's rectangle
        const rect2 = vrect();
        const toPx = (v: THREE.Vector3) => {
          const p = v.clone().project(vcam());
          if (p.z > 1 || p.z < -1) return null;
          return { x: rect2.left + ((p.x + 1) / 2) * rect2.width, y: rect2.top + ((1 - p.y) / 2) * rect2.height };
        };
        for (const { mesh, model } of textMeshes) {
          if (!model.pickEntity) continue;
          const items = mesh.userData.cadTexts as { s: string; o: number[]; x: number[]; y: number[]; ha: number; e?: number }[];
          for (const t of items) {
            if (t.e === undefined) continue;
            const w = Math.max(1, t.s.length * 0.6);
            const sx = t.ha === 1 ? -w / 2 : t.ha === 2 ? -w : 0;
            const corner = (a: number, b: number) =>
              new THREE.Vector3(
                t.o[0] + t.x[0] * (sx + a) + t.y[0] * b,
                t.o[1] + t.x[1] * (sx + a) + t.y[1] * b,
                t.o[2] + t.x[2] * (sx + a) + t.y[2] * b
              )
                .multiplyScalar(mesh.scale.x)
                .add(mesh.position);
            const p0 = toPx(corner(0, 0));
            const p1 = toPx(corner(w, 1));
            if (!p0 || !p1) continue;
            const minX = Math.min(p0.x, p1.x) - 4;
            const maxX = Math.max(p0.x, p1.x) + 4;
            const minY = Math.min(p0.y, p1.y) - 4;
            const maxY = Math.max(p0.y, p1.y) + 4;
            if (clientX >= minX && clientX <= maxX && clientY >= minY && clientY <= maxY) {
              const element = model.pickEntity(t.e);
              if (element) {
                const c = element.worldBox.getCenter(new THREE.Vector3());
                const hit = { distance: vcam().position.distanceTo(c), point: c, object: mesh } as unknown as THREE.Intersection;
                return { hit, element, point: c, snapped: false };
              }
            }
          }
        }
        return null;
      }
      if (!best) return null;
      const pt = best.point.clone();
      let snapped = false;
      const line = best.object as THREE.LineSegments;
      const posAttr = line.geometry.getAttribute('position');
      if (enableSnap && posAttr && typeof best.index === 'number') {
        const a = new THREE.Vector3().fromBufferAttribute(posAttr, best.index).applyMatrix4(line.matrixWorld);
        const b = new THREE.Vector3().fromBufferAttribute(posAttr, best.index + 1).applyMatrix4(line.matrixWorld);
        const mid = a.clone().add(b).multiplyScalar(0.5);
        const snapR = worldPerPx * 14;
        let bd = snapR;
        for (const c of [a, b, mid]) {
          const d = c.distanceTo(pt);
          if (d < bd) {
            bd = d;
            pt.copy(c);
            snapped = true;
          }
        }
      }
      let element: IfcElementRecord | null = null;
      const pm = lineModel.get(line);
      const segEnt = line.userData.segEnt as Uint32Array | undefined;
      if (pm?.pickEntity && segEnt && typeof best.index === 'number') {
        const ent = segEnt[Math.floor(best.index / 2)];
        if (ent !== undefined) element = pm.pickEntity(ent);
      }
      return { hit: best, element, point: pt, snapped, seg: posAttr && typeof best.index === 'number' ? { a: new THREE.Vector3().fromBufferAttribute(posAttr, best.index).applyMatrix4(line.matrixWorld), b: new THREE.Vector3().fromBufferAttribute(posAttr, best.index + 1).applyMatrix4(line.matrixWorld) } : undefined };
    };

    // Picks the point of a point cloud nearest to the pointer (within a few pixels); the point itself is the snap.
    const pickPoint = (clientX: number, clientY: number): SnapResult | null => {
      const clouds: { pts: THREE.Points; model: LoadedIfcModel }[] = [];
      for (const m of stateRef.current.models) {
        if (!m.visible || !m.pointCloud) continue;
        for (const child of m.group.children) {
          if (child.userData.pointCloud && child.visible) clouds.push({ pts: child as THREE.Points, model: m });
        }
      }
      if (clouds.length === 0) return null;
      const rect = vrect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      vcam().updateMatrixWorld();
      const refClip = sceneRefs.current;
      const planes = stateRef.current.sectionEnabled && refClip ? refClip.activeClipPlanes : [];
      const radius = Math.max(8, (clouds[0].model.pointCloud?.size ?? 2) * 3);
      const v = new THREE.Vector3();
      const camPos = vcam().position;
      let best: { pts: THREE.Points; model: LoadedIfcModel; i: number; d2: number; depth: number } | null = null;
      const vp = new THREE.Matrix4();
      for (const { pts, model } of clouds) {
        pts.updateMatrixWorld();
        vp.multiplyMatrices(vcam().projectionMatrix, vcam().matrixWorldInverse).multiply(pts.matrixWorld);
        const e = vp.elements;
        const arr = pts.geometry.getAttribute('position').array as Float32Array;
        const n = Math.min(arr.length / 3, 2_000_000);
        for (let i = 0; i < n; i++) {
          const x = arr[3 * i];
          const y = arr[3 * i + 1];
          const z = arr[3 * i + 2];
          const w = e[3] * x + e[7] * y + e[11] * z + e[15];
          if (w <= 0) continue;
          const nx = (e[0] * x + e[4] * y + e[8] * z + e[12]) / w;
          const ny = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w;
          const sx = ((nx + 1) / 2) * rect.width;
          const sy = ((1 - ny) / 2) * rect.height;
          const dx = sx - px;
          const dy = sy - py;
          const d2 = dx * dx + dy * dy;
          if (d2 > radius * radius) continue;
          if (planes.length) {
            v.set(x, y, z).applyMatrix4(pts.matrixWorld);
            if (!planes.every((p) => p.distanceToPoint(v) >= -0.01)) continue;
          }
          // prefer the closer-to-camera point among those inside the radius, then the pixel-closest
          if (!best || w < best.depth * 0.999 || (Math.abs(w - best.depth) <= best.depth * 0.001 && d2 < best.d2)) {
            best = { pts, model, i, d2, depth: w };
          }
        }
      }
      if (!best) return null;
      const arr = best.pts.geometry.getAttribute('position').array as Float32Array;
      const pt = new THREE.Vector3(arr[3 * best.i], arr[3 * best.i + 1], arr[3 * best.i + 2]).applyMatrix4(best.pts.matrixWorld);
      const ent = (best.pts.userData.firstId as number) + best.i;
      const element = best.model.pickEntity ? best.model.pickEntity(ent) : null;
      const hit = { distance: camPos.distanceTo(pt), point: pt.clone(), object: best.pts } as unknown as THREE.Intersection;
      return { hit, element, point: pt, snapped: true };
    };

    const raycastWithSnap = (
      clientX: number,
      clientY: number,
      enableVertexSnap: boolean
    ): SnapResult | null => {
      const meshRes = raycastMeshWithSnap(clientX, clientY, enableVertexSnap);
      const cadRes = pickCadLine(clientX, clientY, enableVertexSnap && !altDown);
      const ptRes = pickPoint(clientX, clientY);
      let res = meshRes;
      for (const cand of [cadRes, ptRes]) {
        if (!cand) continue;
        if (!res || cand.hit.distance < res.hit.distance - Math.min(0.001, sceneRadius * 0.001)) res = cand;
      }
      return res;
    };

    const raycastMeshWithSnap = (
      clientX: number,
      clientY: number,
      enableVertexSnapRequested: boolean
    ): SnapResult | null => {
      // Alt held: snapping is off, the plain surface point is used
      const enableVertexSnap = enableVertexSnapRequested && !altDown;
      const rect = vrect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, vcam());

      const batchLookup = new Map<THREE.Object3D, { model: LoadedIfcModel; entry: ModelBatchEntry }>();
      const allBatches: THREE.BatchedMesh[] = [];
      for (const m of stateRef.current.models) {
        if (!m.visible) continue;
        for (const entry of m.batches) {
          allBatches.push(entry.mesh);
          batchLookup.set(entry.mesh, { model: m, entry });
        }
      }
      const batchMeshes = batchesOnRay(raycaster, allBatches);

      if (batchMeshes.length === 0) return null;
      const hits = raycaster.intersectObjects(batchMeshes, false);
      if (hits.length === 0) return null;

      let hit = hits[0];
      const refForClip = sceneRefs.current;
      if (stateRef.current.sectionEnabled && refForClip && refForClip.activeClipPlanes.length > 0) {
        const valid = hits.find((h) =>
          refForClip.activeClipPlanes.every((p) => p.distanceToPoint(h.point) >= -0.01)
        );
        if (!valid) return null;
        hit = valid;
      }

      let foundElement: IfcElementRecord | null = null;
      const meta = batchLookup.get(hit.object);
      if (meta && typeof hit.batchId === 'number') {
        const expressID = meta.entry.instanceToExpressId.get(hit.batchId);
        if (expressID !== undefined) {
          foundElement = meta.model.elements.get(expressID) ?? null;
        }
      }

      const pt = hit.point.clone();
      let snapped = false;

      if (enableVertexSnap && hit.face && hit.object instanceof THREE.Mesh) {
        const geom = hit.object.geometry;
        const posAttr = geom.getAttribute('position');
        if (posAttr) {
          if (hit.object instanceof THREE.BatchedMesh && typeof hit.batchId === 'number') {
            hit.object.getMatrixAt(hit.batchId, _instMat);
            _instMat.premultiply(hit.object.matrixWorld);
          } else {
            _instMat.copy(hit.object.matrixWorld);
          }

          const camDist = vcam().position.distanceTo(hit.point);
          // snap radius in screen pixels (12 px), so zoomed-in small parts can still be hit on their surface
          const pxH = Math.max(1, rect.height);
          let bestDist = viewWorldPerPx(camDist, pxH) * 12;
          const idx = [hit.face.a, hit.face.b, hit.face.c];
          for (const vi of idx) {
            _vecA.fromBufferAttribute(posAttr, vi).applyMatrix4(_instMat);
            const d = _vecA.distanceTo(hit.point);
            if (d < bestDist) {
              bestDist = d;
              pt.copy(_vecA);
              snapped = true;
            }
          }
        }
      }

      let normal: THREE.Vector3 | undefined;
      if (enableVertexSnap && hit.face && hit.object instanceof THREE.Mesh) {
        if (hit.object instanceof THREE.BatchedMesh && typeof hit.batchId === 'number') {
          hit.object.getMatrixAt(hit.batchId, _instMat);
          _instMat.premultiply(hit.object.matrixWorld);
        } else _instMat.copy(hit.object.matrixWorld);
        normal = hit.face.normal.clone().transformDirection(_instMat);
      }
      return { hit, element: foundElement, point: pt, snapped, normal };
    };

    // Smart hints while measuring: with a first point set, the foot of the perpendicular on the hovered line or
    // face is offered as a snap, only when the cursor is already close to it (so the cursor does not jump around).
    let pendingNormal: THREE.Vector3 | null = null;
    const measureSnap = (clientX: number, clientY: number): (SnapResult & { hint: string | null }) | null => {
      const res = raycastWithSnap(clientX, clientY, true);
      if (!res) return null;
      const ref = sceneRefs.current;
      const pending = ref?.pendingPoint;
      if (!pending || res.snapped) return { ...res, hint: null };
      const rect = vrect();
      const toPx = (v: THREE.Vector3) => {
        const p = v.clone().project(vcam());
        return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height, ok: p.z > -1 && p.z < 1 };
      };
      let cand: THREE.Vector3 | null = null;
      let hint: string | null = null;
      if (res.seg) {
        const ab = res.seg.b.clone().sub(res.seg.a);
        const l2 = ab.lengthSq();
        if (l2 > 1e-12) {
          const t = pending.clone().sub(res.seg.a).dot(ab) / l2;
          if (t > 0.001 && t < 0.999) {
            cand = res.seg.a.clone().addScaledVector(ab, t);
            hint = 'perp';
          }
        }
      } else if (res.normal) {
        const n = res.normal;
        const d = pending.clone().sub(res.point).dot(n);
        cand = pending.clone().addScaledVector(n, -d);
        hint = pendingNormal && Math.abs(pendingNormal.dot(n)) > 0.995 ? 'shortest' : 'perp';
      }
      if (cand && hint) {
        const pc = toPx(cand);
        if (pc.ok && Math.hypot(pc.x - clientX, pc.y - clientY) < 14 && cand.distanceTo(pending) > Math.min(1e-4, sceneRadius * 0.001)) {
          return { ...res, point: cand, snapped: true, hint };
        }
      }
      return { ...res, hint: null };
    };

    // Clicks and hovers in the extra split views run the very same select / measure / snap code, through that view's camera.
    const extMoveListeners = new Set<(e: PointerEvent) => void>();
    const extraBg = new WeakMap<THREE.WebGLRenderer, THREE.FramebufferTexture>();
    const extraViews = new Map<EventTarget, { camera: THREE.Camera; el: HTMLElement; target: THREE.Vector3 }>();
    const withView = <E extends Event>(fn: (e: E) => void) => (e: E) => {
      const v = e.target ? extraViews.get(e.target) : undefined;
      if (!v) {
        fn(e);
        return;
      }
      viewOv = v;
      try {
        fn(e);
      } finally {
        viewOv = null;
      }
    };
    // The measure tool's hover: the snap marker, the preview line and the snap hint at a screen position.
    const updateMeasureHover = (clientX: number, clientY: number) => {
      const ref = sceneRefs.current;
      if (!ref) return;
      const res = measureSnap(clientX, clientY);
      if (res) {
        ref.hoverPoint = res.point;
        ref.snapMarker.position.copy(res.point);
        ref.snapMarker.visible = true;
        (ref.snapMarker.material as THREE.SpriteMaterial).map = res.snapped
          ? ref.snapTex.vertex
          : ref.snapTex.surface;
        // ~22 px square on screen regardless of distance
        applyMarkerScale(vcam(), vrect().height);
        setSnapKind(res.snapped ? 'vertex' : 'surface');
        setSnapHint(res.hint);

        if (ref.pendingPoint) {
          const arr = ref.previewLine.geometry.getAttribute(
            'position'
          ) as THREE.BufferAttribute;
          arr.setXYZ(0, ref.pendingPoint.x, ref.pendingPoint.y, ref.pendingPoint.z);
          arr.setXYZ(1, res.point.x, res.point.y, res.point.z);
          arr.needsUpdate = true;
          ref.previewLine.computeLineDistances();
          ref.previewLine.visible = true;
          if (ref.multiPts.length > 0) syncMultiLine(res.point);
        }
      } else {
        ref.hoverPoint = null;
        ref.snapMarker.visible = false;
        ref.previewLine.visible = false;
        setSnapKind('none');
        setSnapHint(null);
      }
      requestRender();
      updateProjectedLabels();
    };

    // Touch measuring: press and hold (without moving) shows a loupe above the finger and keeps the camera still; the
    // marker follows the finger, and the point is placed where the finger is lifted.
    const touchHold = { id: -1, x0: 0, y0: 0, active: false, timer: 0, lastLoupe: 0 };
    let loupeEl: HTMLCanvasElement | null = null;
    const LOUPE = 120;
    const hideLoupe = () => {
      if (loupeEl) loupeEl.style.display = 'none';
    };
    const updateLoupe = (cx: number, cy: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (!loupeEl) {
        loupeEl = document.createElement('canvas');
        loupeEl.dataset.testid = 'measure-loupe';
        loupeEl.setAttribute('data-testid', 'measure-loupe');
        const st = loupeEl.style;
        st.position = 'absolute';
        st.pointerEvents = 'none';
        st.zIndex = '40';
        st.width = `${LOUPE}px`;
        st.height = `${LOUPE}px`;
        st.borderRadius = '50%';
        st.border = '2px solid #38bdf8';
        st.boxShadow = '0 4px 18px rgba(0,0,0,0.55)';
        st.background = '#0b1220';
        container.appendChild(loupeEl);
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (loupeEl.width !== Math.round(LOUPE * dpr)) {
        loupeEl.width = Math.round(LOUPE * dpr);
        loupeEl.height = Math.round(LOUPE * dpr);
      }
      renderFrame(); // a fresh picture is in the buffer now, drawn from straight away
      const pr = renderer.getPixelRatio();
      const src = LOUPE / 3; // 3 x magnification
      const ctx = loupeEl.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, loupeEl.width, loupeEl.height);
      try {
        ctx.drawImage(renderer.domElement, (cx - rect.left - src / 2) * pr, (cy - rect.top - src / 2) * pr, src * pr, src * pr, 0, 0, loupeEl.width, loupeEl.height);
      } catch {
        /* the buffer was not readable: the loupe stays empty */
      }
      // the finger's spot
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 1.5 * dpr;
      const m = loupeEl.width / 2;
      const g = 6 * dpr;
      ctx.beginPath();
      ctx.moveTo(m - 18 * dpr, m);
      ctx.lineTo(m - g, m);
      ctx.moveTo(m + g, m);
      ctx.lineTo(m + 18 * dpr, m);
      ctx.moveTo(m, m - 18 * dpr);
      ctx.lineTo(m, m - g);
      ctx.moveTo(m, m + g);
      ctx.lineTo(m, m + 18 * dpr);
      ctx.stroke();
      const cr = container.getBoundingClientRect();
      const left = Math.min(Math.max(cx - cr.left - LOUPE / 2, 4), cr.width - LOUPE - 4);
      let top = cy - cr.top - LOUPE - 56; // above the finger
      if (top < 4) top = cy - cr.top + 56; // not enough room above: below it
      loupeEl.style.left = `${left}px`;
      loupeEl.style.top = `${top}px`;
      loupeEl.style.display = 'block';
    };
    const cancelHold = () => {
      window.clearTimeout(touchHold.timer);
      touchHold.timer = 0;
      if (touchHold.active) controls.enabled = true;
      touchHold.active = false;
      touchHold.id = -1;
      hideLoupe();
    };
    const onExtraDown = (e: PointerEvent) => {
      if (!e.target || !extraViews.has(e.target)) return;
      pointerDownPos = { x: e.clientX, y: e.clientY };
      pointerDownTime = performance.now();
    };
    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
      pointerDownTime = performance.now();
      if (e.button === 2 && e.pointerType !== 'touch' && stateRef.current.navMode !== 'walk') {
        // Pan speed follows the orbit-target distance; after zoom-to-cursor/damping that can be far nearer than the
        // geometry. Slide the target along the view axis to the depth of the object under the cursor so a drag
        // moves the picked point 1:1 with the pointer (the view itself does not change).
        const hit = pickCadLine(e.clientX, e.clientY, false) ?? raycastMeshWithSnap(e.clientX, e.clientY, false) ?? pickPoint(e.clientX, e.clientY);
        if (hit) {
          const fwd = camera.getWorldDirection(_vecA);
          const depth = hit.point.clone().sub(camera.position).dot(fwd);
          if (depth > camera.near) {
            controls.target.copy(camera.position).addScaledVector(fwd, depth);
            lastHitDepth = depth;
          }
        } else {
          ensureTargetDepth(camera.getWorldDirection(new THREE.Vector3()), camera.position.distanceTo(controls.target), e.clientX, e.clientY, true);
        }
      }
      if (e.pointerType === 'touch') {
        activeTouchPointers.add(e.pointerId);
        if (activeTouchPointers.size >= 2) {
          suppressTouchSelect = true;
        }
        cancelHold();
        if (activeTouchPointers.size === 1 && stateRef.current.activeTool === 'measure' && stateRef.current.navMode !== 'walk' && e.button === 0) {
          touchHold.id = e.pointerId;
          touchHold.x0 = e.clientX;
          touchHold.y0 = e.clientY;
          touchHold.timer = window.setTimeout(() => {
            touchHold.timer = 0;
            if (touchHold.id !== e.pointerId || activeTouchPointers.size !== 1) return;
            touchHold.active = true;
            controls.enabled = false; // the view stays still while the finger places the point
            updateMeasureHover(touchHold.x0, touchHold.y0);
            updateLoupe(touchHold.x0, touchHold.y0);
            try {
              navigator.vibrate?.(8);
            } catch {
              /* no haptics */
            }
          }, 260);
        }
      }
      // Shift + drag is a box selection, also in Walk mode: the drag does not turn the view then
      if (stateRef.current.navMode === 'walk' && !document.pointerLockElement && e.button === 0 && (!e.shiftKey || walkingNow())) {
        isLooking = true;
        lastLookPos = { x: e.clientX, y: e.clientY };
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const s = stateRef.current;
      const ref = sceneRefs.current;
      if (!ref) return;

      let pInside = false;
      {
        const rect = vrect();
        const inside =
          e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
        pInside = inside;
        // pointerPos belongs to the main view only (wheel retargeting, walk keys)
        pointerPos.current = inside && !viewOv ? { x: e.clientX - rect.left, y: e.clientY - rect.top } : null;
        const nowT = performance.now();
        if (s.measurements.length > 0 && nowT - lastLabelUpdate.current > 70) {
          lastLabelUpdate.current = nowT;
          updateProjectedLabels();
        }
      }

      if (e.pointerType === 'touch' && !viewOv && touchHold.id === e.pointerId) {
        if (!touchHold.active) {
          // moved before the hold time: it is a view gesture (orbit / pan), not a measuring one
          if (Math.hypot(e.clientX - touchHold.x0, e.clientY - touchHold.y0) > 8) cancelHold();
        } else {
          const nowL = performance.now();
          if (nowL - touchHold.lastLoupe >= 30) {
            touchHold.lastLoupe = nowL;
            updateMeasureHover(e.clientX, e.clientY);
            updateLoupe(e.clientX, e.clientY);
          }
          return;
        }
      }

      if (s.navMode === 'walk' && !viewOv) {
        let dx = 0;
        let dy = 0;
        if (document.pointerLockElement === renderer.domElement) {
          dx = e.movementX;
          dy = e.movementY;
        } else if (isLooking) {
          dx = e.clientX - lastLookPos.x;
          dy = e.clientY - lastLookPos.y;
          lastLookPos = { x: e.clientX, y: e.clientY };
        }
        if (dx !== 0 || dy !== 0) {
          // dragging turns the view by the same angle per pixel as the orbit drag (one full turn per viewport height at
          // rotateSpeed 1); pointer-lock mouse look keeps the finer game-style sensitivity
          const sens = document.pointerLockElement === renderer.domElement
            ? 0.0026
            : (2 * Math.PI * controls.rotateSpeed) / Math.max(1, renderer.domElement.clientHeight);
          ref.walkYaw -= dx * sens;
          ref.walkPitch = THREE.MathUtils.clamp(
            ref.walkPitch - dy * sens,
            -Math.PI / 2 + 0.05,
            Math.PI / 2 - 0.05
          );
          camera.quaternion.setFromEuler(
            new THREE.Euler(ref.walkPitch, ref.walkYaw, 0, 'YXZ')
          );
          requestRender();
        }
      }

      if (s.showCoords && s.navMode !== 'walk' && !isLooking && e.buttons === 0) {
        const nowC = performance.now();
        if (nowC - lastCoordTime >= 90) {
          lastCoordTime = nowC;
          if (!pInside) {
            s.onCursorCoords?.(null);
          } else {
            const hit = pickCadLine(e.clientX, e.clientY, false) ?? raycastMeshWithSnap(e.clientX, e.clientY, false) ?? pickPoint(e.clientX, e.clientY);
            if (hit) {
              s.onCursorCoords?.({ x: hit.point.x, y: hit.point.y, z: hit.point.z, modelId: hit.element?.modelId ?? null });
            } else {
              s.onCursorCoords?.(null);
            }
          }
        }
      }

      if (s.activeTool === 'measure' && !isLooking) {
        const now = performance.now();
        if (now - lastHoverTime < 45) return;
        lastHoverTime = now;
        updateMeasureHover(e.clientX, e.clientY);
      } else if (ref.snapMarker.visible) {
        ref.snapMarker.visible = false;
        setSnapKind('none');
        requestRender();
      }
    };

    const resetMeasureInput = () => {
      const r = sceneRefs.current;
      if (!r) return;
      r.pendingPoint = null;
      r.multiPts = [];
      r.multiLine.visible = false;
      r.pendingMarker.visible = false;
      r.previewLine.visible = false;
    };
    const syncMultiLine = (hover?: THREE.Vector3 | null) => {
      const r = sceneRefs.current;
      if (!r) return;
      const pts = r.multiPts.slice();
      if (hover && pts.length > 0) pts.push(hover);
      if (s_kind() === 'area' && pts.length >= 3) pts.push(pts[0]);
      if (pts.length < 2) {
        r.multiLine.visible = false;
        return;
      }
      r.multiLine.geometry.dispose();
      r.multiLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
      r.multiLine.visible = true;
    };
    const s_kind = () => stateRef.current.measureKind ?? 'distance';
    // models of the elements the current measurement's points were picked on
    const pickedModelIds = new Set<string>();
    const notePick = (res: { element: IfcElementRecord | null }) => {
      if (res.element?.modelId) pickedModelIds.add(res.element.modelId);
    };
    const takePicked = (): string[] | undefined => {
      const ids = pickedModelIds.size > 0 ? [...pickedModelIds] : undefined;
      pickedModelIds.clear();
      return ids;
    };
    const finishMulti = () => {
      const r = sceneRefs.current;
      if (!r) return;
      const kind = s_kind();
      const pts = r.multiPts.map((v) => [v.x, v.y, v.z] as [number, number, number]);
      if (kind === 'angle' && pts.length === 3) {
        stateRef.current.onAddMeasurement({
          kind: 'angle', points: pts, p1: pts[0], p2: pts[1], angleDeg: angleAt(pts[0], pts[1], pts[2]),
          distance: 0, dx: 0, dy: 0, dz: 0, modelIds: takePicked(),
        });
      } else if (kind === 'area' && pts.length >= 3) {
        stateRef.current.onAddMeasurement({
          kind: 'area', points: pts, p1: pts[0], p2: pts[1], area: polygonArea(pts),
          distance: polygonPerimeter(pts), dx: 0, dy: 0, dz: 0, modelIds: takePicked(),
        });
      }
      resetMeasureInput();
      r.requestRender();
      updateProjectedLabels();
    };

    const onPointerUp = (e: PointerEvent) => {
      isLooking = false;
      const holdPlace = e.pointerType === 'touch' && !viewOv && touchHold.active && touchHold.id === e.pointerId;
      if (e.pointerType === 'touch' && touchHold.id === e.pointerId) cancelHold();
      let skipTouchAction = false;
      if (e.pointerType === 'touch') {
        activeTouchPointers.delete(e.pointerId);
        skipTouchAction = suppressTouchSelect;
        if (activeTouchPointers.size === 0) {
          suppressTouchSelect = false;
        }
      }
      if (suppressNextUp) {
        suppressNextUp = false;
        return;
      }
      if (skipTouchAction) return;
      if (e.target !== (viewOv ? viewOv.el : renderer.domElement)) return;
      const distMoved = Math.hypot(
        e.clientX - pointerDownPos.x,
        e.clientY - pointerDownPos.y
      );
      if (distMoved > 6 && !holdPlace) return;

      const s = stateRef.current;
      const ref = sceneRefs.current;
      if (!ref) return;

      // Double middle-click (dupla görgőkattintás -> Zoom Extents)
      if (viewOv && e.button === 1) return; // middle drag pans an extra view
      if (e.button === 1) {
        const now = performance.now();
        if (now - lastMiddleClickTime < 420) {
          lastMiddleClickTime = 0;
          applyCameraCommand({ type: 'fit' });
        } else {
          lastMiddleClickTime = now;
        }
        return;
      }

      if (e.button === 2 && s.activeTool === 'measure' && ref.pendingPoint) {
        resetMeasureInput();
        requestRender();
        updateProjectedLabels();
        return;
      }

      // Touchpad double two-finger tap (browsers emit button === 2 on two-finger touchpad tap)
      if (viewOv && e.button === 2) return;
      if (e.button === 2) {
        const now = performance.now();
        if (now - pointerDownTime < 350) {
          if (now - lastRightTapTime < 450) {
            lastRightTapTime = 0;
            applyCameraCommand({ type: 'fit' });
          } else {
            lastRightTapTime = now;
          }
        }
        return;
      }

      if (e.button !== 0) return;

      // a run-time module's tool takes the click (placing a head, a pipe point, ...)
      for (const fn of extClickIntercepts) if (fn(e)) return;

      // Click on an existing measurement line: tell the app (opens the Measure tab, flashes the entry)
      if (s.activeTool !== 'measure' && s.measurements.length > 0 && s.onPickMeasurement) {
        const rect = vrect();
        const toPx = (p: [number, number, number]) => {
          const v = new THREE.Vector3(p[0], p[1], p[2]).project(vcam());
          if (v.z > 1 || v.z < -1) return null;
          return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
        };
        let bestId: string | null = null;
        let bestD = 9;
        for (const m of s.measurements) {
          const pts = m.points && m.points.length >= 3 ? m.points : [m.p1, m.p2];
          const nSeg = m.kind === 'area' ? pts.length : pts.length - 1;
          for (let i = 0; i < nSeg; i++) {
            const a = toPx(pts[i]);
            const b = toPx(pts[(i + 1) % pts.length]);
            if (!a || !b) continue;
            const abx = b.x - a.x, aby = b.y - a.y;
            const l2 = abx * abx + aby * aby;
            const tt = l2 > 0 ? Math.max(0, Math.min(1, ((e.clientX - a.x) * abx + (e.clientY - a.y) * aby) / l2)) : 0;
            const d = Math.hypot(e.clientX - (a.x + abx * tt), e.clientY - (a.y + aby * tt));
            if (d < bestD) {
              bestD = d;
              bestId = m.id;
            }
          }
        }
        if (bestId) {
          s.onPickMeasurement(bestId);
          return;
        }
      }

      if (s.activeTool === 'measure') {
        const res = measureSnap(e.clientX, e.clientY);
        if (!res) return;

        const mk = s_kind();
        if (mk !== 'distance') {
          const pt = res.point.clone();
          const first = ref.multiPts[0];
          if (mk === 'area' && ref.multiPts.length >= 3 && first) {
            // closing: click on (or very near on screen) the first point
            const rect = vrect();
            const f = first.clone().project(vcam());
            const fx = rect.left + ((f.x + 1) / 2) * rect.width;
            const fy = rect.top + ((1 - f.y) / 2) * rect.height;
            if (Math.hypot(e.clientX - fx, e.clientY - fy) < 12) {
              finishMulti();
              return;
            }
          }
          const last = ref.multiPts[ref.multiPts.length - 1];
          if (last && last.distanceTo(pt) < Math.min(1e-4, sceneRadius * 0.001)) {
            // a double-click adds the same point twice: treat the repeat as "finish" for areas
            if (mk === 'area' && ref.multiPts.length >= 3) finishMulti();
            return;
          }
          if (ref.multiPts.length === 0) pickedModelIds.clear();
          notePick(res);
          ref.multiPts.push(pt);
          ref.pendingPoint = pt.clone();
          ref.pendingMarker.position.copy(pt);
          ref.pendingMarker.visible = true;
          syncMultiLine(null);
          if (mk === 'angle' && ref.multiPts.length === 3) {
            finishMulti();
            return;
          }
          requestRender();
          updateProjectedLabels();
          return;
        }

        if (!ref.pendingPoint) {
          pickedModelIds.clear();
          notePick(res);
          ref.pendingPoint = res.point.clone();
          pendingNormal = res.normal ? res.normal.clone() : null;
          ref.pendingMarker.position.copy(res.point);
          ref.pendingMarker.visible = true;
          requestRender();
        } else {
          const p1 = ref.pendingPoint.clone();
          const p2 = res.point.clone();
          const distance = p1.distanceTo(p2);
          notePick(res);
          const modelIds = takePicked();
          if (distance > Math.min(0.001, sceneRadius * 0.001)) {
            s.onAddMeasurement({
              modelIds,
              p1: [p1.x, p1.y, p1.z],
              p2: [p2.x, p2.y, p2.z],
              distance,
              dx: Math.abs(p2.x - p1.x),
              dy: Math.abs(p2.y - p1.y),
              dz: Math.abs(p2.z - p1.z),
            });
          }
          ref.pendingPoint = null;
          ref.pendingMarker.visible = false;
          ref.previewLine.visible = false;
          requestRender();
        }
        return;
      }

      if (s.activeTool === 'select') {
        const res = raycastWithSnap(e.clientX, e.clientY, false);
        // Shift+click on the selected element deselects it (CAD style); empty space deselects too.
        if (e.shiftKey && res?.element && res.element.id === s.selectedElementId) {
          s.onSelectElement(null);
        } else {
          s.onSelectElement(res?.element ?? null);
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (stateRef.current.navMode === 'walk') {
        e.preventDefault();
        // scroll up (wheel forward, or the fingers moving up on a touchpad) = faster
        const factor = isScrollUp(e as WheelEvent & { wheelDeltaY?: number }) ? 1.18 : 0.85;
        const next = THREE.MathUtils.clamp(
          stateRef.current.walkSpeed * factor,
          0.5,
          150
        );
        stateRef.current.onWalkSpeedChange?.(Number(next.toFixed(1)));
      }
    };

    const onPointerLock = () => {
      const locked = document.pointerLockElement === renderer.domElement;
      stateRef.current.onPointerLockChange?.(locked);
    };

    // Prevent browser autoscroll on middle mouse button so double middle-click works reliably
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 1) {
        e.preventDefault();
      }
    };

    // Touchscreen / tablet double two-finger tap -> Zoom Extents
    const onTouchStart = (e: TouchEvent) => {
      if (e.target !== renderer.domElement) return;
      if (e.touches.length === 2) {
        twoFingerTouch = {
          time: performance.now(),
          x0: e.touches[0].clientX,
          y0: e.touches[0].clientY,
          x1: e.touches[1].clientX,
          y1: e.touches[1].clientY,
          moved: false,
        };
      } else if (e.touches.length > 2) {
        twoFingerTouch = null;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!twoFingerTouch || twoFingerTouch.moved) return;
      if (e.touches.length === 2) {
        const d0 = Math.hypot(
          e.touches[0].clientX - twoFingerTouch.x0,
          e.touches[0].clientY - twoFingerTouch.y0
        );
        const d1 = Math.hypot(
          e.touches[1].clientX - twoFingerTouch.x1,
          e.touches[1].clientY - twoFingerTouch.y1
        );
        if (d0 > 18 || d1 > 18) {
          twoFingerTouch.moved = true;
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!twoFingerTouch) return;
      if (e.touches.length === 0) {
        const now = performance.now();
        const validTap = !twoFingerTouch.moved && now - twoFingerTouch.time < 320;
        twoFingerTouch = null;
        if (validTap) {
          if (now - lastTouchTwoFingerTapTime < 480) {
            lastTouchTwoFingerTapTime = 0;
            applyCameraCommand({ type: 'fit' });
          } else {
            lastTouchTwoFingerTapTime = now;
          }
        }
      }
    };

    const onPointerCancel = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        if (touchHold.id === e.pointerId) cancelHold();
        activeTouchPointers.delete(e.pointerId);
        if (activeTouchPointers.size === 0) {
          suppressTouchSelect = false;
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('pointerlockchange', onPointerLock);
    renderer.domElement.addEventListener('mousedown', onMouseDown);
    // Zoom and pan steps are proportional to the camera-to-target distance. After zoom-to-cursor the target can end up
    // far nearer than anything on screen (zoom then crawls and a drag moves almost nothing). Keep the target on the
    // view axis but inside the depth range of the visible content; the view itself does not change.
    // Wheel zoom: when the camera is close to (or inside) the content, the box test below cannot help. Put the target
    // on the surface actually under the cursor, so each wheel step is proportional to the real distance to it. Without
    // this the target can sit a hair in front of the camera: zooming in only jitters and zooming out crawls.
    let lastSurfacePick = 0;
    let lastHitDepth = 0; // depth of the last surface found under the pointer (wheel or pan): fallback over empty background
    const retargetToSurface = (ev: Event): boolean => {
      if (stateRef.current.navMode === 'walk' || ev.type !== 'wheel') return false;
      const me = ev as WheelEvent;
      const now = performance.now();
      if (now - lastSurfacePick < 60) return false;
      lastSurfacePick = now;
      const fwd = camera.getWorldDirection(new THREE.Vector3());
      const dist = camera.position.distanceTo(controls.target);
      const hit = pickCadLine(me.clientX, me.clientY, false) ?? raycastMeshWithSnap(me.clientX, me.clientY, false) ?? pickPoint(me.clientX, me.clientY);
      if (hit) {
        const depth = hit.point.clone().sub(camera.position).dot(fwd);
        const inFront = Math.min(1e-4, camera.near);
        if (depth > inFront && Number.isFinite(depth)) lastHitDepth = depth;
        if (depth > inFront && Number.isFinite(depth)) {
          const zoomingIn = me.deltaY < 0;
          // Zooming in: never put the target nearer than 2 x minDistance, or the controls clamp the camera back out
          // (zoom "jumps back" next to a surface). Zooming out: only ever push the target farther (no crawling).
          const want = zoomingIn ? Math.max(depth, controls.minDistance * 2) : depth;
          if ((zoomingIn && (want < dist * 0.8 || want > dist * 1.25)) || (!zoomingIn && want > dist * 1.25)) {
            controls.target.copy(camera.position).addScaledVector(fwd, want);
          }
        }
        return true;
      }
      ensureTargetDepth(fwd, dist, me.clientX, me.clientY);
      return false;
    };
    // Nothing under the pointer (empty ground or background): zoom and pan speed must be the same as over the model.
    // The depth is taken from the ground under the cursor (plane at the lowest point of the content), else from the
    // content box under the ray, else from the box centre, else from the last surface that was hit.
    const emptyDepth = (clientX: number, clientY: number, fwd: THREE.Vector3): number | null => {
      const box = new THREE.Box3();
      for (const m of stateRef.current.models) {
        if (m.visible && !m.worldBox.isEmpty()) box.union(sheetBoxOf(m));
      }
      if (box.isEmpty()) return lastHitDepth > 0 ? lastHitDepth : null;
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      const rc = new THREE.Raycaster();
      rc.setFromCamera(ndc, camera);
      const diag = box.getSize(new THREE.Vector3()).length();
      const depthOf = (pt: THREE.Vector3 | null) => (pt ? pt.clone().sub(camera.position).dot(fwd) : NaN);
      const ground = depthOf(rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -box.min.y), new THREE.Vector3()));
      if (ground > camera.near && ground < diag * 6) return ground;
      const inBox = depthOf(rc.ray.intersectBox(box, new THREE.Vector3()));
      if (inBox > camera.near) return inBox;
      const centre = depthOf(box.getCenter(new THREE.Vector3()));
      if (centre > camera.near) return centre;
      return lastHitDepth > 0 ? lastHitDepth : null;
    };
    const ensureTargetDepth = (fwd: THREE.Vector3, dist: number, clientX?: number, clientY?: number, force = false) => {
      // never nearer than a small share of the model size or half the last surface depth: speed must not collapse
      let floor = 0;
      for (const m of stateRef.current.models) {
        if (m.visible && !m.worldBox.isEmpty()) floor = Math.max(floor, m.worldBox.getSize(new THREE.Vector3()).length() * 0.02);
      }
      floor = Math.max(floor, lastHitDepth * 0.5);
      const found = clientX === undefined || clientY === undefined ? null : emptyDepth(clientX, clientY, fwd);
      if (found === null) {
        if (dist < floor) controls.target.copy(camera.position).addScaledVector(fwd, floor);
        return;
      }
      const depth = Math.max(found, floor);
      // wheel: only ever push the target farther (a near ground point must not make zoom-out crawl); pan: exact
      if (force || depth > dist * 1.25) controls.target.copy(camera.position).addScaledVector(fwd, depth);
    };
    const retargetToContent = (ev: Event) => {
      if (stateRef.current.navMode === 'walk') return;
      if (retargetToSurface(ev)) return;
      const box = new THREE.Box3();
      for (const m of stateRef.current.models) {
        if (m.visible && !m.worldBox.isEmpty()) box.union(sheetBoxOf(m));
      }
      if (box.isEmpty() || box.containsPoint(camera.position)) return;
      const fwd = camera.getWorldDirection(new THREE.Vector3());
      let dn = Infinity;
      let df = -Infinity;
      // content depth under the pointer when the pointer ray meets the content box, else over the whole box
      const me = ev as MouseEvent;
      if (typeof me.clientX === 'number') {
        const rect = renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(((me.clientX - rect.left) / rect.width) * 2 - 1, -((me.clientY - rect.top) / rect.height) * 2 + 1);
        const rc = new THREE.Raycaster();
        rc.setFromCamera(ndc, camera);
        const hit = rc.ray.intersectBox(box, new THREE.Vector3());
        if (hit) {
          dn = hit.clone().sub(camera.position).dot(fwd);
          df = dn;
        }
      }
      if (!Number.isFinite(dn) || dn === Infinity) {
        for (let i = 0; i < 8; i++) {
          const c = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
          const d = c.sub(camera.position).dot(fwd);
          dn = Math.min(dn, d);
          df = Math.max(df, d);
        }
      }
      if (!(dn > 1e-3) || !Number.isFinite(df)) return;
      const dist = camera.position.distanceTo(controls.target);
      let want = dist;
      if (dist < dn * 0.6) want = dn;
      else if (dist > df * 1.6) want = df;
      if (want !== dist) controls.target.copy(camera.position).addScaledVector(fwd, want);
    };
    renderer.domElement.addEventListener('wheel', retargetToContent, { passive: true, capture: true });
    // Before the controls see the event: they move the camera at once, so what they did can only be told from here.
    const beforeWheel = new THREE.Vector3();
    const onWheelFirst = (e: WheelEvent) => {
      beforeWheel.copy(camera.position);
      controls.zoomSpeed = wheelZoomSpeed(e);
    };
    renderer.domElement.addEventListener('wheel', onWheelFirst, { passive: true, capture: true });
    renderer.domElement.addEventListener('pointerdown', retargetToContent, { capture: true });

    // Orbit zoom would stall at minDistance: keep going by moving camera and target together ("dolly through").
    const onWheelThrough = (e: WheelEvent) => {
      if (e.deltaY >= 0 || stateRef.current.navMode === 'walk') return;
      const dist = camera.position.distanceTo(controls.target);
      if (dist > controls.minDistance * 1.08) return;
      const fwd = camera.getWorldDirection(_vecA).clone();
      const step = controls.minDistance * 0.35;
      camera.position.addScaledVector(fwd, step);
      controls.target.addScaledVector(fwd, step);
    };
    renderer.domElement.addEventListener('wheel', onWheelThrough, { passive: true });
    // Safety net for zooming in over empty space: when a wheel step leaves the camera exactly where it was (pivot
    // clamped, controls stalled), dolly along the cursor ray ourselves and take the target along.
    const onWheelStall = (e: WheelEvent) => {
      controls.zoomSpeed = ZOOM_SPEED;
      if (e.deltaY >= 0 || stateRef.current.navMode === 'walk') return;
      const before = beforeWheel.clone();
      const stuck = Math.min(1e-10, (controls.minDistance * 0.01) ** 2);
      if (camera.position.distanceToSquared(before) > stuck) return; // the controls moved it: nothing is stuck
      const cx = e.clientX;
      const cy = e.clientY;
      window.setTimeout(() => {
        if (camera.position.distanceToSquared(before) > stuck) return;
        const rect = renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
        const rc = new THREE.Raycaster();
        rc.setFromCamera(ndc, camera);
        const dist = camera.position.distanceTo(controls.target);
        const step = Math.max(controls.minDistance * 0.35, dist * 0.1);
        const move = rc.ray.direction.clone().multiplyScalar(step);
        camera.position.add(move);
        controls.target.add(move);
        controls.update();
        renderer.domElement.dataset.zoomStallFix = String(Number(renderer.domElement.dataset.zoomStallFix ?? 0) + 1);
      }, 50);
    };
    renderer.domElement.addEventListener('wheel', onWheelStall, { passive: true });
    // Section box handles: dragging a handle moves that face along its axis (orbit is suspended while dragging)
    let boxDrag: { axis: number; sign: number; pointerId: number } | null = null;
    const boxRay = new THREE.Raycaster();
    const boxNdc = new THREE.Vector2();
    const setBoxRay = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      boxNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      boxRay.setFromCamera(boxNdc, camera);
    };
    const onBoxDown = (e: PointerEvent) => {
      const st = stateRef.current;
      if (e.button !== 0 || !st.sectionEnabled || !st.sectionBox?.enabled || st.navMode === 'walk') return;
      setBoxRay(e.clientX, e.clientY);
      const hit = boxRay.intersectObjects(boxHandles, false)[0];
      if (!hit) return;
      const hd = hit.object.userData.boxHandle as { axis: number; sign: number };
      boxDrag = { axis: hd.axis, sign: hd.sign, pointerId: e.pointerId };
      controls.enabled = false;
      suppressNextUp = true;
      e.stopImmediatePropagation();
      e.preventDefault();
    };
    const onBoxMove = (e: PointerEvent) => {
      if (!boxDrag) return;
      const st = stateRef.current;
      const b = st.sectionBox;
      if (!b) return;
      setBoxRay(e.clientX, e.clientY);
      const a = new THREE.Vector3().setComponent(boxDrag.axis, 1);
      const cur = boxDrag.sign ? b.max[boxDrag.axis] : b.min[boxDrag.axis];
      const p0 = new THREE.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2).setComponent(boxDrag.axis, cur);
      const d = boxRay.ray.direction;
      const w0 = p0.clone().sub(boxRay.ray.origin);
      const bb = a.dot(d);
      const denom = 1 - bb * bb;
      if (denom < 1e-4) return; // looking along the axis: no stable drag
      const s0 = (bb * d.dot(w0) - a.dot(w0)) / denom;
      let v = cur + s0;
      const gap = 0.05;
      if (boxDrag.sign) v = Math.max(v, b.min[boxDrag.axis] + gap);
      else v = Math.min(v, b.max[boxDrag.axis] - gap);
      const next: SectionBoxState = { enabled: true, min: [...b.min], max: [...b.max] };
      (boxDrag.sign ? next.max : next.min)[boxDrag.axis] = v;
      st.onChangeSectionBox?.(next);
    };
    const onBoxUp = () => {
      if (!boxDrag) return;
      boxDrag = null;
      controls.enabled = true;
    };
    // Rubber band: Shift + left-drag in the select tool. Left-to-right selects what lies fully inside,
    // right-to-left everything the rectangle touches (CAD convention). Ctrl adds to the current selection.
    const bandEl = document.createElement('div');
    bandEl.style.cssText = 'position:absolute;pointer-events:none;display:none;z-index:30;border:1px solid #38bdf8;background:rgba(56,189,248,0.12)';
    bandEl.setAttribute('data-testid', 'box-select-band');
    container.appendChild(bandEl);
    let band: { x0: number; y0: number; x1: number; y1: number; pointerId: number } | null = null;
    const onBandDown = (e: PointerEvent) => {
      const st = stateRef.current;
      if (e.button !== 0 || !e.shiftKey || e.pointerType === 'touch' || st.activeTool !== 'select' || !st.onBoxSelect) return;
      // in Walk mode: not while the pointer is locked (mouse-look) or while walking with Shift as the run key
      if (st.navMode === 'walk' && (document.pointerLockElement || walkingNow())) return;
      band = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, pointerId: e.pointerId };
      controls.enabled = false;
      suppressNextUp = true;
      e.stopImmediatePropagation();
      e.preventDefault();
    };
    const onBandMove = (e: PointerEvent) => {
      if (!band) return;
      band.x1 = e.clientX;
      band.y1 = e.clientY;
      const cr = container.getBoundingClientRect();
      bandEl.style.display = 'block';
      bandEl.style.left = `${Math.min(band.x0, band.x1) - cr.left}px`;
      bandEl.style.top = `${Math.min(band.y0, band.y1) - cr.top}px`;
      bandEl.style.width = `${Math.abs(band.x1 - band.x0)}px`;
      bandEl.style.height = `${Math.abs(band.y1 - band.y0)}px`;
    };
    const onBandUp = (e: PointerEvent) => {
      if (!band) return;
      const b = band;
      band = null;
      controls.enabled = true;
      bandEl.style.display = 'none';
      const w = Math.abs(b.x1 - b.x0);
      const h = Math.abs(b.y1 - b.y0);
      const st = stateRef.current;
      if (w < 4 && h < 4) {
        suppressNextUp = false; // a plain Shift+click keeps its normal meaning
        return;
      }
      const crossing = b.x1 < b.x0;
      const rect = renderer.domElement.getBoundingClientRect();
      const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1);
      const y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
      const v = new THREE.Vector3();
      const ids: string[] = [];
      for (const m of st.models) {
        if (!m.visible) continue;
        for (const el of m.elements.values()) {
          if (el.worldBox.isEmpty() || el.renderInstances.length === 0) continue;
          if (st.hiddenTypes.has(el.ifcType) || st.hiddenStoreys.has(el.storeyName) || st.hiddenElementIds?.has(el.id)) continue;
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          let behind = false;
          const bx = el.worldBox;
          const dy = explodeOffsets.current.get(el.storeyName) ?? 0; // the exploded view lifts whole levels
          for (let i = 0; i < 8; i++) {
            v.set(i & 1 ? bx.max.x : bx.min.x, (i & 2 ? bx.max.y : bx.min.y) + dy, i & 4 ? bx.max.z : bx.min.z).project(camera);
            if (v.z > 1 || v.z < -1) {
              behind = true;
              continue;
            }
            const px = rect.left + ((v.x + 1) / 2) * rect.width;
            const py = rect.top + ((1 - v.y) / 2) * rect.height;
            minX = Math.min(minX, px); maxX = Math.max(maxX, px);
            minY = Math.min(minY, py); maxY = Math.max(maxY, py);
          }
          if (minX === Infinity) continue;
          const inside = !behind && minX >= x0 && maxX <= x1 && minY >= y0 && maxY <= y1;
          const touches = maxX >= x0 && minX <= x1 && maxY >= y0 && minY <= y1;
          if (crossing ? touches : inside) ids.push(el.id);
        }
      }
      st.onBoxSelect?.(ids, e.ctrlKey || e.metaKey);
    };
    // Markup layer: it asks to take a gesture before anything else in the viewer sees it.
    let annotIntercept: ((e: PointerEvent) => boolean) | null = null;
    // Run-time modules (src/extensions): one pointer interceptor each, asked after the markup layer.
    const extIntercepts = new Set<(e: PointerEvent) => boolean>();
    // ...and click interceptors: asked on a left click (released without dragging), so dragging still navigates
    const extClickIntercepts = new Set<(e: PointerEvent) => boolean>();
    const onAnnotDown = (e: PointerEvent) => {
      let taken = !!annotIntercept && annotIntercept(e);
      if (!taken) for (const fn of extIntercepts) if (fn(e)) { taken = true; break; }
      if (!taken) return;
      controls.enabled = false;
      suppressNextUp = true;
      e.stopImmediatePropagation();
      e.preventDefault();
    };
    renderer.domElement.addEventListener('pointerdown', onAnnotDown, { capture: true });
    const annotRay = new THREE.Raycaster();
    const annotPlane = new THREE.Plane();
    if (annotationApiRef) {
      annotationApiRef.current = {
        project: (p) => {
          const v = new THREE.Vector3(p[0], p[1], p[2]).project(camera);
          if (!(v.z > -1 && v.z < 1)) return null;
          const rect = renderer.domElement.getBoundingClientRect();
          return { x: ((v.x + 1) / 2) * rect.width, y: ((1 - v.y) / 2) * rect.height };
        },
        unproject: (clientX, clientY, anchor) => {
          const rect = renderer.domElement.getBoundingClientRect();
          camera.updateMatrixWorld();
          let through: THREE.Vector3 | null = null;
          if (anchor) through = new THREE.Vector3(anchor[0], anchor[1], anchor[2]);
          else {
            const hit = pickCadLine(clientX, clientY, false) ?? raycastMeshWithSnap(clientX, clientY, false) ?? pickPoint(clientX, clientY);
            through = hit ? hit.point.clone() : controls.target.clone();
          }
          const dir = camera.getWorldDirection(new THREE.Vector3());
          // a view straight along an axis (plan, elevation, flat drawing): mark on that axis' plane, otherwise facing the camera
          const n = dir.clone();
          for (const ax of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)]) {
            if (Math.abs(dir.dot(ax)) > 0.98) n.copy(ax);
          }
          annotPlane.setFromNormalAndCoplanarPoint(n, through);
          annotRay.setFromCamera(new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1), camera);
          const out = annotRay.ray.intersectPlane(annotPlane, new THREE.Vector3());
          return out ? [out.x, out.y, out.z] : null;
        },
        setInterceptor: (fn) => {
          annotIntercept = fn;
        },
        release: () => {
          controls.enabled = true;
        },
        subscribe: (cb) => {
          annotListeners.add(cb);
          return () => annotListeners.delete(cb);
        },
        renderedCanvas: () => {
          renderFrame();
          return renderer.domElement;
        },
        rect: () => renderer.domElement.getBoundingClientRect(),
      };
    }
    if (extensionViewportRef) {
      const extRay = new THREE.Raycaster();
      // while an event of an extra split view is handled, ray / project / camera / canvas answer for that view
      const toNdc = (clientX: number, clientY: number) => {
        const rect = vrect();
        return new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      };
      const v3 = (v: THREE.Vector3): [number, number, number] => [v.x, v.y, v.z];
      if (splitApiRef) {
        splitApiRef.current = {
          scene,
          grid,
          onFrame: (cb) => {
            annotListeners.add(cb);
            return () => void annotListeners.delete(cb);
          },
          clipActive: () => renderer.localClippingEnabled,
          requestPrimary: requestRender,
          registerView: (el, cam, target) => {
            extraViews.set(el, { camera: cam, el, target });
            return () => void extraViews.delete(el);
          },
          prepareMarker: (cam, hPx) => applyMarkerScale(cam, hPx),
          overlayActive: () => measureGroup.children.length > 0 || pendingMarker.visible,
          drawOverlay: (r, cam, cssW, cssH, copy) => {
            // finished measurements, the first-point cross: the same overlay pass as the main view, on this view's picture
            r.getDrawingBufferSize(_dbSize);
            const w = Math.max(1, Math.floor(_dbSize.x));
            const h = Math.max(1, Math.floor(_dbSize.y));
            let tex = extraBg.get(r);
            if (!tex || tex.image.width !== w || tex.image.height !== h) {
              tex?.dispose();
              tex = new THREE.FramebufferTexture(w, h);
              extraBg.set(r, tex);
              copy = true;
            }
            if (copy) r.copyFramebufferToTexture(tex, _zero);
            const prevBg = adaptive.bg.value;
            const prevW = adaptive.size.value.x;
            const prevH = adaptive.size.value.y;
            adaptive.bg.value = tex;
            adaptive.size.value.set(w, h);
            updateMeasureMarkers(cam, cssW, cssH);
            const prevAuto = r.autoClear;
            r.autoClear = false;
            try {
              r.render(overlayScene, cam);
            } finally {
              r.autoClear = prevAuto;
              adaptive.bg.value = prevBg;
              adaptive.size.value.set(prevW, prevH);
              updateMeasureMarkers();
            }
          },
        };
      }
      extensionViewportRef.current = {
        pick: (clientX, clientY, opts) => {
          const snap = opts?.snap !== false;
          const res = raycastWithSnap(clientX, clientY, snap);
          if (!res) return null;
          let normal = res.normal ?? null;
          const hit = res.hit;
          if (!normal && hit.face && hit.object instanceof THREE.Mesh) {
            if (hit.object instanceof THREE.BatchedMesh && typeof hit.batchId === 'number') {
              hit.object.getMatrixAt(hit.batchId, _instMat);
              _instMat.premultiply(hit.object.matrixWorld);
            } else _instMat.copy(hit.object.matrixWorld);
            normal = hit.face.normal.clone().transformDirection(_instMat);
          }
          // a face seen from behind: turn the normal towards the camera
          if (normal && normal.dot(camera.position.clone().sub(res.point)) < 0) normal = normal.clone().negate();
          // edge snapping: the nearest edge of the picked triangle (or the picked drawing line) within a few pixels,
          // with its midpoint as a stronger snap; a vertex snap found above wins
          let point = res.point;
          let snapKind: 'vertex' | 'midpoint' | 'edge' | 'surface' = res.snapped ? 'vertex' : 'surface';
          let edge: { a: [number, number, number]; b: [number, number, number] } | null = null;
          if (snap && !altDown) {
            const rect = renderer.domElement.getBoundingClientRect();
            const px = (v: THREE.Vector3) => {
              const q = v.clone().project(camera);
              return { x: rect.left + ((q.x + 1) / 2) * rect.width, y: rect.top + ((1 - q.y) / 2) * rect.height };
            };
            const cands: [THREE.Vector3, THREE.Vector3][] = [];
            if (res.seg) cands.push([res.seg.a, res.seg.b]);
            else if (hit.face && hit.object instanceof THREE.Mesh) {
              const pos = hit.object.geometry.getAttribute('position');
              if (pos) {
                if (hit.object instanceof THREE.BatchedMesh && typeof hit.batchId === 'number') {
                  hit.object.getMatrixAt(hit.batchId, _instMat);
                  _instMat.premultiply(hit.object.matrixWorld);
                } else _instMat.copy(hit.object.matrixWorld);
                const t = [hit.face.a, hit.face.b, hit.face.c].map((i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(_instMat));
                cands.push([t[0], t[1]], [t[1], t[2]], [t[2], t[0]]);
              }
            }
            let best = 10;
            for (const [a, b] of cands) {
              const pa = px(a);
              const pb = px(b);
              const dx = pb.x - pa.x;
              const dy = pb.y - pa.y;
              const l2 = dx * dx + dy * dy;
              if (l2 < 4) continue;
              const tt = Math.max(0, Math.min(1, ((clientX - pa.x) * dx + (clientY - pa.y) * dy) / l2));
              const d = Math.hypot(pa.x + tt * dx - clientX, pa.y + tt * dy - clientY);
              if (d >= best) continue;
              best = d;
              edge = { a: v3(a), b: v3(b) };
              if (res.snapped) continue; // keep the vertex, but report the edge it lies on
              const mid = a.clone().add(b).multiplyScalar(0.5);
              const pm = px(mid);
              if (Math.hypot(pm.x - clientX, pm.y - clientY) < 10) {
                point = mid;
                snapKind = 'midpoint';
              } else {
                // a share of the edge on the screen is not the same share in space: the nearer part looks longer
                const eye = camera.getWorldDirection(new THREE.Vector3());
                const da = a.clone().sub(camera.position).dot(eye);
                const db = b.clone().sub(camera.position).dot(eye);
                const t = da > 0 && db > 0 ? (tt * da) / ((1 - tt) * db + tt * da) : tt;
                point = a.clone().lerp(b, t);
                snapKind = 'edge';
              }
            }
          }
          return {
            point: v3(point),
            normal: normal ? v3(normal.clone().normalize()) : null,
            snapped: snapKind !== 'surface',
            snapKind,
            edge,
            elementId: res.element?.id ?? null,
            modelId: res.element?.modelId ?? null,
          };
        },
        project: (p) => {
          const v = new THREE.Vector3(p[0], p[1], p[2]).project(vcam());
          if (!(v.z > -1 && v.z < 1)) return null;
          const rect = vrect();
          return { x: ((v.x + 1) / 2) * rect.width, y: ((1 - v.y) / 2) * rect.height };
        },
        focus: (target, opts) => {
          const keepView = opts?.keepDirection === true;
          const num3 = (a: unknown): a is [number, number, number] => Array.isArray(a) && a.length === 3 && a.every((n) => typeof n === 'number' && Number.isFinite(n));
          if ('box' in target && target.box && num3(target.box.min) && num3(target.box.max)) {
            const b = new THREE.Box3(new THREE.Vector3(...target.box.min), new THREE.Vector3(...target.box.max));
            applyCameraCommand({ type: 'focus-box', box: b, keepView });
            focusSplitViews({ box: b });
          } else if ('point' in target && num3(target.point)) {
            applyCameraCommand({ type: 'focus-point', point: target.point, keepView });
            focusSplitViews({ point: new THREE.Vector3(...target.point) });
          } else {
            throw new Error('focus expects { point: [x, y, z] } or { box: { min, max } } with finite numbers');
          }
          requestRender();
        },
        setCamera: (view) => {
          const num3 = (a: unknown): a is [number, number, number] => Array.isArray(a) && a.length === 3 && a.every((n) => typeof n === 'number' && Number.isFinite(n));
          if (!view || !num3(view.position) || !num3(view.target)) throw new Error('setCamera expects { position: [x, y, z], target: [x, y, z] } with finite numbers');
          if (Math.hypot(view.position[0] - view.target[0], view.position[1] - view.target[1], view.position[2] - view.target[2]) < 1e-9) {
            throw new Error('setCamera needs a position that differs from the target');
          }
          applyCameraCommand({ type: 'viewpoint', position: view.position, target: view.target });
          requestRender();
        },
        raycast: (origin, direction, maxDistance) => {
          const dir = new THREE.Vector3(direction[0], direction[1], direction[2]);
          if (dir.lengthSq() < 1e-18) return null;
          extRay.set(new THREE.Vector3(origin[0], origin[1], origin[2]), dir.normalize());
          extRay.near = 0;
          extRay.far = maxDistance ?? Infinity;
          const lookup = new Map<THREE.Object3D, { model: LoadedIfcModel; entry: ModelBatchEntry }>();
          const meshes: THREE.BatchedMesh[] = [];
          for (const m of stateRef.current.models) {
            if (!m.visible) continue;
            for (const entry of m.batches) {
              meshes.push(entry.mesh);
              lookup.set(entry.mesh, { model: m, entry });
            }
          }
          const hit = extRay.intersectObjects(batchesOnRay(extRay, meshes), false)[0];
          extRay.far = Infinity;
          if (!hit) return null;
          const meta = lookup.get(hit.object);
          const expressID = meta && typeof hit.batchId === 'number' ? meta.entry.instanceToExpressId.get(hit.batchId) : undefined;
          const el = meta && expressID !== undefined ? meta.model.elements.get(expressID) : undefined;
          return { point: v3(hit.point), distance: hit.distance, elementId: el?.id ?? null, modelId: meta?.model.id ?? null };
        },
        ray: (clientX, clientY) => {
          vcam().updateMatrixWorld();
          extRay.setFromCamera(toNdc(clientX, clientY), vcam());
          return { origin: v3(extRay.ray.origin), direction: v3(extRay.ray.direction) };
        },
        addObject: (object) => {
          const obj = object as THREE.Object3D;
          if (!(obj instanceof THREE.Object3D)) throw new Error('addObject expects a three.js Object3D made with host.three');
          scene.add(obj);
          requestRender();
          return () => {
            scene.remove(obj);
            requestRender();
          };
        },
        requestRender: () => requestRender(),
        canvas: () => (viewOv ? (viewOv.el as HTMLCanvasElement) : renderer.domElement),
        onPointerMove: (cb) => {
          extMoveListeners.add(cb);
          return () => void extMoveListeners.delete(cb);
        },
        addPointerInterceptor: (fn) => {
          extIntercepts.add(fn);
          return () => extIntercepts.delete(fn);
        },
        addClickInterceptor: (fn) => {
          extClickIntercepts.add(fn);
          return () => extClickIntercepts.delete(fn);
        },
        release: () => {
          controls.enabled = true;
        },
        onFrame: (cb) => {
          annotListeners.add(cb);
          return () => annotListeners.delete(cb);
        },
        camera: () => {
          const dir = vcam().getWorldDirection(new THREE.Vector3());
          return { position: v3(vcam().position), target: v3(vtarget()), direction: v3(dir) };
        },
      };
    }
    renderer.domElement.addEventListener('pointerdown', onBandDown, { capture: true });
    window.addEventListener('pointermove', onBandMove);
    window.addEventListener('pointerup', onBandUp);
    renderer.domElement.addEventListener('pointerdown', onBoxDown, { capture: true });
    window.addEventListener('pointermove', onBoxMove);
    window.addEventListener('pointerup', onBoxUp);
    window.addEventListener('pointercancel', onBoxUp);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    const onPointerMoveV = withView((e: PointerEvent) => {
      onPointerMove(e);
      // modules get the moves over the main view and the extra views, with that view's camera active
      if (extMoveListeners.size && (e.target === renderer.domElement || (e.target && extraViews.has(e.target)))) {
        for (const fn of extMoveListeners) {
          try {
            fn(e);
          } catch (err) {
            console.warn('[modules] pointer move handler failed', err); // one broken module must not stop the others
          }
        }
      }
    });
    const onPointerUpV = withView(onPointerUp);
    window.addEventListener('pointermove', onPointerMoveV);
    window.addEventListener('pointerup', onPointerUpV);
    window.addEventListener('pointerdown', onExtraDown);
    window.addEventListener('pointercancel', onPointerCancel);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
    renderer.domElement.addEventListener('touchstart', onTouchStart, { passive: true });
    renderer.domElement.addEventListener('touchmove', onTouchMove, { passive: true });
    renderer.domElement.addEventListener('touchend', onTouchEnd, { passive: true });

    const resizeObserver = new ResizeObserver(() => {
      if (disposed || !container) return;
      const nw = container.clientWidth || 1;
      const nh = container.clientHeight || 1;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      requestRender();
    });
    resizeObserver.observe(container);

    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      cancelAnimationFrame(activeLoopId);
      resizeObserver.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('pointerlockchange', onPointerLock);
      renderer.domElement.removeEventListener('mousedown', onMouseDown);
      renderer.domElement.removeEventListener('wheel', onWheelThrough);
      renderer.domElement.removeEventListener('wheel', onWheelStall);
      renderer.domElement.removeEventListener('wheel', retargetToContent, { capture: true });
      renderer.domElement.removeEventListener('pointerdown', retargetToContent, { capture: true });
      renderer.domElement.removeEventListener('pointerdown', onBoxDown, { capture: true });
      renderer.domElement.removeEventListener('pointerdown', onAnnotDown, { capture: true });
      if (annotationApiRef) annotationApiRef.current = null;
      if (extensionViewportRef) extensionViewportRef.current = null;
      if (splitApiRef) splitApiRef.current = null;
      renderer.domElement.removeEventListener('pointerdown', onBandDown, { capture: true });
      window.removeEventListener('pointermove', onBandMove);
      window.removeEventListener('pointerup', onBandUp);
      bandEl.remove();
      window.removeEventListener('pointermove', onBoxMove);
      window.removeEventListener('pointerup', onBoxUp);
      window.removeEventListener('pointercancel', onBoxUp);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMoveV);
      window.removeEventListener('pointerup', onPointerUpV);
      window.removeEventListener('pointerdown', onExtraDown);
      extraViews.clear();
      window.removeEventListener('pointercancel', onPointerCancel);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('touchstart', onTouchStart);
      renderer.domElement.removeEventListener('touchmove', onTouchMove);
      renderer.domElement.removeEventListener('touchend', onTouchEnd);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      // a pending press-and-hold and its loupe canvas belong to this viewer only
      clearTimeout(touchHold.timer);
      touchHold.timer = 0;
      loupeEl?.remove();
      loupeEl = null;

      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Sync background color + adaptive grid/edge contrast
  useEffect(() => {
    const ref = sceneRefs.current;
    if (!ref) return;

    const bg = new THREE.Color(bgColor);
    ref.scene.background = bg;
    bg.getHSL(_hsl);
    const isLightBg = _hsl.l > 0.52;
    const isMidBg = _hsl.l > 0.22;

    const gridMat = ref.grid.material as THREE.ShaderMaterial;
    gridMat.uniforms.uColor.value.setHex(isLightBg ? 0x334155 : 0xffffff);
    gridMat.uniforms.uOpacity.value = isLightBg ? 0.34 : 0.3;

    // Near-black, fully opaque edges are readable on every background and surface colour. In "edges only" mode
    // there are no surfaces behind them, so they take the background's contrast colour instead.
    ref.edgeMat.color.setHex(displayMode === 'edges' ? (isLightBg ? 0x1e293b : 0xcbd5e1) : 0x1a1a1a);
    ref.edgeLodOff = displayMode === 'edges';
    ref.edgeMat.opacity = 1;
    ref.edgeMat.needsUpdate = true;

    ref.requestRender();
  }, [bgColor, displayMode]);

  const orbitDistRef = useRef<number | null>(null);
  // Sync navigation mode transitions cleanly
  useEffect(() => {
    const ref = sceneRefs.current;
    if (!ref) return;
    if (navMode === 'walk') {
      // remember how far the pivot was so that going back to orbit keeps the same rotation centre distance
      orbitDistRef.current = Math.max(1, ref.camera.position.distanceTo(ref.controls.target));
      ref.controls.enabled = false;
      const a = walkAnglesFor(ref.camera);
      ref.walkYaw = a.yaw;
      ref.walkPitch = a.pitch;
    } else {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
      ref.controls.enabled = true;
      if (orbitDistRef.current !== null) {
        ref.camera.getWorldDirection(_vecA);
        ref.controls.target.copy(ref.camera.position).add(_vecA.multiplyScalar(orbitDistRef.current));
        ref.controls.update();
      }
    }
    ref.requestRender();
  }, [navMode]);

  // Switch between perspective and parallel projection keeping the picture size
  const orthoAppliedRef = useRef(false);
  useEffect(() => {
    const ref = sceneRefs.current;
    if (!ref) return;
    const want = !!orthoMode;
    if (orthoAppliedRef.current === want) return;
    orthoAppliedRef.current = want;
    const cam = ref.camera;
    const offset = cam.position.clone().sub(ref.controls.target);
    const dist = offset.length();
    if (dist > 1e-9) {
      const h = 2 * dist * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
      const nextFov = want ? 1 : 50;
      cam.fov = nextFov;
      cam.position.copy(ref.controls.target).addScaledVector(offset.normalize(), h / (2 * Math.tan(THREE.MathUtils.degToRad(nextFov) / 2)));
      cam.updateProjectionMatrix();
    }
    // near / far / distance limits for the new projection (a parallel camera sits far back: the perspective limit would stop zooming out)
    ref.syncSceneScale();
    ref.controls.update();
    ref.requestRender();
  }, [orthoMode]);

  // Sync grid & stackable clipping planes (Y, X, Z simultaneously)
  useEffect(() => {
    const ref = sceneRefs.current;
    if (!ref) return;
    ref.grid.userData.wanted = showGrid;
    ref.grid.visible = showGrid;
    ref.requestRender();

    const nextActive: THREE.Plane[] = [];
    if (sectionEnabled && sectionBox?.enabled) {
      for (let a = 0; a < 3; a++) {
        const lo = ref.boxPlanes[a * 2];
        const hi = ref.boxPlanes[a * 2 + 1];
        lo.normal.set(0, 0, 0).setComponent(a, 1);
        lo.constant = -sectionBox.min[a];
        hi.normal.set(0, 0, 0).setComponent(a, -1);
        hi.constant = sectionBox.max[a];
        nextActive.push(lo, hi);
      }
    }
    if (sectionEnabled) {
      for (const axis of ['y', 'x', 'z'] as const) {
        if (!sectionPlanes[axis].enabled) continue;
        const spec = buildClipPlane(axis, sectionPlanes[axis]);
        ref.clipPlanes[axis].normal.set(...spec.normal);
        ref.clipPlanes[axis].constant = spec.constant;
        nextActive.push(ref.clipPlanes[axis]);
      }
    }

    const prevCount = ref.activeClipPlanes.length;
    ref.activeClipPlanes = nextActive;
    ref.renderer.localClippingEnabled = nextActive.length > 0;

    if (prevCount !== nextActive.length) {
      for (const model of models) {
        for (const batchEntry of model.batches) {
          const mat = batchEntry.mesh.material as THREE.MeshStandardMaterial;
          mat.clippingPlanes = nextActive;
          mat.clipShadows = nextActive.length > 0;
          mat.needsUpdate = true;
        }
      }
      for (const ch of ref.selectionGroup.children) {
        if (ch instanceof THREE.LineSegments && ch.material instanceof THREE.Material) {
          ch.material.clippingPlanes = nextActive;
          ch.material.needsUpdate = true;
        }
      }
      ref.edgeMat.clippingPlanes = nextActive;
      ref.edgeMat.needsUpdate = true;
    } else if (nextActive.length > 0) {
      for (const model of models) {
        for (const batchEntry of model.batches) {
          const mat = batchEntry.mesh.material as THREE.MeshStandardMaterial;
          mat.clippingPlanes = nextActive;
        }
      }
      ref.edgeMat.clippingPlanes = nextActive;
    }

    // 2D drawing layers (CAD line objects) follow the same section planes; while a far-away
    // cluster ("sheet") is active, everything outside its box is clipped away.
    let sheetClip = false;
    for (const model of models) {
      const cadPlanes = cadPlanesFor(model, nextActive, activeSheets);
      if (cadPlanes !== nextActive) sheetClip = true;
      for (const child of model.group.children) {
        if (child.userData.cadLayer === undefined) continue;
        const lm = (child as THREE.LineSegments).material as THREE.LineBasicMaterial;
        lm.clippingPlanes = cadPlanes;
        lm.needsUpdate = true;
      }
    }
    if (sheetClip) ref.renderer.localClippingEnabled = true;

    ref.requestRender();
  }, [showGrid, sectionEnabled, sectionPlanes, sectionBox, models, activeSheets]);

  // Sync BatchedMesh visibility, instance colors, X-Ray, tint, opacity, edges, selection & clashes
  const lastSyncRef = useRef<{ inputs: unknown[]; selectedId: string | null | undefined; activeClashId: string | null | undefined } | null>(null);
  useEffect(() => {
    const ref = sceneRefs.current;
    if (!ref) return;

    // a rebuilt model (e.g. PDF scale change) keeps its id but has a new group: drop the old group too
    const activeGroups = new Set<THREE.Object3D>(models.map((m) => m.group));
    for (let i = ref.modelsGroup.children.length - 1; i >= 0; i--) {
      const child = ref.modelsGroup.children[i];
      if (!activeGroups.has(child)) {
        ref.modelsGroup.remove(child);
      }
    }
    for (const model of models) {
      if (model.group.parent !== ref.modelsGroup) {
        ref.modelsGroup.add(model.group);
      }
      model.group.visible = model.visible;
    }

    ref.syncSceneScale();

    const activeClash = clashes.find((c) => c.id === activeClashId) ?? null;
    const clashRoleMap = new Map<string, 'A' | 'B' | 'activeA' | 'activeB'>();
    for (const c of clashes) {
      const idA = `${c.modelAId}:${c.elementAExpressID}`;
      const idB = `${c.modelBId}:${c.elementBExpressID}`;
      if (activeClash && c.id === activeClash.id) {
        clashRoleMap.set(idA, 'activeA');
        clashRoleMap.set(idB, 'activeB');
      } else {
        if (!clashRoleMap.has(idA)) clashRoleMap.set(idA, 'A');
        if (!clashRoleMap.has(idB)) clashRoleMap.set(idB, 'B');
      }
    }

    let selectedRecord: IfcElementRecord | null = null;

    // A click or a step in the clash list changes two or four elements: only those are recoloured then. Everything
    // else (layers, colours, a new clash run, search hits...) walks every element as before.
    const syncInputs: unknown[] = [models, hiddenTypes, hiddenStoreys, hiddenElementIds, colorByCategory, colorOverrideAll, categoryColors, clashes, isolateClashes, focusIds, focusIsolate];
    const prevSync = lastSyncRef.current;
    const onlySelectionChanged = !!prevSync && prevSync.inputs.length === syncInputs.length && prevSync.inputs.every((v, i) => v === syncInputs[i]);
    const dirtyIds = new Set<string>();
    if (onlySelectionChanged) {
      for (const id of [prevSync!.selectedId, selectedElementId]) if (id) dirtyIds.add(id);
      for (const cid of [prevSync!.activeClashId, activeClashId]) {
        const c = cid ? clashes.find((x) => x.id === cid) : null;
        if (c) {
          dirtyIds.add(`${c.modelAId}:${c.elementAExpressID}`);
          dirtyIds.add(`${c.modelBId}:${c.elementBExpressID}`);
        }
      }
    }
    lastSyncRef.current = { inputs: syncInputs, selectedId: selectedElementId, activeClashId };
    const canvasData = ref.renderer.domElement.dataset;
    if (!onlySelectionChanged) canvasData.fullSyncs = String(Number(canvasData.fullSyncs ?? 0) + 1);

    for (const model of models) {
      const tintHex = new THREE.Color(model.tintColor).getHex();

      for (const batchEntry of model.batches) {
        const mat = batchEntry.mesh.material as THREE.MeshStandardMaterial;
        const origOpacity = (mat.userData.originalOpacity as number) ?? 1;
        const nextOpacity = xrayMode ? 0.2 : Math.min(origOpacity, model.opacity);
        const nextTransparent = xrayMode || nextOpacity < 0.99;
        const nextClipPlanes = ref.activeClipPlanes;

        const clipChanged =
          (mat.clippingPlanes?.length ?? 0) !== nextClipPlanes.length;
        const transChanged = mat.transparent !== nextTransparent;

        mat.opacity = nextOpacity;
        mat.transparent = nextTransparent;
        mat.depthWrite = !nextTransparent;
        // X-ray or a faded model: three.js would draw every see-through batch twice (back faces, then front faces) and
        // look its shader up again each time. Only real glass keeps that; for a whole model it doubled the work.
        mat.forceSinglePass = origOpacity >= 0.99;
        mat.clippingPlanes = nextClipPlanes;
        mat.clipShadows = nextClipPlanes.length > 0;
        mat.wireframe = displayMode === 'wireframe';
        mat.visible = displayMode !== 'edges';
        if (clipChanged || transChanged) {
          mat.needsUpdate = true;
        }
      }

      // CAD (.dwg/.dxf) layers are line objects: toggle them by layer name
      for (const child of model.group.children) {
        const cadLayer = child.userData.cadLayer as string | undefined;
        if (cadLayer === undefined) continue;
        child.visible = !hiddenTypes.has(cadLayer) && !hiddenStoreys.has(model.storeys[0]?.name ?? '');
        const lm = (child as THREE.LineSegments).material as THREE.LineBasicMaterial;
        const planes = cadPlanesFor(model, ref.activeClipPlanes, activeSheets);
        const changed = (lm.clippingPlanes?.length ?? 0) !== planes.length;
        lm.clippingPlanes = planes;
        if (changed) lm.needsUpdate = true;
      }

      const syncElement = (el: IfcElementRecord) => {
        const layerHidden =
          hiddenTypes.has(el.ifcType) || hiddenStoreys.has(el.storeyName) || !!hiddenElementIds?.has(el.id);
        const clashRole = clashRoleMap.get(el.id);
        const isSelected = selectedElementId === el.id;
        if (isSelected) selectedRecord = el;

        let visible = model.visible && !layerHidden;
        if (isolateClashes && clashes.length > 0 && !clashRole && !isSelected) {
          visible = false;
        }
        const focusHit = !!focusIds && focusIds.has(el.id);
        if (focusIsolate && focusIds && focusIds.size > 0 && !focusHit && !isSelected) visible = false;

        for (const inst of el.renderInstances) {
          inst.batch.setVisibleAt(inst.instanceId, visible);
          if (!visible) continue;

          if (isSelected) {
            _tmpColor.setHex(0x38bdf8);
          } else if (focusHit && !focusIsolate) {
            _tmpColor.setHex(0xfacc15);
          } else if (clashRole === 'activeA') {
            _tmpColor.setHex(0xef4444);
          } else if (clashRole === 'activeB') {
            _tmpColor.setHex(0xf59e0b);
          } else if (clashRole === 'A') {
            _tmpColor.setHex(0xf87171);
          } else if (clashRole === 'B') {
            _tmpColor.setHex(0xfbbf24);
          } else if (model.useTintColor) {
            _tmpColor.setHex(tintHex);
          } else {
            _tmpColor.set(
              resolveInstanceColor({
                colorByCategory,
                overrideAll: colorOverrideAll,
                hasOwnColor: inst.hasOwnColor,
                manualHex: categoryColors[el.ifcType],
                categoryHex: defaultCategoryHex(el.ifcType),
                baseColorHex: inst.baseColorHex,
              })
            );
          }

          inst.batch.setColorAt(inst.instanceId, _tmpColor);
        }
      };
      if (onlySelectionChanged) {
        const prefix = `${model.id}:`;
        for (const id of dirtyIds) {
          if (!id.startsWith(prefix)) continue;
          const el = model.elements.get(Number(id.slice(prefix.length)));
          if (el && el.id === id) syncElement(el);
        }
      } else {
        for (const el of model.elements.values()) syncElement(el);
      }
    }

    // Selected element crisp 3D outline highlight
    while (ref.selectionGroup.children.length > 0) {
      const ch = ref.selectionGroup.children[0];
      ref.selectionGroup.remove(ch);
      if (ch instanceof THREE.LineSegments || ch instanceof LineSegments2) {
        ch.geometry.dispose();
        if (Array.isArray(ch.material)) ch.material.forEach((m) => m.dispose());
        else ch.material.dispose();
      }
    }
    if (!selectedRecord && selectedElement && selectedElement.cadHighlight && selectedElement.id === selectedElementId) {
      selectedRecord = selectedElement;
    }
    if (selectedRecord?.cadHighlight) {
      const hl = selectedRecord.cadHighlight;
      const geo = new LineSegmentsGeometry().setPositions(hl.positions);
      const mat = new LineMaterial({ color: 0xffb020, linewidth: 3.5, depthTest: false, transparent: true });
      mat.resolution.set(Math.max(1, ref.renderer.domElement.clientWidth), Math.max(1, ref.renderer.domElement.clientHeight));
      const line = new LineSegments2(geo, mat);
      line.scale.setScalar(hl.unit);
      line.position.copy(hl.offset);
      line.renderOrder = 970;
      line.frustumCulled = false;
      ref.selectionGroup.add(line);
    } else if (selectedRecord) {
      const selMat = new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        depthTest: false,
        clippingPlanes: ref.activeClipPlanes,
      });
      for (const m of selectedRecord.meshes) {
        const edges = new THREE.EdgesGeometry(m.geometry as THREE.BufferGeometry, 24);
        const line = new THREE.LineSegments(edges, selMat.clone());
        line.matrixAutoUpdate = false;
        line.matrix.copy(m.matrixWorld);
        line.matrixWorld.copy(m.matrixWorld);
        line.renderOrder = 960;
        ref.selectionGroup.add(line);
      }
      selMat.dispose();
    }

    // 3D Clash Bounding Boxes / Markers
    while (ref.clashGroup.children.length > 0) {
      const ch = ref.clashGroup.children[0];
      ref.clashGroup.remove(ch);
      if (ch instanceof THREE.Mesh || ch instanceof THREE.LineSegments || ch instanceof THREE.Points) {
        ch.geometry.dispose();
        if (Array.isArray(ch.material)) ch.material.forEach((m) => m.dispose());
        else ch.material.dispose();
      }
    }

    // All markers are merged into a few objects (one line set and one point set for every clash, plus the active one):
    // thousands of separate objects meant thousands of draw calls per frame and a nearly frozen viewport.
    const boxEdgeCorners = [
      [0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7],
    ];
    const linePos: number[] = [];
    const dotPos: number[] = [];
    let activeLine: number[] | null = null;
    let activeDot: number[] | null = null;
    for (const c of clashes) {
      const isFocused = c.id === activeClashId;
      const min = c.intersectionMin;
      const max = c.intersectionMax;
      const cx = c.intersectionCenter[0];
      const cy = c.intersectionCenter[1];
      const cz = c.intersectionCenter[2];
      // boxes are at least 0.28 m so that a flush contact stays visible
      const hx = Math.max(max[0] - min[0], 0.28) / 2;
      const hy = Math.max(max[1] - min[1], 0.28) / 2;
      const hz = Math.max(max[2] - min[2], 0.28) / 2;
      const corner = (i: number): [number, number, number] => [cx + (i & 1 ? hx : -hx), cy + (i & 2 ? hy : -hy), cz + (i & 4 ? hz : -hz)];
      const target = isFocused ? (activeLine = []) : linePos;
      for (const [i, j] of boxEdgeCorners) target.push(...corner(i), ...corner(j));
      if (isFocused) activeDot = [cx, cy, cz];
      else dotPos.push(cx, cy, cz);
    }
    const addLines = (pos: number[], color: number, order: number) => {
      if (pos.length === 0) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, depthTest: false }));
      l.renderOrder = order;
      l.frustumCulled = false;
      ref.clashGroup.add(l);
    };
    // a small dot of fixed screen size marks the spot; it never grows with the model or hides the contact itself
    const addDots = (pos: number[], color: number, size: number, order: number) => {
      if (pos.length === 0) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const pts = new THREE.Points(g, new THREE.PointsMaterial({ color, size, sizeAttenuation: false, depthTest: false, transparent: true, opacity: 0.9 }));
      pts.renderOrder = order;
      pts.frustumCulled = false;
      ref.clashGroup.add(pts);
    };
    addLines(linePos, 0xef4444, 950);
    addLines(activeLine ?? [], 0xfef08a, 952);
    // sizeAttenuation off = drawing-buffer pixels: scale by the pixel ratio so the dots are not half as big on HiDPI
    const pr = ref.renderer.getPixelRatio();
    addDots(dotPos, 0xef4444, 5 * pr, 951);
    addDots(activeDot ?? [], 0xfacc15, 9 * pr, 953);
    ref.renderer.domElement.dataset.clashObjects = String(ref.clashGroup.children.length);

    ref.requestRender();
  }, [
    models,
    hiddenTypes,
    hiddenStoreys,
    hiddenElementIds,
    xrayMode,
    displayMode,
    colorByCategory,
    colorOverrideAll,
    categoryColors,
    sectionEnabled,
    selectedElementId,
    selectedElement,
    activeSheets,
    clashes,
    activeClashId,
    isolateClashes,
    focusIds,
    focusIsolate,
  ]);

  // Rebuild edges only when the set of visible models changes (not on opacity / tint changes).
  // the edges only depend on the clash results when the view is isolated to them: a new run must not rebuild every edge
  const clashIsolationKey =
    isolateClashes && clashes.length > 0 ? `${clashes.length}:${clashes[0].id}:${clashes[clashes.length - 1].id}` : '';
  const edgeKey = models.map((m) => `${m.id}:${m.visible ? 1 : 0}${m.flat ? 'f' : ''}`).join('|');
  // search hits and box selections are only highlighted (colours): the edges change when the view is isolated to them
  const edgeFocus = focusIsolate && focusIds && focusIds.size > 0 ? focusIds : null;

  // Merged CAD-style edges (one draw call). Built in time slices so huge models never freeze the UI;
  // runs separately from colour/selection sync because edges depend only on geometry and visibility.
  useEffect(() => {
    const ref = sceneRefs.current;
    if (!ref) return;
    let cancelled = false;

    const clearEdges = () => {
      while (ref.edgeGroup.children.length > 0) {
        const ch = ref.edgeGroup.children[0];
        ref.edgeGroup.remove(ch);
        if (ch instanceof THREE.LineSegments) ch.geometry.dispose();
      }
    };

    const build = async () => {
      ref.renderer.domElement.dataset.edgeBuilds = String(Number(ref.renderer.domElement.dataset.edgeBuilds ?? 0) + 1);
      if (!showEdges) {
        setEdgesLimited(false);
        clearEdges();
        onEdgeProgress?.(null);
        ref.requestRender();
        return;
      }
      const clashIds = new Set<string>();
      if (isolateClashes && clashes.length > 0) {
        for (const c of clashes) {
          clashIds.add(`${c.modelAId}:${c.elementAExpressID}`);
          clashIds.add(`${c.modelBId}:${c.elementBExpressID}`);
        }
      }
      if (edgeFocus) for (const id of edgeFocus) clashIds.add(id);
      // Lower cap on touch devices (memory); largest elements are processed first so the cap
      // drops only small details (bolts, fittings) instead of an arbitrary part of the model.
      // The cap is on input triangles (CPU time, spread over time slices) and on output floats (memory).
      // Edges are cheap compared to triangles (only sharp edges survive), so the desktop limit is high.
      const coarse = window.matchMedia('(pointer: coarse)').matches;
      const budget = new EdgeBudget(edgeCaps(coarse));
      // Small world-space pieces are merged into ~4M-float blocks as we go, so the final step never
      // needs a second full-size copy (halves the peak memory).
      let pieces: Float32Array[] = [];
      let sizePieces: Float32Array[] = [];
      let pieceFloats = 0;
      const BLOCK_FLOATS = 4_000_000;
      // Blocks are published as soon as they are ready so edges appear progressively on huge models
      // (the previous edge set is replaced when the first new block arrives).
      let published = false;
      const flushPieces = () => {
        if (pieceFloats === 0) return;
        const block = new Float32Array(pieceFloats);
        const sizes = new Float32Array(pieceFloats / 3);
        let o = 0;
        for (const c of pieces) {
          block.set(c, o);
          o += c.length;
        }
        o = 0;
        for (const c of sizePieces) {
          sizes.set(c, o);
          o += c.length;
        }
        pieces = [];
        sizePieces = [];
        pieceFloats = 0;
        if (!published) {
          clearEdges();
          published = true;
        }
        const edgeGeom = new THREE.BufferGeometry();
        edgeGeom.setAttribute('position', new THREE.BufferAttribute(block, 3));
        edgeGeom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
        const edgeLines = new THREE.LineSegments(edgeGeom, ref.edgeMat);
        edgeLines.raycast = () => {};
        // the threshold follows the view being drawn (main view or a split view, any pixel ratio)
        const vp = new THREE.Vector4();
        edgeLines.onBeforeRender = (renderer) => {
          renderer.getCurrentViewport(vp);
          ref.edgeLod.uEdgeViewH.value = vp.w;
          ref.edgeLod.uEdgeMinPx.value = ref.edgeLodOff ? 0 : EDGE_LOD_MIN_PX * renderer.getPixelRatio();
        };
        ref.edgeGroup.add(edgeLines);
        ref.requestRender();
      };
      let sliceStart = performance.now();

      const candidates: { el: IfcElementRecord; size: number }[] = [];
      for (const model of stateRef.current.models) {
        if (!model.visible) continue;
        for (const el of model.elements.values()) {
          if (hiddenTypes.has(el.ifcType) || hiddenStoreys.has(el.storeyName) || hiddenElementIds?.has(el.id)) continue;
          if (clashIds.size > 0 && !clashIds.has(el.id)) continue;
          candidates.push({ el, size: el.worldBox.isEmpty() ? 0 : el.worldBox.min.distanceToSquared(el.worldBox.max) });
        }
      }
      const ordered = sortLargestFirst(candidates);
      onEdgeProgress?.(0);

      outer: {
        for (let ci = 0; ci < ordered.length; ci++) {
          const { el } = ordered[ci];

          for (const m of el.meshes) {
            const idx = m.geometry.getIndex();
            const posAttr = m.geometry.getAttribute('position');
            const tris = idx
              ? Math.floor(idx.count / 3)
              : Math.floor((posAttr?.count ?? 0) / 3);
            // Touch devices: very large single meshes are left without edges so the UI keeps responding.
            if (!shouldBuildMeshEdges(tris, coarse)) {
              budget.limited = true;
              continue;
            }
            const verdict = budget.check(tris);
            if (verdict === 'stop') break outer;
            if (verdict === 'skip') continue; // only this mesh is left out; smaller ones follow

            let localEdges = ref.edgeGeomCache.get(m.geometry);
            if (!localEdges) {
              const eg = new THREE.EdgesGeometry(m.geometry as THREE.BufferGeometry, 18);
              const ePos = eg.getAttribute('position') as THREE.BufferAttribute;
              localEdges = new Float32Array(ePos.array);
              ref.edgeGeomCache.set(m.geometry, localEdges);
              eg.dispose();
            }

            if (localEdges.length === 0) continue;
            const worldEdges = new Float32Array(localEdges.length);
            const matArr = m.matrixWorld.elements;
            let thick = ref.thicknessCache.get(m.geometry);
            if (thick === undefined) {
              let pts: ArrayLike<number> = [];
              if (posAttr && 'isInterleavedBufferAttribute' in posAttr) {
                const a = new Float32Array(posAttr.count * 3);
                for (let i = 0; i < posAttr.count; i++) {
                  a[i * 3] = posAttr.getX(i);
                  a[i * 3 + 1] = posAttr.getY(i);
                  a[i * 3 + 2] = posAttr.getZ(i);
                }
                pts = a;
              } else if (posAttr) pts = (posAttr.array as ArrayLike<number>).length === posAttr.count * 3 ? (posAttr.array as ArrayLike<number>) : [];
              thick = partThickness(pts);
              ref.thicknessCache.set(m.geometry, thick);
            }
            sizePieces.push(new Float32Array(localEdges.length / 3).fill(thick * maxScale(matArr)));
            for (let i = 0; i < localEdges.length; i += 3) {
              const x = localEdges[i];
              const y = localEdges[i + 1];
              const z = localEdges[i + 2];
              worldEdges[i] = matArr[0] * x + matArr[4] * y + matArr[8] * z + matArr[12];
              worldEdges[i + 1] = matArr[1] * x + matArr[5] * y + matArr[9] * z + matArr[13];
              worldEdges[i + 2] = matArr[2] * x + matArr[6] * y + matArr[10] * z + matArr[14];
            }
            pieces.push(worldEdges);
            pieceFloats += worldEdges.length;
            if (pieceFloats >= (published ? BLOCK_FLOATS : 400_000)) flushPieces();
            budget.addFloats(worldEdges.length + worldEdges.length / 3);
          }

          if (performance.now() - sliceStart > 30) {
            onEdgeProgress?.(Math.round(((ci + 1) / ordered.length) * 100));
            await yieldNow();
            if (cancelled) return;
            sliceStart = performance.now();
          }
        }
      }
      if (cancelled) return;
      setEdgesLimited(budget.limited);

      flushPieces();
      if (!published) clearEdges();
      onEdgeProgress?.(null);
      ref.requestRender();
    };

    void build();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edgeKey, hiddenTypes, hiddenStoreys, hiddenElementIds, showEdges, clashIsolationKey, edgeFocus]);

  // Exploded view: every level (storey / top-level group, whatever the format provides) is lifted by its rank
  // times a step. Done by moving the BatchedMesh instances, so picking, layers and sections keep working.
  const origMatrices = useRef(new WeakMap<THREE.BatchedMesh, Map<number, THREE.Matrix4>>());
  const explodeOffsets = useRef(new Map<string, number>());
  useEffect(() => {
    const ref = sceneRefs.current;
    if (!ref) return;
    const t = Math.max(0, Math.min(1, explode ?? 0));
    const sums = new Map<string, { sum: number; n: number }>();
    let minY = Infinity;
    let maxY = -Infinity;
    for (const m of models) {
      if (!m.visible) continue;
      for (const el of m.elements.values()) {
        if (el.worldBox.isEmpty() || el.renderInstances.length === 0) continue;
        const acc = sums.get(el.storeyName) ?? { sum: 0, n: 0 };
        acc.sum += el.worldBox.min.y;
        acc.n += 1;
        sums.set(el.storeyName, acc);
        minY = Math.min(minY, el.worldBox.min.y);
        maxY = Math.max(maxY, el.worldBox.max.y);
      }
    }
    const ranked = [...sums.entries()].map(([k, v]) => [k, v.sum / v.n] as const).sort((a, b) => a[1] - b[1]);
    const step = ranked.length > 1 && isFinite(maxY - minY) ? (t * (maxY - minY) * 0.5) / (ranked.length - 1) : 0;
    const offsets = new Map<string, number>();
    ranked.forEach(([k], i) => offsets.set(k, i * step));
    explodeOffsets.current = offsets;
    const tmp = new THREE.Matrix4();
    const shift = new THREE.Matrix4();
    const touched = new Set<THREE.BatchedMesh>();
    for (const m of models) {
      for (const el of m.elements.values()) {
        const off = offsets.get(el.storeyName) ?? 0;
        for (const inst of el.renderInstances) {
          let store = origMatrices.current.get(inst.batch);
          if (!store) {
            store = new Map();
            origMatrices.current.set(inst.batch, store);
          }
          let orig = store.get(inst.instanceId);
          if (!orig) {
            if (off === 0 && t === 0) continue; // nothing moved yet, nothing to restore
            orig = inst.batch.getMatrixAt(inst.instanceId, new THREE.Matrix4());
            store.set(inst.instanceId, orig.clone());
          }
          inst.batch.setMatrixAt(inst.instanceId, off === 0 ? orig : tmp.multiplyMatrices(shift.makeTranslation(0, off, 0), orig));
          touched.add(inst.batch);
        }
      }
    }
    for (const b of touched) {
      b.boundingBox = null;
      b.boundingSphere = null;
    }
    ref.edgeGroup.visible = t === 0;
    ref.requestRender();
  }, [explode, models]);

  // The selection outline follows its level in the exploded view (kept apart so a click does not rewrite every instance).
  useEffect(() => {
    const ref = sceneRefs.current;
    if (!ref) return;
    let y = 0;
    if (selectedElementId && (explode ?? 0) > 0) {
      const cut = selectedElementId.lastIndexOf(':');
      const model = models.find((m) => m.id === selectedElementId.slice(0, cut));
      const el =
        model?.elements.get(Number(selectedElementId.slice(cut + 1))) ??
        (model ? [...model.elements.values()].find((e) => e.id === selectedElementId) : undefined);
      y = el ? (explodeOffsets.current.get(el.storeyName) ?? 0) : 0;
    }
    if (ref.selectionGroup.position.y !== y) {
      ref.selectionGroup.position.y = y;
      ref.requestRender();
    }
  }, [explode, models, selectedElementId]);

  // Switching the measure kind or leaving the measure tool drops a half-finished measurement.
  useEffect(() => {
    const r = sceneRefs.current;
    if (!r) return;
    r.pendingPoint = null;
    r.multiPts = [];
    r.multiLine.visible = false;
    r.pendingMarker.visible = false;
    r.previewLine.visible = false;
    r.requestRender();
  }, [measureKind, activeTool]);

  // Sync persistent 3D measurement lines & markers
  useEffect(() => {
    const ref = sceneRefs.current;
    if (!ref) return;

    // Remove everything from the previous build, including nested groups and fat-line materials.
    while (ref.measureGroup.children.length > 0) {
      const ch = ref.measureGroup.children[0];
      ref.measureGroup.remove(ch);
      ch.traverse((o) => {
        const obj = o as THREE.Mesh;
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material?.dispose?.();
      });
    }

    // Adaptive contrast: the overlay pass samples the picture behind the line and uses the inverse colour,
    // or black/white over mid-grey, plus a thin outline in the opposite tone (see utils/adaptiveLine.ts).
    const makeMat = (width: number, outline: boolean) => makeAdaptiveLineMaterial(ref.adaptive, width, outline);
    const addInverseLine = (parent: THREE.Object3D, geom: LineSegmentsGeometry, order: number, width: number) => {
      const outline = new LineSegments2(geom, makeMat(width + 2, true));
      outline.renderOrder = order - 1;
      outline.raycast = () => {};
      parent.add(outline);
      const line = new LineSegments2(geom, makeMat(width, false));
      line.renderOrder = order;
      line.raycast = () => {};
      parent.add(line);
    };

    for (const m of measurements) {
      if (m.points && m.points.length >= 3 && (m.kind === 'angle' || m.kind === 'area')) {
        const vs = m.points.map((q) => new THREE.Vector3(q[0], q[1], q[2]));
        const seg: number[] = [];
        const n = m.kind === 'area' ? vs.length : vs.length - 1;
        for (let i = 0; i < n; i++) {
          const a = vs[i];
          const b = vs[(i + 1) % vs.length];
          seg.push(a.x, a.y, a.z, b.x, b.y, b.z);
        }
        addInverseLine(ref.measureGroup, new LineSegmentsGeometry().setPositions(seg), 980, 3);
        const crossG = new LineSegmentsGeometry().setPositions([-1, 0, 0, 1, 0, 0, 0, -1, 0, 0, 1, 0]);
        for (const pt of vs) {
          const cross = new THREE.Group();
          cross.position.copy(pt);
          cross.userData.screenPx = 7;
          addInverseLine(cross, crossG, 982, 3);
          ref.measureGroup.add(cross);
        }
        continue;
      }
      const v1 = new THREE.Vector3(...m.p1);
      const v2 = new THREE.Vector3(...m.p2);

      const measureLine = new LineSegmentsGeometry().setPositions([v1.x, v1.y, v1.z, v2.x, v2.y, v2.z]);
      addInverseLine(ref.measureGroup, measureLine, 980, 3);

      // CAD-style endpoint cross: small, fixed screen size (see updateMeasureMarkers), always on top.
      const crossGeom = new LineSegmentsGeometry().setPositions([-1, 0, 0, 1, 0, 0, 0, -1, 0, 0, 1, 0]);
      for (const pt of [v1, v2]) {
        const cross = new THREE.Group();
        cross.position.copy(pt);
        cross.userData.screenPx = 7;
        addInverseLine(cross, crossGeom, 982, 3);
        ref.measureGroup.add(cross);
      }
    }

    ref.requestRender();
  }, [measurements, unitSystem]);

  useEffect(() => {
    sceneRefs.current?.requestRender();
  }, [showMeasureLabels]);

  useEffect(() => {
    if (!cameraStateGetterRef) return;
    cameraStateGetterRef.current = () => {
      const ref = sceneRefs.current;
      if (!ref) return { position: [0, 0, 0], target: [0, 0, 0] };
      const p = ref.camera.position.clone();
      const tg = ref.controls.target;
      if (stateRef.current.orthoMode) {
        // report the equivalent perspective camera so saved views, links and BCF stay valid in either projection
        const off = p.clone().sub(tg);
        const d = off.length();
        if (d > 1e-9) {
          const h = 2 * d * Math.tan(THREE.MathUtils.degToRad(ref.camera.fov) / 2);
          p.copy(tg).addScaledVector(off.normalize(), h / (2 * Math.tan(THREE.MathUtils.degToRad(50) / 2)));
        }
      }
      return { position: [p.x, p.y, p.z], target: [tg.x, tg.y, tg.z] };
    };
    return () => {
      cameraStateGetterRef.current = null;
    };
  }, [cameraStateGetterRef]);

  useEffect(() => {
    if (!planRenderRef) return;
    planRenderRef.current = (req) => sceneRefs.current?.renderPlan(req) ?? null;
    return () => {
      planRenderRef.current = null;
    };
  }, [planRenderRef]);

  useEffect(() => {
    if (!clashShotRef) return;
    clashShotRef.current = (shot) => sceneRefs.current?.captureFrom(shot) ?? null;
    return () => {
      clashShotRef.current = null;
    };
  }, [clashShotRef]);

  useEffect(() => {
    if (!pngGetterRef) return;
    pngGetterRef.current = () => {
      const ref = sceneRefs.current;
      if (!ref) return null;
      try {
        ref.renderNow(); // the drawing buffer is only readable right after a render
        return ref.renderer.domElement.toDataURL('image/png');
      } catch {
        return null;
      }
    };
    return () => {
      pngGetterRef.current = null;
    };
  }, [pngGetterRef]);

  useEffect(() => {
    if (!snapshotGetterRef) return;
    snapshotGetterRef.current = () => {
      const ref = sceneRefs.current;
      if (!ref) return null;
      try {
        ref.renderNow(); // the drawing buffer is only readable right after a render
        const src = ref.renderer.domElement;
        const w = Math.min(640, src.width);
        const h = Math.max(1, Math.round((src.height * w) / Math.max(1, src.width)));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const g = c.getContext('2d');
        if (!g) return null;
        g.drawImage(src, 0, 0, w, h);
        return c.toDataURL('image/jpeg', 0.8);
      } catch {
        return null;
      }
    };
    return () => {
      snapshotGetterRef.current = null;
    };
  }, [snapshotGetterRef]);

  // Axis-aligned views (top/front/right...) and the rotation lock that protects them from accidental orbiting
  const axisAligned = compass.length === 3 && compass.some((a) => Math.abs(a.z) > 0.995);
  useEffect(() => {
    onAxisAlignedChange?.(axisAligned);
  }, [axisAligned, onAxisAlignedChange]);
  useEffect(() => {
    const ref = sceneRefs.current;
    if (ref) ref.controls.enableRotate = !(rotateLock && axisAligned);
  }, [rotateLock, axisAligned]);

  // Camera Presets & Focus Commands
  useEffect(() => {
    const ref = sceneRefs.current;
    if (!ref || !cameraCommand) return;
    // Apply each command once; re-running on `models` changes (tint, opacity...) must not move the camera.
    if (lastCameraSeqRef.current === cameraCommand.seq) return;
    lastCameraSeqRef.current = cameraCommand.seq;
    ref.applyCameraCommand(cameraCommand);
  }, [cameraCommand, models]);

  return (
    <div
      className={`relative w-full h-full overflow-hidden bg-[#0F2342] ${
        activeTool === 'measure'
          ? 'cursor-crosshair'
          : navMode === 'walk'
            ? 'cursor-grab active:cursor-grabbing'
            : 'cursor-default'
      }`}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div ref={containerRef} className="w-full h-full touch-none select-none" />

      {edgesLimited && showEdges && (
        <div className="pointer-events-none absolute left-3 bottom-16 z-10 px-2 py-1 rounded-md bg-[#141922]/85 border border-white/10 text-[10px] text-slate-400">
          {t.viewport.edgesLimited}
        </div>
      )}

      {isCoarsePointer && (
        <>
          {onToggleMeasure && (
            <button
              onClick={onToggleMeasure}
              aria-pressed={activeTool === 'measure'}
              className={`absolute right-3 bottom-24 z-20 w-14 h-14 rounded-full border flex items-center justify-center shadow-lg backdrop-blur ${
                activeTool === 'measure'
                  ? 'bg-sky-500 border-sky-300 text-white'
                  : 'bg-[#141922]/90 border-white/20 text-slate-200'
              }`}
            >
              <Ruler className="w-6 h-6" />
            </button>
          )}
          {navMode === 'walk' && <TouchJoystick />}
        </>
      )}

      {/* Projected 3D measurement labels */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden z-10">
        {projectedLabels.map((lbl) => (
          <div
            key={lbl.id + (flashMeasureId?.id === lbl.id ? `:${flashMeasureId.n}` : '')}
            ref={(node) => {
              if (node) labelEls.current.set(lbl.id, node);
              else labelEls.current.delete(lbl.id);
            }}
            onClick={lbl.isPreview ? undefined : () => onPickMeasurement?.(lbl.id)}
            style={{
              transform: `translate3d(${lbl.x.toFixed(2)}px, ${lbl.y.toFixed(2)}px, 0) translate(-50%, -120%)`,
              fontSize: `${measureLabelSize}px`,
              willChange: 'transform',
            }}
            className={`${lbl.isPreview ? '' : 'pointer-events-auto cursor-pointer'} absolute top-0 left-0 px-2.5 py-1 rounded-md border font-mono tabular-nums whitespace-nowrap shadow-md ${
              flashMeasureId?.id === lbl.id ? 'kubiro-flash ring-2 ring-sky-300' : ''
            } ${
              lbl.isPreview
                ? 'bg-[#0B1320]/95 border-sky-400/60 text-sky-300'
                : 'bg-[#121822]/95 border-sky-500/50 text-slate-100'
            }`}
          >
            <div className="font-semibold leading-tight">{lbl.text}</div>
            {lbl.subtext && (
              <div style={{ fontSize: `${Math.max(10, Math.round(measureLabelSize * 0.8))}px` }} className="text-slate-400 leading-tight mt-0.5">
                {lbl.subtext}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Red markers for far-away CAD objects (always visible, click to jump there) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden z-10">
        {strayMarks.map((m) => (
          <button
            key={m.id}
            type="button"
            title={t.stray.jump}
            onClick={() => (onSelectSheet ? onSelectSheet(m.modelId, m.sheetId) : onFocusBox?.(m.box))}
            style={{ transform: `translate3d(${Math.round(m.x)}px, ${Math.round(m.y)}px, 0) translate(-50%, -50%)` }}
            className="pointer-events-auto absolute top-0 left-0 flex items-center gap-1 text-red-400"
          >
            {m.edge ? (
              <span style={{ transform: `rotate(${m.angle}deg)` }} className="text-lg leading-none font-bold drop-shadow">
                ➤
              </span>
            ) : (
              <span className="block w-9 h-9 rounded-full border-[3px] border-red-500 shadow-[0_0_0_2px_rgba(0,0,0,0.6)]" />
            )}
            <span className="px-1.5 py-0.5 rounded bg-[#2a0f12]/90 border border-red-500/60 text-[11px] font-mono whitespace-nowrap">
              {m.label}
            </span>
          </button>
        ))}
      </div>

      {/* View compass: axes / view cube / north arrow (style is remembered, see ViewCompass) */}
      {compass.length === 3 && (
        <ViewCompass
          axes={compass}
          north={northVec ?? undefined}
          lowered={compassLowered}
          onView={(dir) => sceneRefs.current?.applyCameraCommand({ type: 'view-dir', dir })}
        />
      )}

      {/* Snap mode indicator while measuring */}
      {activeTool === 'measure' && (
        <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-10 px-3 py-1.5 rounded-md bg-[#121822]/92 border border-white/10 text-xs text-slate-200 flex items-center gap-2">
          <span
            className={`w-2 h-2 rounded-full ${
              snapKind === 'vertex'
                ? 'bg-cyan-400'
                : snapKind === 'surface'
                  ? 'bg-slate-200'
                  : 'bg-slate-600'
            }`}
          />
          <span>
            {snapHint === 'perp'
              ? t.viewportSnap.perp
              : snapHint === 'shortest'
                ? t.viewportSnap.shortest
                : snapKind === 'vertex'
              ? t.viewportSnap.vertex
              : snapKind === 'surface'
                ? (window.matchMedia?.('(pointer: coarse)').matches ? t.viewportSnap.surfaceTouch : t.viewportSnap.surface)
                : t.viewportSnap.none}
          </span>
        </div>
      )}

      {/* WebGL Context Lost Fallback */}
      {contextLost && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0E1116]/95 p-6">
          <div className="max-w-md text-center space-y-2 border border-white/10 bg-[#141922] p-6 rounded-xl">
            <h3 className="text-base font-semibold text-white">
              {t.viewportWebglLost.title}
            </h3>
            <p className="text-sm text-slate-400">
              {t.viewportWebglLost.desc}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
