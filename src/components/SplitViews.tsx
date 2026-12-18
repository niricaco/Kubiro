import React, { createContext, useContext, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Maximize } from 'lucide-react';
import { makeGridMaterial, type GridPlane } from '../utils/gridMaterial';
import { detectSoftwareGl } from '../utils/softwareGl';
import { useTranslation } from '../i18n/useTranslation';

/** What the main viewport hands out so extra views can draw the very same scene (shared selection, clipping, colours). */
export interface SplitSceneApi {
  scene: THREE.Scene;
  grid: THREE.Object3D;
  /** Called after every frame of the main view. */
  onFrame(cb: () => void): () => void;
  clipActive(): boolean;
  requestPrimary(): void;
  /** Clicks, hovers and snapping in this element run the main view's select / measure code through the given camera. */
  registerView(el: HTMLElement, camera: THREE.Camera, target: THREE.Vector3): () => void;
  /** Sizes the snap marker for the camera about to draw. */
  prepareMarker(camera: THREE.Camera, heightPx: number): void;
  /** True when finished measurements or a first-point cross have to be drawn over the views. */
  overlayActive(): boolean;
  /**
   * Draws the measurement overlay (finished measurements, first-point cross) on the picture of the viewport that is set
   * on the renderer. `copy` is true for the first view of a frame: the picture is copied once for all of them.
   */
  drawOverlay(renderer: THREE.WebGLRenderer, camera: THREE.Camera, cssWidth: number, cssHeight: number, copy: boolean): void;
}

export type SplitKind = 'top' | 'front' | 'side' | 'persp';
export type SplitMode = 'none' | 'two' | 'four';

// viewer axes: x east, y up, z = -north. Camera direction (from the model towards the camera) and screen "up" per view.
const DIRS: Record<SplitKind, { dir: [number, number, number]; up: [number, number, number] }> = {
  top: { dir: [0, 1, 0], up: [0, 0, -1] },
  front: { dir: [0, 0, 1], up: [0, 1, 0] },
  side: { dir: [1, 0, 0], up: [0, 1, 0] },
  persp: { dir: [1, 0.8, 1], up: [0, 1, 0] },
};

interface ViewState {
  kind: SplitKind;
  host: HTMLElement;
  getBox: () => THREE.Box3 | null;
  camera: THREE.OrthographicCamera | THREE.PerspectiveCamera;
  controls: OrbitControls;
  halfH: number;
  aspect: number;
  gridMesh: THREE.Mesh;
  gridMat: THREE.ShaderMaterial;
  gridPlane: GridPlane;
  unregister: (() => void) | null;
  onChange: () => void;
}

/**
 * All extra views share ONE renderer (one WebGL context, one set of compiled shaders, one drawing buffer): a canvas laid over
 * the split area draws each view into its own rectangle (viewport + scissor). Separate contexts per view compiled every
 * shader again and again and used a multiple of the GPU memory, which froze machines without a GPU for many seconds.
 */
export class SplitController {
  readonly views = new Map<SplitKind, ViewState>();
  private api: React.MutableRefObject<SplitSceneApi | null>;
  private sceneApi: SplitSceneApi | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private envTex: THREE.Texture | null = null;
  private offFrame: (() => void) | null = null;
  private raf = 0;
  private resizeRaf = 0;
  private disposed = false;
  private ro: ResizeObserver | null = null;
  private drawing = false;
  lowRes = false;

  constructor(api: React.MutableRefObject<SplitSceneApi | null>) {
    this.api = api;
  }

  /** The canvas over the split area is there (or gone). */
  setCanvas(canvas: HTMLCanvasElement | null) {
    if (canvas === this.canvas) return;
    this.teardownRenderer();
    this.canvas = canvas;
    if (canvas) this.start();
  }

