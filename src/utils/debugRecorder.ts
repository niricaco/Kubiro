// Debug recording: a session log the user can export and send. Off by default, in memory only until exported,
// never uploaded. It holds events (pointer, wheel, keys, touch), the camera over time, the file names and sizes,
// the app version, browser and GPU, errors and (only on request) small screenshots. No model content is recorded.
import { buildLabel } from '../buildInfo';

export interface DebugEvent {
  /** Milliseconds since the recording started. */
  t: number;
  k: string;
  d?: Record<string, unknown>;
}

export interface DebugRecordingOptions {
  /** Small JPEG of the view every few seconds (off by default: a picture can show model content). */
  screenshots: boolean;
  /** Name the files (off: "file 1", "file 2" ...). */
  fileNames: boolean;
}

export interface DebugCapture {
  /** Small JPEG data URL of the view, or null. */
  screenshot: () => string | null;
}

const MAX_EVENTS = 30000;
const MAX_SHOTS = 40;

type Listener = () => void;

class Recorder {
  private events: DebugEvent[] = [];
  private t0 = 0;
  private started = '';
  private on = false;
  private opts: DebugRecordingOptions = { screenshots: false, fileNames: false };
  private cleanups: (() => void)[] = [];
  private listeners = new Set<Listener>();
  private lastCam = '';
  private shots = 0;
  private dropped = 0;
  private capture: DebugCapture | null = null;
  private gl: string | null = null;
  private fileMap = new Map<string, string>();
  private models: unknown[] = [];

  get active() {
    return this.on;
  }
  count() {
    return this.events.length;
  }
  subscribe(cb: Listener) {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }
  private emit() {
    for (const cb of [...this.listeners]) cb();
  }
  setCapture(c: DebugCapture | null) {
    this.capture = c;
  }

  private add(k: string, d?: Record<string, unknown>) {
    if (!this.on) return;
    if (this.events.length >= MAX_EVENTS) {
      this.dropped++;
      return;
    }
    this.events.push({ t: Math.round(performance.now() - this.t0), k, ...(d ? { d } : {}) });
  }
  /** Free-form note from the app (e.g. "models changed"). */
  note(k: string, d?: Record<string, unknown>) {
    this.add(k, d);
  }

  /** Error texts often name the file: without the opt-in, known file names are replaced by their labels. */
  private scrub(msg: string) {
    if (this.opts.fileNames) return msg;
    for (const [name, label] of this.fileMap) if (name) msg = msg.split(name).join(label);
    return msg;
  }

  /** Names in the log: real file names only when the user opted in. */
  private fileLabel(name: string) {
    if (this.opts.fileNames) return name;
    let l = this.fileMap.get(name);
    if (!l) {
      l = `file ${this.fileMap.size + 1}${/\.[a-z0-9]{2,5}$/i.exec(name)?.[0] ?? ''}`;
      this.fileMap.set(name, l);
    }
    return l;
  }
  setModels(list: { fileName: string; fileSize: number; schema: string; elementCount: number; triangleCount: number; visible: boolean }[]) {
    this.models = list.map((m) => ({ file: this.fileLabel(m.fileName), bytes: m.fileSize, format: m.schema, elements: m.elementCount, triangles: m.triangleCount, visible: m.visible }));
    this.add('models', { models: this.models });
  }

  private camera(): Record<string, unknown> | null {
    const c = document.querySelector('main canvas') as HTMLCanvasElement | null;
    if (!c?.dataset.camPos) return null;
    const num = (s?: string) => (s ? s.split(',').map(Number) : undefined);
    return {
      pos: num(c.dataset.camPos),
      target: num(c.dataset.camTarget),
      dist: c.dataset.camDist ? Number(c.dataset.camDist) : undefined,
      proj: c.dataset.camProj,
      stallFix: c.dataset.zoomStallFix ? Number(c.dataset.zoomStallFix) : 0,
    };
  }

  private glInfo(): string {
    if (this.gl !== null) return this.gl;
    try {
      const gl = document.createElement('canvas').getContext('webgl2') ?? document.createElement('canvas').getContext('webgl');
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      this.gl = gl && ext ? `${gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)} / ${gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)}` : 'unknown';
    } catch {
      this.gl = 'unknown';
    }
    return this.gl;
  }

