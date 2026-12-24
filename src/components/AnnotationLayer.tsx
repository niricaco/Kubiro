import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Cloud,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileText,
  Hand,
  History,
  Image as ImageIcon,
  Pencil,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import type { LoadedIfcModel } from '../types/bim';
import { useTranslation } from '../i18n/useTranslation';
import { deliverFile } from '../utils/exportFile';
import { backupMarkupState } from '../utils/driveRuntime';
import { DriveChip } from './DrivePanel';
import { hasPending, listHistory, markChanged, markExported, pushHistory, readFlags, type HistoryEntry } from '../utils/markupHistory';
import {
  ANNOTATION_COLORS,
  ANNOTATION_WIDTHS,
  annotationKey,
  arrowHead,
  distToPolyline,
  fromStored,
  jpegToPdf,
  ANNOTATIONS_KEY,
  loadAnnotations,
  mergeStoredAnnotations,
  outlinePoints,
  saveAnnotations,
  thinStroke,
  toStored,
  type Annotation,
  type AnnotationApi,
  type AnnotationKind,
  type V3,
} from '../utils/annotations';

type Tool = AnnotationKind | 'erase';

interface Op {
  type: 'add' | 'remove';
  key: string;
  item: Annotation;
}

export interface MarkupBcf {
  fileName: string;
  snapshot: string;
  notes: string[];
  count: number;
}

interface Props {
  apiRef: React.MutableRefObject<AnnotationApi | null>;
  models: LoadedIfcModel[];
  /** True once the viewport exists (the API is filled after its first render). */
  ready: boolean;
  onExportBcf: (m: MarkupBcf) => void;
}

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const TOOLS: { id: Tool; icon: React.ReactNode }[] = [
  { id: 'pen', icon: <Pencil size={16} /> },
  { id: 'text', icon: <Type size={16} /> },
  { id: 'rect', icon: <Square size={16} /> },
  { id: 'cloud', icon: <Cloud size={16} /> },
  { id: 'arrow', icon: <ArrowUpRight size={16} /> },
  { id: 'erase', icon: <Eraser size={16} /> },
];

const modelKey = (m: LoadedIfcModel) => annotationKey(m.fileName, m.fileSize);
const ratioOf = (m: LoadedIfcModel) => m.drawingScale?.ratio ?? 1;

/** Draws one mark in screen pixels (shared by the live overlay and the exported picture). */
export function drawMark(
  ctx: CanvasRenderingContext2D,
  kind: AnnotationKind,
  px: { x: number; y: number }[],
  color: string,
  width: number,
  scale: number,
  text?: string,
): void {
  if (px.length === 0) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width * scale;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const S = (v: number) => v * scale;
  if (kind === 'pen') {
    ctx.beginPath();
    ctx.moveTo(S(px[0].x), S(px[0].y));
    if (px.length === 1) ctx.lineTo(S(px[0].x) + 0.01, S(px[0].y));
    for (let i = 1; i < px.length - 1; i++) {
      // smooth through the midpoints
      ctx.quadraticCurveTo(S(px[i].x), S(px[i].y), S((px[i].x + px[i + 1].x) / 2), S((px[i].y + px[i + 1].y) / 2));
    }
    if (px.length > 1) ctx.lineTo(S(px[px.length - 1].x), S(px[px.length - 1].y));
    ctx.stroke();
  } else if (kind === 'rect' && px.length >= 2) {
    ctx.strokeRect(S(Math.min(px[0].x, px[1].x)), S(Math.min(px[0].y, px[1].y)), S(Math.abs(px[1].x - px[0].x)), S(Math.abs(px[1].y - px[0].y)));
  } else if (kind === 'cloud' && px.length >= 2) {
    const w = Math.abs(px[1].x - px[0].x), h = Math.abs(px[1].y - px[0].y);
    const step = Math.max(14, Math.min(34, Math.min(w, h) / 2.5 || 14));
    const o = outlinePoints(px[0].x, px[0].y, px[1].x, px[1].y, step);
    ctx.beginPath();
    ctx.moveTo(S(o[0].x), S(o[0].y));
    for (let i = 1; i < o.length; i++) {
      const a = o[i - 1], b = o[i];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      // clockwise walk on screen: the bulge points to the right-hand side of travel, which is outwards
      const bulge = len * 0.45;
      ctx.quadraticCurveTo(S((a.x + b.x) / 2 + (dy / len) * bulge), S((a.y + b.y) / 2 - (dx / len) * bulge), S(b.x), S(b.y));
    }
    ctx.stroke();
  } else if (kind === 'arrow' && px.length >= 2) {
    const [a, b] = px;
    ctx.beginPath();
    ctx.moveTo(S(a.x), S(a.y));
    ctx.lineTo(S(b.x), S(b.y));
    const [h1, h2] = arrowHead(a.x, a.y, b.x, b.y, 10 + width * 2);
    ctx.moveTo(S(h1.x), S(h1.y));
    ctx.lineTo(S(b.x), S(b.y));
    ctx.lineTo(S(h2.x), S(h2.y));
    ctx.stroke();
  } else if (kind === 'text' && text) {
    const fs = 15 * scale;
    ctx.font = `600 ${fs}px system-ui, sans-serif`;
    ctx.textBaseline = 'top';
    const lines = text.split('\n');
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const x = S(px[0].x), y = S(px[0].y);
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.fillRect(x - 4 * scale, y - 3 * scale, widest + 8 * scale, lines.length * fs * 1.25 + 6 * scale);
    ctx.strokeRect(x - 4 * scale, y - 3 * scale, widest + 8 * scale, lines.length * fs * 1.25 + 6 * scale);
    ctx.fillStyle = color;
    lines.forEach((l, i) => ctx.fillText(l, x, y + i * fs * 1.25));
  }
  ctx.restore();
}