  private start() {
    if (this.disposed || !this.canvas) return;
    const sceneApi = this.api.current;
    if (!sceneApi) {
      // the main view is not up yet (start with a saved split layout): try again next frame
      this.raf = requestAnimationFrame(() => this.start());
      return;
    }
    this.sceneApi = sceneApi;
    const canvas = this.canvas;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: !detectSoftwareGl(), alpha: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = true;
    this.renderer = renderer;
    // the environment light of the main view is a texture of the main renderer's own GL context: this one bakes its own
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04, 0.1, 100, { size: 128 }).texture;
    pmrem.dispose();
    for (const v of this.views.values()) this.register(v);
    this.offFrame = sceneApi.onFrame(() => this.render());
    this.ro = new ResizeObserver(() => this.resizeSoon());
    this.ro.observe(canvas);
    this.resizeAll();
    for (const v of this.views.values()) this.fit(v);
  }

  /** Size changes of a frame (a divider being dragged) are handled once, in the next frame. */
  resizeSoon() {
    if (this.resizeRaf || this.disposed) return;
    this.resizeRaf = requestAnimationFrame(() => {
      this.resizeRaf = 0;
      this.resizeAll();
    });
  }

  private register(v: ViewState) {
    if (!this.sceneApi || v.unregister) return;
    v.unregister = this.sceneApi.registerView(v.host, v.camera, v.controls.target);
  }

  private teardownRenderer() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.resizeRaf) cancelAnimationFrame(this.resizeRaf);
    this.resizeRaf = 0;
    this.offFrame?.();
    this.offFrame = null;
    this.ro?.disconnect();
    this.ro = null;
    for (const v of this.views.values()) {
      v.unregister?.();
      v.unregister = null;
    }
    this.envTex?.dispose();
    this.envTex = null;
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.forceContextLoss(); // frees the GPU context at once (switching the layout repeatedly must not exhaust them)
      this.renderer = null;
    }
    this.sceneApi = null;
  }

  dispose() {
    this.disposed = true;
    this.teardownRenderer();
    for (const v of [...this.views.values()]) this.removeView(v.kind);
  }

  setLowRes(on: boolean) {
    if (this.lowRes === on) return;
    this.lowRes = on;
    this.resizeAll();
  }

  addView(kind: SplitKind, host: HTMLElement, getBox: () => THREE.Box3 | null): ViewState {
    const old = this.views.get(kind);
    if (old) this.removeView(kind);
    const ortho = kind !== 'persp';
    const camera = ortho ? new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000) : new THREE.PerspectiveCamera(50, 1, 0.05, 1000);
    const controls = new OrbitControls(camera, host);
    controls.enableDamping = false;
    controls.zoomToCursor = true;
    if (ortho) {
      controls.enableRotate = false;
      controls.screenSpacePanning = true;
      controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
      controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
    }
    // own grid for this view (the main grid shader follows the main camera): a floor grid in plan and perspective views,
    // an elevation grid in front and side views
    const gridPlane: GridPlane = kind === 'front' ? 'xy' : kind === 'side' ? 'zy' : 'xz';
    const gridMat = makeGridMaterial(gridPlane);
    const gridGeo = new THREE.PlaneGeometry(1, 1);
    if (gridPlane === 'xz') gridGeo.rotateX(-Math.PI / 2);
    else if (gridPlane === 'zy') gridGeo.rotateY(Math.PI / 2);
    const gridMesh = new THREE.Mesh(gridGeo, gridMat);
    gridMesh.frustumCulled = false;
    gridMesh.renderOrder = -1;
    const v: ViewState = { kind, host, getBox, camera, controls, halfH: 1, aspect: 1, gridMesh, gridMat, gridPlane, unregister: null, onChange: () => this.render() };
    controls.addEventListener('change', v.onChange);
    this.views.set(kind, v);
    if (this.renderer) {
      this.register(v);
      this.resizeView(v);
      this.fit(v);
    }
    return v;
  }

  removeView(kind: SplitKind) {
    const v = this.views.get(kind);
    if (!v) return;
    v.unregister?.();
    v.controls.removeEventListener('change', v.onChange);
    v.controls.dispose();
    v.gridMesh.geometry.dispose();
    v.gridMat.dispose();
    this.views.delete(kind);
    this.render();
  }

  private resizeView(v: ViewState) {
    const w = Math.max(1, v.host.clientWidth);
    const h = Math.max(1, v.host.clientHeight);
    v.aspect = w / h;
    const cam = v.camera;
    if (cam instanceof THREE.OrthographicCamera) {
      cam.left = -v.halfH * v.aspect;
      cam.right = v.halfH * v.aspect;
      cam.top = v.halfH;
      cam.bottom = -v.halfH;
    } else {
      cam.aspect = v.aspect;
    }
    cam.updateProjectionMatrix();
  }

  private resizeAll() {
    const r = this.renderer;
    const c = this.canvas;
    if (!r || !c) return;
    const w = Math.max(1, c.clientWidth);
    const h = Math.max(1, c.clientHeight);
    // a new drawing buffer is only allocated when something changed (software GL pays dearly for that)
    const pr = Math.min(window.devicePixelRatio, 2) * (this.lowRes ? 0.5 : 1);
    const cur = r.getSize(new THREE.Vector2());
    if (r.getPixelRatio() !== pr || cur.x !== w || cur.y !== h) {
      r.setPixelRatio(pr);
      r.setSize(w, h, false);
    }
    for (const v of this.views.values()) this.resizeView(v);
    this.render();
  }

  /** Frames `box` (or just moves over to `point`, keeping the zoom) in every extra view, each in its own direction. */
  focus(target: { box: THREE.Box3 } | { point: THREE.Vector3 }) {
    for (const v of this.views.values()) {
      if ('box' in target) this.fit(v, target.box);
      else {
        const shift = target.point.clone().sub(v.controls.target);
        v.camera.position.add(shift);
        v.controls.target.add(shift);
        v.controls.update();
      }
    }
    this.render();
  }

  fit(v: ViewState, only?: THREE.Box3) {
    const b = only ?? v.getBox();
    const box = b && !b.isEmpty() ? b : new THREE.Box3(new THREE.Vector3(-5, -5, -5), new THREE.Vector3(5, 5, 5));
    const c = box.getCenter(new THREE.Vector3());
    const s = box.getSize(new THREE.Vector3());
    const diag = Math.max(s.length(), 1);
    const { dir, up } = DIRS[v.kind];
    const d = new THREE.Vector3(...dir).normalize();
    const cam = v.camera;
    cam.up.set(...up);
    cam.position.copy(c).addScaledVector(d, diag * 1.5);
    v.controls.target.copy(c);
    if (cam instanceof THREE.OrthographicCamera) {
      const hs = v.kind === 'top' ? s.x : v.kind === 'front' ? s.x : s.z;
      const vs = v.kind === 'top' ? s.z : s.y;
      v.halfH = Math.max(vs, hs / v.aspect, 0.5) * 0.55;
      cam.zoom = 1;
      cam.near = 0.01;
      cam.far = diag * 4;
      cam.left = -v.halfH * v.aspect;
      cam.right = v.halfH * v.aspect;
      cam.top = v.halfH;
      cam.bottom = -v.halfH;
      cam.updateProjectionMatrix();
    } else {
      cam.position.copy(c).addScaledVector(d, diag * 0.9);
      cam.near = Math.max(diag / 5000, 0.01);
      cam.far = diag * 20;
      cam.updateProjectionMatrix();
    }
    v.controls.update();
    this.render();
  }

  fitAll() {
    for (const v of this.views.values()) this.fit(v);
  }

  private updateGrid(v: ViewState) {
    const tg = v.controls.target;
    const cam = v.camera;
    const mat = v.gridMat;
    const mesh = v.gridMesh;
    if (cam instanceof THREE.OrthographicCamera) {
      const ext = (Math.max(v.halfH * v.aspect, v.halfH) / cam.zoom) * 4;
      const u = v.gridPlane === 'zy' ? tg.z : tg.x;
      const w = v.gridPlane === 'xz' ? tg.z : tg.y;
      if (v.gridPlane === 'xz') {
        mesh.scale.set(ext, 1, ext);
        mesh.position.set(tg.x, -0.02, tg.z);
      } else if (v.gridPlane === 'xy') {
        mesh.scale.set(ext, ext, 1);
        mesh.position.set(tg.x, tg.y, tg.z);
      } else {
        mesh.scale.set(1, ext, ext);
        mesh.position.set(tg.x, tg.y, tg.z);
      }
      mat.uniforms.uCam.value.set(u, w);
      mat.uniforms.uFade.value = ext;
      mat.uniforms.uLevel.value = Math.log10(Math.max(0.02, v.halfH / cam.zoom));
    } else {
      const far = cam.far;
      mesh.scale.set(far * 2, 1, far * 2);
      mesh.position.set(cam.position.x, -0.02, cam.position.z);
      mat.uniforms.uCam.value.set(cam.position.x, cam.position.z);
      mat.uniforms.uFade.value = Math.min(far * 0.9, Math.max(200, cam.position.distanceTo(tg) * 60));
      mat.uniforms.uLevel.value = Math.log10(Math.max(0.02, Math.abs(cam.position.y + 0.02), cam.position.distanceTo(tg) * 0.3));
    }
  }

  /** Draws every view into its rectangle of the shared canvas. */
  render() {
    const r = this.renderer;
    const c = this.canvas;
    const sceneApi = this.sceneApi;
    if (!r || !c || !sceneApi || this.disposed || this.drawing) return;
    this.drawing = true;
    const { scene, grid } = sceneApi;
    const gridWas = grid.visible;
    const envWas = scene.environment;
    const cw = Math.max(1, c.clientWidth);
    const ch = Math.max(1, c.clientHeight);
    const cr = c.getBoundingClientRect();
    const showGrid = grid.userData.wanted !== false;
    const rects: { v: ViewState; x: number; y: number; w: number; h: number }[] = [];
    try {
      grid.visible = false; // the main grid shader follows the main camera only
      scene.environment = this.envTex;
      r.localClippingEnabled = sceneApi.clipActive();
      r.setScissorTest(true);
      r.setViewport(0, 0, cw, ch);
      r.setScissor(0, 0, cw, ch);
      r.setClearColor(0x000000, 0);
      r.clear(); // everything outside the views stays transparent
      for (const v of this.views.values()) {
        const hr = v.host.getBoundingClientRect();
        const w = Math.round(hr.width);
        const h = Math.round(hr.height);
        if (w < 2 || h < 2) continue;
        const x = Math.round(hr.left - cr.left);
        const y = Math.round(ch - (hr.top - cr.top) - h);
        rects.push({ v, x, y, w, h });
        r.setViewport(x, y, w, h);
        r.setScissor(x, y, w, h);
        if (showGrid) {
          this.updateGrid(v);
          scene.add(v.gridMesh);
        }
        sceneApi.prepareMarker(v.camera, h);
        try {
          r.render(scene, v.camera);
        } finally {
          if (showGrid) scene.remove(v.gridMesh);
        }
      }
      if (rects.length && sceneApi.overlayActive()) {
        let first = true;
        for (const { v, x, y, w, h } of rects) {
          r.setViewport(x, y, w, h);
          r.setScissor(x, y, w, h);
          sceneApi.drawOverlay(r, v.camera, w, h, first);
          first = false;
        }
      }
    } finally {
      scene.environment = envWas;
      grid.visible = gridWas;
      r.setScissorTest(false);
      this.drawing = false;
    }
  }
}