  start(opts: DebugRecordingOptions) {
    if (this.on) return;
    this.opts = opts;
    this.events = [];
    this.fileMap.clear();
    this.shots = 0;
    this.dropped = 0;
    this.lastCam = '';
    this.t0 = performance.now();
    this.started = new Date().toISOString();
    this.on = true;
    const w = window;
    const listen = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      w.addEventListener(type, fn as EventListener, { capture: true, passive: true, ...o });
      this.cleanups.push(() => w.removeEventListener(type, fn as EventListener, { capture: true }));
    };
    const where = (e: MouseEvent) => {
      const c = document.querySelector('main canvas');
      const r = c?.getBoundingClientRect();
      const over = e.target === c ? 'canvas' : (e.target as HTMLElement | null)?.closest?.('[data-testid]')?.getAttribute('data-testid') ?? (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      return { x: Math.round(e.clientX), y: Math.round(e.clientY), ...(r ? { fx: +((e.clientX - r.left) / r.width).toFixed(3), fy: +((e.clientY - r.top) / r.height).toFixed(3) } : {}), over };
    };
    listen('pointerdown', (e) => this.add('pointerdown', { ...where(e), type: e.pointerType, button: e.button, buttons: e.buttons, mods: mods(e) }));
    listen('pointerup', (e) => this.add('pointerup', { ...where(e), type: e.pointerType, button: e.button }));
    listen('pointercancel', (e) => this.add('pointercancel', { type: e.pointerType }));
    let lastMove = 0;
    listen('pointermove', (e) => {
      const n = performance.now();
      if (n - lastMove < 100) return;
      lastMove = n;
      this.add('pointermove', { ...where(e), buttons: e.buttons });
    });
    listen('wheel', (e) => this.add('wheel', { ...where(e), dy: Math.round(e.deltaY), dx: Math.round(e.deltaX), mode: e.deltaMode, mods: mods(e), cam: this.camera() }));
    listen('keydown', (e) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
      // text typed into fields is never recorded; only that a key was pressed
      this.add('keydown', { code: typing ? 'typing' : e.code, mods: mods(e), repeat: e.repeat || undefined });
    });
    listen('keyup', (e) => {
      const el = e.target as HTMLElement | null;
      if (!(el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable))) this.add('keyup', { code: e.code });
    });
    listen('error', (e) => this.add('error', { message: this.scrub(String(e.message)).slice(0, 300), at: `${(e.filename || '').split('/').pop()}:${e.lineno}` }));
    listen('unhandledrejection', (e) => this.add('rejection', { message: this.scrub(String(e.reason instanceof Error ? e.reason.message : e.reason)).slice(0, 300) }));
    listen('resize', () => this.add('resize', { w: w.innerWidth, h: w.innerHeight }));
    listen('visibilitychange' as keyof WindowEventMap, () => this.add('visibility', { state: document.visibilityState }));
    const origErr = console.error;
    console.error = (...a: unknown[]) => {
      this.add('console.error', { message: this.scrub(a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ')).slice(0, 300) });
      origErr.apply(console, a as []);
    };
    this.cleanups.push(() => {
      console.error = origErr;
    });
    // camera: whenever it changed (checked 10 times a second), so before/after of every action is in the timeline
    const cam = window.setInterval(() => {
      const c = this.camera();
      const s = c ? JSON.stringify(c) : '';
      if (c && s !== this.lastCam) {
        this.lastCam = s;
        this.add('camera', c);
      }
    }, 100);
    this.cleanups.push(() => window.clearInterval(cam));
    if (opts.screenshots) {
      const shot = window.setInterval(() => {
        if (this.shots >= MAX_SHOTS || document.visibilityState !== 'visible') return;
        const url = this.capture?.screenshot();
        if (url) {
          this.shots++;
          this.add('screenshot', { image: url });
        }
      }, 5000);
      this.cleanups.push(() => window.clearInterval(shot));
    }
    this.add('start', { options: opts });
    this.emit();
  }

  stop() {
    if (!this.on) return;
    this.add('stop');
    this.on = false;
    for (const c of this.cleanups.splice(0)) c();
    this.emit();
  }

  /** The whole log as one JSON document (nothing leaves the browser until the user sends the file). */
  build(note = ''): string {
    const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { platform?: string; mobile?: boolean } };
    return JSON.stringify(
      {
        kubiroDebugLog: 1,
        kubiro: buildLabel,
        started: this.started,
        durationMs: this.events.length ? this.events[this.events.length - 1].t : 0,
        note: note || undefined,
        options: this.opts,
        environment: {
          userAgent: nav.userAgent,
          platform: nav.userAgentData?.platform ?? nav.platform,
          language: nav.language,
          screen: `${screen.width}x${screen.height}`,
          window: `${window.innerWidth}x${window.innerHeight}`,
          devicePixelRatio: window.devicePixelRatio,
          touchPoints: nav.maxTouchPoints,
          cores: nav.hardwareConcurrency,
          memoryGb: nav.deviceMemory,
          gpu: this.glInfo(),
        },
        models: this.models,
        droppedEvents: this.dropped || undefined,
        events: this.events,
      },
      null,
      0,
    );
  }
}

const mods = (e: MouseEvent | KeyboardEvent | WheelEvent) => [e.shiftKey && 'shift', e.ctrlKey && 'ctrl', e.altKey && 'alt', e.metaKey && 'meta'].filter(Boolean).join('+') || undefined;

export const debugRecorder = new Recorder();