/** Markup tools (pen, notes, shapes) drawn over any loaded drawing or model; stored per file on this device. */
export const AnnotationLayer: React.FC<Props> = ({ apiRef, models, ready, onExportBcf }) => {
  const { t } = useTranslation();
  const [active, setActive] = useState(false);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState(ANNOTATION_COLORS[0]);
  const [width, setWidth] = useState(ANNOTATION_WIDTHS[1]);
  const [finger, setFinger] = useState(false);
  const [show, setShow] = useState(true);
  const [version, setVersion] = useState(0);
  // the browser refused to store the markup (storage full): said in the bar, so nothing is lost unnoticed
  const [saveFailed, setSaveFailed] = useState(false);
  const [pending, setPending] = useState(() => hasPending());
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [delivered, setDelivered] = useState<string | null>(null);
  const [textEdit, setTextEdit] = useState<{ key: string; p: V3; x: number; y: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const byKey = useRef<Record<string, Annotation[]>>({});
  /** The marks of each file as they were when this tab and the store last agreed. */
  const synced = useRef<Record<string, Annotation[]>>({});
  const dirty = useRef<Set<string>>(new Set());
  const undoStack = useRef<Op[]>([]);
  const redoStack = useRef<Op[]>([]);
  const drag = useRef<{ key: string; id: number; kind: AnnotationKind | 'erase'; pts: V3[]; anchor: V3; sx: number; sy: number; moved: boolean; touch: boolean } | null>(null);
  const modelsRef = useRef(models);
  modelsRef.current = models;
  const live = useRef({ active, tool, color, width, finger, show });
  live.current = { active, tool, color, width, finger, show };

  // load stored markup of every model that is open (once per file)
  useEffect(() => {
    let changed = false;
    for (const m of models) {
      const k = modelKey(m);
      if (!(k in byKey.current)) {
        byKey.current[k] = loadAnnotations(k);
        synced.current[k] = byKey.current[k];
        changed = true;
      }
    }
    if (changed) setVersion((v) => v + 1);
  }, [models]);

  const keyOfModels = useMemo(() => new Map(models.map((m) => [modelKey(m), m] as const)), [models]);
  const keyModel = (k: string) => keyOfModels.get(k) ?? modelsRef.current.find((m) => modelKey(m) === k);
  const toViewer = (k: string, p: V3): V3 => {
    const m = keyModel(k);
    return fromStored(p, m?.originOffset, m ? ratioOf(m) : 1);
  };

  const screenPts = useCallback(
    (key: string, pts: V3[]) => {
      const api = apiRef.current;
      const out: { x: number; y: number }[] = [];
      if (!api) return out;
      for (const p of pts) {
        const s = api.project(toViewer(key, p));
        if (s) out.push(s);
      }
      return out;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [apiRef, keyOfModels],
  );

  const paint = useCallback(
    (ctx: CanvasRenderingContext2D, scale: number) => {
      const api = apiRef.current;
      if (!api) return;
      for (const [key, items] of Object.entries(byKey.current)) {
        if (!keyModel(key)?.visible) continue;
        for (const a of items) {
          const px = screenPts(key, a.pts);
          if (px.length === a.pts.length || (a.kind === 'pen' && px.length > 0)) drawMark(ctx, a.kind, px, a.color, a.width, scale, a.text);
        }
      }
      const d = drag.current;
      if (d && d.kind !== 'erase' && d.pts.length > 0) {
        const s = d.pts.map((p) => api.project(p)).filter((p): p is { x: number; y: number } => !!p);
        drawMark(ctx, d.kind, s, live.current.color, live.current.width, scale);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [apiRef, screenPts, keyOfModels],
  );

  const redraw = useCallback(() => {
    const c = canvasRef.current;
    const api = apiRef.current;
    if (!c || !api) return;
    const r = api.rect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    if (live.current.show) paint(ctx, dpr);
  }, [apiRef, paint]);

  useEffect(() => {
    if (!ready) return;
    const unsub = apiRef.current?.subscribe(redraw);
    redraw();
    return () => unsub?.();
  }, [ready, apiRef, redraw, version, show]);

  // save changed files (debounced, and at once when the tab is hidden: iPadOS may close a background tab)
  const flush = useCallback(() => {
    if (dirty.current.size === 0) return;
    let ok = true;
    let cameIn = false;
    for (const k of dirty.current) {
      // another tab may have marked the same file: keep its marks too
      const mine = byKey.current[k] ?? [];
      const merged = mergeStoredAnnotations(k, synced.current[k] ?? [], mine);
      if (merged.length !== mine.length || merged.some((a, i) => a.id !== mine[i].id)) cameIn = true;
      byKey.current[k] = merged;
      if (saveAnnotations(k, merged)) synced.current[k] = merged;
      else ok = false;
      void pushHistory(k, byKey.current[k] ?? []);
      backupMarkupState(k.split('|')[0], byKey.current[k] ?? [], k);
    }
    dirty.current.clear();
    markChanged();
    setPending(hasPending());
    setSaveFailed(!ok);
    if (cameIn) setVersion((v) => v + 1);
  }, []);
  // another tab stored markup: show it here as well
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== ANNOTATIONS_KEY) return;
      for (const k of Object.keys(byKey.current)) {
        if (dirty.current.has(k)) continue; // merged when it is saved, in a moment
        const merged = mergeStoredAnnotations(k, synced.current[k] ?? [], byKey.current[k]);
        const stored = new Set(loadAnnotations(k).map((a) => a.id));
        byKey.current[k] = merged;
        // a mark the browser had no room for stays this tab's own addition
        synced.current[k] = merged.filter((a) => stored.has(a.id));
      }
      setVersion((v) => v + 1);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  useEffect(() => {
    if (dirty.current.size === 0) return;
    const id = window.setTimeout(flush, 300);
    return () => window.clearTimeout(id);
  }, [version, flush]);
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flush);
    };
  }, [flush]);

  const apply = (op: Op, record: boolean) => {
    const list = byKey.current[op.key] ?? [];
    byKey.current[op.key] = op.type === 'add' ? [...list, op.item] : list.filter((x) => x.id !== op.item.id);
    dirty.current.add(op.key);
    if (record) {
      undoStack.current.push(op);
      redoStack.current = [];
    }
    setVersion((v) => v + 1);
  };
  const undo = () => {
    const op = undoStack.current.pop();
    if (!op) return;
    const inv: Op = { ...op, type: op.type === 'add' ? 'remove' : 'add' };
    apply(inv, false);
    redoStack.current.push(op);
  };
  const redo = () => {
    const op = redoStack.current.pop();
    if (!op) return;
    apply(op, false);
    undoStack.current.push(op);
  };

  const total = Object.values(byKey.current).reduce((n, l) => n + l.length, 0);

  const pickOwner = (p: V3): string | null => {
    let best: { k: string; d: number } | null = null;
    for (const m of modelsRef.current) {
      if (!m.visible || m.worldBox.isEmpty()) continue;
      const b = m.worldBox;
      const dx = Math.max(b.min.x - p[0], 0, p[0] - b.max.x);
      const dy = Math.max(b.min.y - p[1], 0, p[1] - b.max.y);
      const dz = Math.max(b.min.z - p[2], 0, p[2] - b.max.z);
      const d = Math.hypot(dx, dy, dz);
      if (!best || d < best.d) best = { k: modelKey(m), d };
    }
    return best?.k ?? null;
  };

  const eraseAt = (clientX: number, clientY: number) => {
    const api = apiRef.current;
    if (!api) return;
    const r = api.rect();
    const x = clientX - r.left, y = clientY - r.top;
    let best: { key: string; item: Annotation; d: number } | null = null;
    for (const [key, items] of Object.entries(byKey.current)) {
      for (const a of items) {
        const px = screenPts(key, a.pts);
        if (px.length === 0) continue;
        let d: number;
        if (a.kind === 'text') d = Math.max(0, Math.hypot(x - px[0].x - 20, y - px[0].y - 8) - 24);
        else if (a.kind === 'rect' || a.kind === 'cloud') {
          const o = outlinePoints(px[0].x, px[0].y, px[px.length - 1].x, px[px.length - 1].y, 40);
          d = distToPolyline(x, y, o);
        } else d = distToPolyline(x, y, px);
        if (d < 18 && (!best || d < best.d)) best = { key, item: a, d };
      }
    }
    if (best) apply({ type: 'remove', key: best.key, item: best.item }, true);
  };

  // gesture handling: the viewer hands us the pointerdown first; the rest of the gesture is followed on window
  useEffect(() => {
    const api = apiRef.current;
    if (!ready || !api) return;
    const finish = (commit: boolean) => {
      const d = drag.current;
      drag.current = null;
      api.release();
      if (!d) return;
      if (d.kind === 'erase') return;
      if (!commit) {
        redraw();
        return;
      }
      const L = live.current;
      const m = keyModel(d.key);
      const store = (p: V3) => toStored(p, m?.originOffset, m ? ratioOf(m) : 1);
      if (d.kind === 'text') {
        if (!d.moved) {
          const r = api.rect();
          const s = api.project(d.pts[0]);
          if (s) setTextEdit({ key: d.key, p: store(d.pts[0]), x: Math.min(s.x, r.width - 180), y: s.y });
        }
        redraw();
        return;
      }
      if (d.kind !== 'pen' && !d.moved) {
        redraw();
        return;
      }
      let pts = d.pts;
      if (d.kind === 'pen') {
        const sp = pts.map((p, i) => ({ ...(api.project(p) ?? { x: Infinity, y: Infinity }), i }));
        const thin = thinStroke(sp, 1.5);
        pts = thin.map((q) => d.pts[q.i]);
        if (pts.length > 600) pts = pts.filter((_, i) => i % Math.ceil(pts.length / 600) === 0 || i === pts.length - 1);
      } else pts = [d.pts[0], d.pts[d.pts.length - 1]];
      apply({ type: 'add', key: d.key, item: { id: newId(), kind: d.kind, color: L.color, width: L.width, pts: pts.map(store), t: Date.now() } }, true);
    };
    const onMove = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      if (d.kind === 'erase') {
        eraseAt(e.clientX, e.clientY);
        return;
      }
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 4) d.moved = true;
      const events = d.kind === 'pen' && typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      for (const ev of events.length ? events : [e]) {
        const p = api.unproject(ev.clientX, ev.clientY, d.anchor);
        if (!p) continue;
        if (d.kind === 'pen') d.pts.push(p);
        else d.pts = [d.pts[0], p];
      }
      redraw();
    };
    const onUp = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      finish(e.type === 'pointerup');
    };
    api.setInterceptor((e) => {
      const L = live.current;
      if (!L.active) return false;
      const touch = e.pointerType === 'touch';
      // a palm or finger landing while the Pencil (or mouse) draws: swallowed, so the stroke goes on and the view stays
      if (touch && drag.current && !drag.current.touch) return true;
      if (touch && drag.current) {
        finish(false); // a second finger: the user wants to pan or zoom
        return false;
      }
      if (touch && !L.finger) return false;
      if (e.button !== 0 || drag.current) return false;
      const p0 = api.unproject(e.clientX, e.clientY, null);
      if (!p0) return false;
      const key = pickOwner(p0);
      if (!key) return false;
      drag.current = { key, id: e.pointerId, kind: L.tool === 'erase' ? 'erase' : L.tool, pts: [p0], anchor: p0, sx: e.clientX, sy: e.clientY, moved: false, touch };
      if (L.tool === 'erase') eraseAt(e.clientX, e.clientY);
      return true;
    });
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      api.setInterceptor(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, apiRef, redraw, keyOfModels]);

  const commitText = (value: string) => {
    const te = textEdit;
    setTextEdit(null);
    const text = value.trim();
    if (!te || !text) return;
    apply({ type: 'add', key: te.key, item: { id: newId(), kind: 'text', color, width, pts: [te.p], text: text.slice(0, 500), t: Date.now() } }, true);
  };

  /** The view as a picture with the markup burned in; the long side is capped (tablet memory). */
  const compose = (maxSide: number): HTMLCanvasElement | null => {
    const api = apiRef.current;
    const base = api?.renderedCanvas();
    if (!api || !base || base.width === 0) return null;
    const k = Math.min(1, maxSide / Math.max(base.width, base.height));
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(base.width * k));
    out.height = Math.max(1, Math.round(base.height * k));
    const ctx = out.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(base, 0, 0, out.width, out.height);
    paint(ctx, out.width / api.rect().width);
    return out;
  };
  const stamp = () => new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const sourceName = () => {
    for (const k of Object.keys(byKey.current)) {
      const m = keyModel(k);
      if (m?.visible) return m.fileName;
    }
    return undefined;
  };
  /** Keeps a copy in the browser, opens the share sheet on a tablet (Files, Google Drive app) or downloads. */
  const save = async (blob: Blob, name: string) => {
    const r = await deliverFile(blob, name, sourceName());
    // a closed share sheet saved nothing: the markup stays marked as not exported
    if (r !== 'cancelled') markExported();
    setPending(hasPending());
    setDelivered(r === 'cancelled' ? t.markup.keptInApp : t.markup.delivered);
    window.setTimeout(() => setDelivered(null), 6000);
  };
  const dataUrlBytes = (url: string) => Uint8Array.from(atob(url.split(',')[1]), (ch) => ch.charCodeAt(0));
  const exportPng = () => {
    const c = compose(4096);
    if (c) void save(new Blob([dataUrlBytes(c.toDataURL('image/png')) as BlobPart], { type: 'image/png' }), `kubiro-markup-${stamp()}.png`);
  };
  const exportPdf = () => {
    const c = compose(4096);
    if (!c) return;
    const bytes = dataUrlBytes(c.toDataURL('image/jpeg', 0.9));
    void save(new Blob([jpegToPdf(bytes, c.width, c.height) as BlobPart], { type: 'application/pdf' }), `kubiro-markup-${stamp()}.pdf`);
  };
  const exportBcf = () => {
    const c = compose(1600);
    if (!c) return;
    const notes: string[] = [];
    let name = '';
    for (const [k, items] of Object.entries(byKey.current)) {
      const m = keyModel(k);
      if (!m?.visible) continue;
      name = name || m.fileName;
      for (const a of items) if (a.kind === 'text' && a.text) notes.push(a.text);
    }
    markExported();
    setPending(hasPending());
    onExportBcf({ fileName: name, snapshot: c.toDataURL('image/jpeg', 0.85), notes, count: total });
  };

  const btn = 'inline-flex items-center justify-center min-w-9 h-9 px-2 rounded-md text-xs border border-white/10 disabled:opacity-40';
  const on = 'bg-sky-500/25 text-sky-100 border-sky-400/50';
  const off = 'bg-[#141922]/92 text-slate-200 hover:bg-white/10';
  const label = (id: Tool) => (t.markup as Record<string, string>)[id];
  const ownCanvas = (
    <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none z-[5]" data-testid="markup-canvas" />
  );

  if (models.length === 0) return null;
  return (
    <>
      {ownCanvas}
      {!active && (
        <button
          className={`${btn} ${off} absolute right-3 top-3 z-20 gap-1.5`}
          onClick={() => {
            live.current.active = true;
            setActive(true);
          }}
          data-testid="markup-open"
          title={t.markup.open}
        >
          <Pencil size={15} />
          <span className="hidden sm:inline">{t.markup.open}</span>
          {total > 0 && <span className="text-[10px] text-sky-300">{total}</span>}
          {pending && total > 0 && <span className="w-2 h-2 rounded-full bg-amber-400" title={t.markup.pending} data-testid="markup-pending-dot" />}
        </button>
      )}
      {active && (
        <div
          className="absolute left-1/2 -translate-x-1/2 top-2 z-30 max-w-[calc(100%-1rem)] flex flex-wrap items-center justify-center gap-1.5 p-1.5 rounded-xl bg-[#0E1116]/95 border border-white/10 shadow-xl"
          data-testid="markup-bar"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {TOOLS.map((x) => (
            <button
              key={x.id}
              className={`${btn} ${tool === x.id ? on : off}`}
              onClick={() => {
                live.current.tool = x.id; // the next pointerdown may come before React re-renders
                setTool(x.id);
              }}
              title={label(x.id)}
              aria-label={label(x.id)}
              aria-pressed={tool === x.id}
              data-testid={`markup-tool-${x.id}`}
            >
              {x.icon}
            </button>
          ))}
          <span className="w-px h-6 bg-white/10" />
          {ANNOTATION_COLORS.map((c) => (
            <button
              key={c}
              className={`w-7 h-7 rounded-full border-2 ${color === c ? 'border-white' : 'border-white/20'}`}
              style={{ background: c }}
              onClick={() => {
                live.current.color = c;
                setColor(c);
              }}
              title={t.markup.color}
              aria-label={`${t.markup.color} ${c}`}
              data-testid="markup-color"
            />
          ))}
          {ANNOTATION_WIDTHS.map((w) => (
            <button
              key={w}
              className={`${btn} ${width === w ? on : off}`}
              onClick={() => {
                live.current.width = w;
                setWidth(w);
              }}
              aria-label={`${w}px`}
              data-testid="markup-width"
            >
              <span className="block rounded-full bg-current" style={{ width: 14, height: w }} />
            </button>
          ))}
          <span className="w-px h-6 bg-white/10" />
          <button className={`${btn} ${off}`} onClick={undo} title={t.markup.undo} aria-label={t.markup.undo} data-testid="markup-undo">
            <Undo2 size={16} />
          </button>
          <button className={`${btn} ${off}`} onClick={redo} title={t.markup.redo} aria-label={t.markup.redo} data-testid="markup-redo">
            <Redo2 size={16} />
          </button>
          <button
            className={`${btn} ${off}`}
            onClick={() => {
              live.current.finger = !finger;
              setFinger(!finger);
            }}
            title={t.markup.fingerHint}
            aria-pressed={finger}
            data-testid="markup-finger"
          >
            {finger ? <Pencil size={16} /> : <Hand size={16} />}
            <span className="ml-1">{finger ? t.markup.fingerDraws : t.markup.fingerNavigates}</span>
          </button>
          <button
            className={`${btn} ${off}`}
            onClick={() => setShow((v) => !v)}
            title={show ? t.markup.hide : t.markup.show}
            aria-label={show ? t.markup.hide : t.markup.show}
            data-testid="markup-toggle-visible"
          >
            {show ? <Eye size={16} /> : <EyeOff size={16} />}
          </button>
          <button
            className={`${btn} ${off}`}
            onClick={async () => {
              if (history) return setHistory(null);
              const keys = Object.keys(byKey.current);
              setHistory((await Promise.all(keys.map((k) => listHistory(k)))).flat().sort((a, b) => b.t - a.t));
            }}
            title={t.markup.history}
            aria-label={t.markup.history}
            data-testid="markup-history"
          >
            <History size={16} />
          </button>
          <button
            className={`${btn} ${off}`}
            disabled={total === 0}
            onClick={() => {
              if (!window.confirm(t.markup.clearConfirm)) return;
              for (const k of Object.keys(byKey.current)) {
                byKey.current[k] = [];
                dirty.current.add(k);
              }
              undoStack.current = [];
              redoStack.current = [];
              setVersion((v) => v + 1);
            }}
            title={t.markup.clear}
            aria-label={t.markup.clear}
            data-testid="markup-clear"
          >
            <Trash2 size={16} />
          </button>
          <span className="w-px h-6 bg-white/10" />
          <button className={`${btn} ${off}`} disabled={total === 0} onClick={exportBcf} title={t.markup.exportBcf} data-testid="markup-export-bcf">
            <Download size={16} />
            <span className="ml-1">BCF</span>
          </button>
          <button className={`${btn} ${off}`} onClick={exportPdf} title={t.markup.exportPdf} data-testid="markup-export-pdf">
            <FileText size={16} />
            <span className="ml-1">PDF</span>
          </button>
          <button className={`${btn} ${off}`} onClick={exportPng} title={t.markup.exportPng} aria-label={t.markup.exportPng} data-testid="markup-export-png">
            <ImageIcon size={16} />
          </button>
          <button className={`${btn} bg-sky-600 text-white border-sky-400/50`} onClick={() => {
              live.current.active = false;
              setActive(false);
            }} data-testid="markup-close">
            <X size={16} />
            <span className="ml-1">{t.markup.close}</span>
          </button>
          {history && (
            <div className="basis-full max-h-44 overflow-auto rounded-md border border-white/10 bg-[#141922] p-1 text-[11px]" data-testid="markup-history-list">
              {history.length === 0 && <div className="px-2 py-1 text-slate-400">{t.markup.historyEmpty}</div>}
              {history.map((h) => (
                <button
                  key={`${h.key}${h.t}`}
                  className="w-full flex justify-between gap-3 px-2 py-1.5 rounded hover:bg-white/10 text-left text-slate-200"
                  onClick={() => {
                    byKey.current[h.key] = h.items;
                    dirty.current.add(h.key);
                    undoStack.current = [];
                    redoStack.current = [];
                    setVersion((v) => v + 1);
                    setHistory(null);
                  }}
                >
                  <span className="truncate">{h.key.split('|')[0]}</span>
                  <span className="font-mono text-slate-400 shrink-0">
                    {new Date(h.t).toLocaleString()} · {h.count}
                  </span>
                </button>
              ))}
            </div>
          )}
          {pending && total > 0 && (
            <div className="basis-full text-center text-[11px] text-amber-300" data-testid="markup-pending">
              {t.markup.pending}
            </div>
          )}
          {delivered && (
            <div className="basis-full text-center text-[11px] text-emerald-300" data-testid="markup-delivered">
              {delivered}
            </div>
          )}
          <div className="basis-full text-center text-[10px] text-slate-400 px-1">
            {total === 0 ? t.markup.noMarks : t.markup.count.replace('{n}', String(total))} ·{' '}
            {saveFailed ? <span className="text-amber-300" data-testid="markup-save-failed">{t.markup.saveFailed}</span> : t.markup.savedLocal}{' '}
            <DriveChip />
          </div>
        </div>
      )}
      {textEdit && (
        <input
          autoFocus
          className="absolute z-40 w-44 px-2 py-1.5 rounded bg-white text-slate-900 border-2 text-base"
          style={{ left: textEdit.x, top: textEdit.y, borderColor: color }}
          placeholder={t.markup.textPlaceholder}
          maxLength={500}
          autoComplete="off"
          data-1p-ignore
          data-lpignore="true"
          data-form-type="other"
          data-testid="markup-text-input"
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitText((e.target as HTMLInputElement).value);
            else if (e.key === 'Escape') {
              (e.target as HTMLInputElement).value = '';
              setTextEdit(null);
            }
          }}
          onBlur={(e) => commitText(e.target.value)}
        />
      )}
    </>
  );
};