const SPLIT_FOCUS_EVENT = 'kubiro:split-focus';
type SplitFocus = { box: THREE.Box3 } | { point: THREE.Vector3 };
/** Asks every extra view to frame a box or move to a point (the main camera is moved by the caller). */
export function focusSplitViews(target: SplitFocus) {
  window.dispatchEvent(new CustomEvent<SplitFocus>(SPLIT_FOCUS_EVENT, { detail: target }));
}

const SplitContext = createContext<SplitController | null>(null);

/** Owns the one renderer of the extra views; the views and the canvas inside it are drawn by it. */
export const SplitProvider: React.FC<{ api: React.MutableRefObject<SplitSceneApi | null>; lowRes?: boolean; children: React.ReactNode }> = ({ api, lowRes, children }) => {
  const ref = useRef<SplitController | null>(null);
  if (!ref.current) ref.current = new SplitController(api);
  const ctl = ref.current;
  useEffect(() => {
    ctl.setLowRes(!!lowRes);
  }, [ctl, lowRes]);
  useEffect(() => () => ctl.dispose(), [ctl]);
  useEffect(() => {
    // a module's viewport.focus moves the main camera and, with it, every split view
    const on = (e: Event) => ctl.focus((e as CustomEvent<SplitFocus>).detail);
    window.addEventListener(SPLIT_FOCUS_EVENT, on);
    return () => window.removeEventListener(SPLIT_FOCUS_EVENT, on);
  }, [ctl]);
  return <SplitContext.Provider value={ctl}>{children}</SplitContext.Provider>;
};

