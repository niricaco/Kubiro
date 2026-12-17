import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Maximize } from 'lucide-react';
import { makeGridMaterial, type GridPlane } from '../utils/gridMaterial';
import { useTranslation } from '../i18n/useTranslation';

/** What the main viewport hands out so extra views can draw the very same scene (shared selection, clipping, colours). */
export interface SplitSceneApi {
  scene: THREE.Scene;
  grid: THREE.Object3D;
  /** Called after every frame of the main view. */
  onFrame(cb: () => void): () => void;
  clipActive(): boolean;
  requestPrimary(): void;
  /** Clicks, hovers and snapping in this canvas run the main view's select / measure code through the given camera. */
  registerView(el: HTMLElement, camera: THREE.Camera, target: THREE.Vector3): () => void;
  /** Sizes the snap marker for the camera about to draw. */
  prepareMarker(camera: THREE.Camera, heightPx: number): void;
  /** Draws the measurement overlay (finished measurements, first-point cross) on this view's picture. */
  drawOverlay(renderer: THREE.WebGLRenderer, camera: THREE.Camera, cssWidth: number, cssHeight: number): void;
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

interface Props {
  api: React.MutableRefObject<SplitSceneApi | null>;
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

/** One extra view: its own renderer, camera and controls on the same scene. Top/Front/Side are parallel projections. */
export const ExtraView: React.FC<Props> = ({ api, kind, getBox, fitKey, refitSeq, lowRes, onToggleLowRes }) => {
  const { t } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const fitRef = useRef<() => void>(() => undefined);
  const resizeRef = useRef<() => void>(() => undefined);
  const lowResRef = useRef(!!lowRes);
  lowResRef.current = !!lowRes;
  const [tick, setTick] = useState(0);
  const getBoxRef = useRef(getBox);
  getBoxRef.current = getBox;

  useEffect(() => {
    const el = host.current;
    const sceneApi = api.current;
    if (!el) return;
    if (!sceneApi) {
      // the main view is not up yet (start with a saved split layout): try again next frame
      const id = requestAnimationFrame(() => setTick((n) => n + 1));
      return () => cancelAnimationFrame(id);
    }
    const ortho = kind !== 'persp';
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * (lowResRef.current ? 0.5 : 1));
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.dataset.splitView = kind;
    el.appendChild(renderer.domElement);
    const camera: THREE.Camera = ortho ? new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000) : new THREE.PerspectiveCamera(50, 1, 0.05, 1000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.zoomToCursor = true;
    if (ortho) {
      controls.enableRotate = false;
      controls.screenSpacePanning = true;
      controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
      controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
    }
    let aspect = 1;
    let halfH = 1;
    let disposed = false;
    const unregister = sceneApi.registerView(renderer.domElement, camera, controls.target);

    // The environment light of the main view is a texture of the main renderer's own GL context, so this view bakes its own
    // (without it the surfaces come out darker here).
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Own grid for this view (the main grid shader follows the main camera): a floor grid in plan and perspective views,
    // an elevation grid in front and side views.
    const gridPlane: GridPlane = kind === 'front' ? 'xy' : kind === 'side' ? 'zy' : 'xz';
    const gridMat = makeGridMaterial(gridPlane);
    const gridGeo = new THREE.PlaneGeometry(1, 1);
    if (gridPlane === 'xz') gridGeo.rotateX(-Math.PI / 2);
    else if (gridPlane === 'zy') gridGeo.rotateY(Math.PI / 2);
    const gridMesh = new THREE.Mesh(gridGeo, gridMat);
    gridMesh.frustumCulled = false;
    gridMesh.renderOrder = -1;
    const updateGrid = () => {
      const tg = controls.target;
      if (camera instanceof THREE.OrthographicCamera) {
        const ext = (Math.max(halfH * aspect, halfH) / camera.zoom) * 4;
        const u = gridPlane === 'zy' ? tg.z : tg.x;
        const v = gridPlane === 'xz' ? tg.z : tg.y;
        if (gridPlane === 'xz') {
          gridMesh.scale.set(ext, 1, ext);
          gridMesh.position.set(tg.x, -0.02, tg.z);
        } else if (gridPlane === 'xy') {
          gridMesh.scale.set(ext, ext, 1);
          gridMesh.position.set(tg.x, tg.y, tg.z);
        } else {
          gridMesh.scale.set(1, ext, ext);
          gridMesh.position.set(tg.x, tg.y, tg.z);
        }
        gridMat.uniforms.uCam.value.set(u, v);
        gridMat.uniforms.uFade.value = ext;
        gridMat.uniforms.uLevel.value = Math.log10(Math.max(0.02, halfH / camera.zoom));
      } else {
        const far = (camera as THREE.PerspectiveCamera).far;
        gridMesh.scale.set(far * 2, 1, far * 2);
        gridMesh.position.set(camera.position.x, -0.02, camera.position.z);
        gridMat.uniforms.uCam.value.set(camera.position.x, camera.position.z);
        gridMat.uniforms.uFade.value = Math.min(far * 0.9, Math.max(200, camera.position.distanceTo(tg) * 60));
        gridMat.uniforms.uLevel.value = Math.log10(Math.max(0.02, Math.abs(camera.position.y + 0.02), camera.position.distanceTo(tg) * 0.3));
      }
    };

    const render = () => {
      if (disposed) return;
      const { scene, grid } = sceneApi;
      const gridWas = grid.visible;
      const envWas = scene.environment;
      grid.visible = false; // the main grid shader follows the main camera only
      const showGrid = grid.userData.wanted !== false;
      if (showGrid) {
        updateGrid();
        scene.add(gridMesh);
      }
      scene.environment = envTex;
      renderer.localClippingEnabled = sceneApi.clipActive();
      sceneApi.prepareMarker(camera, el.clientHeight);
      try {
        renderer.render(scene, camera);
        sceneApi.drawOverlay(renderer, camera, el.clientWidth, el.clientHeight);
      } finally {
        scene.environment = envWas;
        if (showGrid) scene.remove(gridMesh);
        grid.visible = gridWas;
      }
    };
    const resize = () => {
      const w = Math.max(1, el.clientWidth);
      const h = Math.max(1, el.clientHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * (lowResRef.current ? 0.5 : 1));
      renderer.setSize(w, h);
      aspect = w / h;
      if (camera instanceof THREE.OrthographicCamera) {
        camera.left = -halfH * aspect;
        camera.right = halfH * aspect;
        camera.top = halfH;
        camera.bottom = -halfH;
      } else if (camera instanceof THREE.PerspectiveCamera) {
        camera.aspect = aspect;
      }
      (camera as THREE.OrthographicCamera | THREE.PerspectiveCamera).updateProjectionMatrix();
      render();
    };
    const fit = () => {
      const b = getBoxRef.current();
      const box = b && !b.isEmpty() ? b : new THREE.Box3(new THREE.Vector3(-5, -5, -5), new THREE.Vector3(5, 5, 5));
      const c = box.getCenter(new THREE.Vector3());
      const s = box.getSize(new THREE.Vector3());
      const diag = Math.max(s.length(), 1);
      const { dir, up } = DIRS[kind];
      const d = new THREE.Vector3(...dir).normalize();
      camera.up.set(...up);
      camera.position.copy(c).addScaledVector(d, diag * 1.5);
      controls.target.copy(c);
      if (camera instanceof THREE.OrthographicCamera) {
        const hs = kind === 'top' ? s.x : kind === 'front' ? s.x : s.z;
        const vs = kind === 'top' ? s.z : s.y;
        halfH = Math.max(vs, hs / aspect, 0.5) * 0.55;
        camera.zoom = 1;
        camera.near = 0.01;
        camera.far = diag * 4;
        camera.left = -halfH * aspect;
        camera.right = halfH * aspect;
        camera.top = halfH;
        camera.bottom = -halfH;
        camera.updateProjectionMatrix();
      } else if (camera instanceof THREE.PerspectiveCamera) {
        camera.position.copy(c).addScaledVector(d, diag * 0.9);
        camera.near = Math.max(diag / 5000, 0.01);
        camera.far = diag * 20;
        camera.updateProjectionMatrix();
      }
      controls.update();
      render();
    };
    fitRef.current = fit;
    resizeRef.current = resize;
    controls.addEventListener('change', render);
    const off = sceneApi.onFrame(render);
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();
    fit();
    return () => {
      disposed = true;
      off();
      unregister();
      envTex.dispose();
      gridGeo.dispose();
      gridMat.dispose();
      ro.disconnect();
      controls.removeEventListener('change', render);
      controls.dispose();
      renderer.dispose();
      // free the WebGL context at once: browsers allow only ~16 and drop the oldest (the main view) when more are open,
      // so switching the split layout a few times must not pile them up
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, tick]);

  useEffect(() => {
    fitRef.current();
  }, [fitKey, refitSeq]);
  useEffect(() => {
    resizeRef.current();
  }, [lowRes]);

  const labels: Record<SplitKind, string> = { top: t.split.top, front: t.split.front, side: t.split.side, persp: t.split.persp };
  return (
    <div className="relative flex-1 min-h-0 min-w-0 border border-white/10 bg-[#0F2342]" data-testid={`split-${kind}`}>
      <div ref={host} className="absolute inset-0 touch-none select-none" onContextMenu={(e) => e.preventDefault()} />
      <div className="pointer-events-none absolute left-2 top-2 px-1.5 py-0.5 rounded bg-[#11151c]/80 border border-white/10 text-[10px] font-semibold text-slate-300">{labels[kind]}</div>
      {onToggleLowRes && (
        <button
          onClick={onToggleLowRes}
          title={t.split.lowRes}
          aria-label={t.split.lowRes}
          aria-pressed={!!lowRes}
          data-testid="split-lowres"
          className={`absolute right-9 top-2 px-1.5 py-0.5 rounded border border-white/10 text-[10px] font-semibold ${lowRes ? 'bg-sky-500/40 text-sky-100' : 'bg-[#11151c]/80 hover:bg-[#11151c] text-slate-300'}`}
        >
          ½
        </button>
      )}
      <button
        onClick={() => fitRef.current()}
        title={t.split.fit}
        aria-label={t.split.fit}
        className="absolute right-2 top-2 p-1 rounded bg-[#11151c]/80 hover:bg-[#11151c] border border-white/10 text-slate-300"
      >
        <Maximize className="w-3 h-3" />
      </button>
    </div>
  );
};