/** The canvas laid over the whole split area (it lets every pointer event through to the views below it). */
export const SplitCanvas: React.FC = () => {
  const ctl = useContext(SplitContext);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ctl || !ref.current) return;
    ctl.setCanvas(ref.current);
    return () => ctl.setCanvas(null);
  }, [ctl]);
  return <canvas ref={ref} data-split-canvas="" className="pointer-events-none absolute inset-0 z-[1] w-full h-full" />;
};

interface Props {
  kind: SplitKind;
  /** The box of what is visible (viewer metres). */
  getBox: () => THREE.Box3 | null;
  /** Changes when the visible models change: the view frames them again. */
  fitKey: string;
  /** Bumped by the main view's "fit": all views frame the model again. */
  refitSeq?: number;
  /** Draw at half the resolution (for weak devices: a quarter of the pixels). */
  lowRes?: boolean;
  onToggleLowRes?: () => void;
}

/** One extra view: its own camera and controls on the same scene. Top/Front/Side are parallel projections. */
export const ExtraView: React.FC<Props> = ({ kind, getBox, fitKey, refitSeq, lowRes, onToggleLowRes }) => {
  const { t } = useTranslation();
  const ctl = useContext(SplitContext);
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<ViewState | null>(null);
  const getBoxRef = useRef(getBox);
  getBoxRef.current = getBox;

  useEffect(() => {
    if (!ctl || !host.current) return;
    const el = host.current;
    viewRef.current = ctl.addView(kind, el, () => getBoxRef.current());
    // the view's own size changes (a divider is dragged): the shared canvas draws it again
    const ro = new ResizeObserver(() => ctl.resizeSoon());
    ro.observe(el);
    return () => {
      ro.disconnect();
      ctl.removeView(kind);
      viewRef.current = null;
    };
  }, [ctl, kind]);

  useEffect(() => {
    if (viewRef.current) ctl?.fit(viewRef.current);
  }, [ctl, fitKey, refitSeq]);

  const labels: Record<SplitKind, string> = { top: t.split.top, front: t.split.front, side: t.split.side, persp: t.split.persp };
  return (
    <div className="relative flex-1 min-h-0 min-w-0 border border-white/10" data-testid={`split-${kind}`}>
      <div ref={host} data-split-view={kind} className="absolute inset-0 touch-none select-none" onContextMenu={(e) => e.preventDefault()} />
      <div className="pointer-events-none absolute left-2 top-2 z-[2] px-1.5 py-0.5 rounded bg-[#11151c]/80 border border-white/10 text-[10px] font-semibold text-slate-300">{labels[kind]}</div>
      {onToggleLowRes && (
        <button
          onClick={onToggleLowRes}
          title={t.split.lowRes}
          aria-label={t.split.lowRes}
          aria-pressed={!!lowRes}
          data-testid="split-lowres"
          className={`absolute right-9 top-2 z-[2] px-1.5 py-0.5 rounded border border-white/10 text-[10px] font-semibold ${lowRes ? 'bg-sky-500/40 text-sky-100' : 'bg-[#11151c]/80 hover:bg-[#11151c] text-slate-300'}`}
        >
          ½
        </button>
      )}
      <button
        onClick={() => viewRef.current && ctl?.fit(viewRef.current)}
        title={t.split.fit}
        aria-label={t.split.fit}
        className="absolute right-2 top-2 z-[2] p-1 rounded bg-[#11151c]/80 hover:bg-[#11151c] border border-white/10 text-slate-300"
      >
        <Maximize className="w-3 h-3" />
      </button>
    </div>
  );
};
