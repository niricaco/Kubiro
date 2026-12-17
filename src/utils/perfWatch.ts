/**
 * Watches for long main-thread stalls and tells where they most likely come from.
 * Everything stays in the page: nothing is sent anywhere. Chromium reports long tasks and (newer versions) long
 * animation frames with the script that ran; other browsers simply report nothing, which is handled gracefully.
 */
export type StallSource = 'own' | 'extension' | 'unknown';

export interface Stall {
  /** ms since the page started */
  at: number;
  durationMs: number;
  source: StallSource;
  /** host or scheme of the script that ran (never a full URL with a path) */
  script?: string;
}

const MAX_STALLS = 60;
/** a stall counts as unusual from this length */
export const STALL_MS = 1000;
/** this many unusual stalls within the window raise the notice */
export const STALL_COUNT = 3;
export const STALL_WINDOW_MS = 60_000;

const stalls: Stall[] = [];
const listeners = new Set<() => void>();
let noticeAt = -Infinity;
let started = false;
let totalLongTasks = 0;

export const classifyScripts = (urls: string[], ownOrigin: string): { source: StallSource; script?: string } => {
  let own = 0;
  for (const u of urls) {
    if (/^(chrome|moz|safari-web|ms-browser)-extension:/i.test(u)) {
      const host = u.replace(/^([a-z-]+:\/\/[^/]+).*$/i, '$1');
      return { source: 'extension', script: host };
    }
    if (u && (u.startsWith(ownOrigin) || u.startsWith('blob:'))) own++;
  }
  if (own > 0) return { source: 'own' };
  return { source: 'unknown' };
};

/** True when the recent unusual stalls justify the notice (several within a short window). */
export const shouldNotify = (list: Stall[], now: number, lastNoticeAt: number, quietUntil = -Infinity): boolean => {
  if (now - lastNoticeAt < 10 * 60_000) return false;
  const recent = list.filter((s) => s.durationMs >= STALL_MS && now - s.at <= STALL_WINDOW_MS && s.at > quietUntil);
  return recent.length >= STALL_COUNT;
};

/** Best guess for the notice: where did the stalled time go? */
export const likelyCause = (list: Stall[]): StallSource => {
  const big = list.filter((s) => s.durationMs >= STALL_MS);
  const ext = big.filter((s) => s.source === 'extension').length;
  const own = big.filter((s) => s.source === 'own').length;
  if (ext > 0 && ext >= own) return 'extension';
  if (own > ext) return 'own';
  return 'unknown';
};

const emit = () => listeners.forEach((l) => l());

export const subscribePerf = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

export const getStalls = () => stalls.slice();
export const getLongTaskCount = () => totalLongTasks;
/** Stalls up to this time do not raise the notice: opening big files is expected to stall (they stay in the bug report). */
let quietUntil = -Infinity;
export const quietStallsNow = () => {
  quietUntil = performance.now();
};
export const noticeDue = () => shouldNotify(stalls, performance.now(), noticeAt, quietUntil);
export const markNoticeShown = () => {
  noticeAt = performance.now();
};
export const resetStalls = () => {
  stalls.length = 0;
  emit();
};

const push = (s: Stall) => {
  stalls.push(s);
  if (stalls.length > MAX_STALLS) stalls.shift();
  emit();
};

export function startPerfWatch() {
  if (started || typeof PerformanceObserver === 'undefined') return;
  started = true;
  const supported = PerformanceObserver.supportedEntryTypes ?? [];
  const own = window.location.origin;
  try {
    if (supported.includes('long-animation-frame')) {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as any[]) {
          if (e.duration < 200) continue;
          totalLongTasks++;
          const urls: string[] = (e.scripts ?? []).map((sc: any) => String(sc.sourceURL ?? sc.invoker ?? ''));
          const c = classifyScripts(urls, own);
          if (e.duration >= 500) push({ at: e.startTime, durationMs: Math.round(e.duration), ...c });
        }
      }).observe({ type: 'long-animation-frame', buffered: true });
    } else if (supported.includes('longtask')) {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          totalLongTasks++;
          if (e.duration >= 500) push({ at: e.startTime, durationMs: Math.round(e.duration), source: 'unknown' });
        }
      }).observe({ type: 'longtask', buffered: true });
    }
  } catch {
    // unsupported entry type: no watch, nothing breaks
  }
}

/** Frame-time sampler for the overlay (only runs while the overlay is on). */
export function sampleFrames(onSample: (avgMs: number, worstMs: number) => void): () => void {
  let raf = 0;
  let last = performance.now();
  let sum = 0;
  let n = 0;
  let worst = 0;
  let windowStart = last;
  const tick = (t: number) => {
    const dt = t - last;
    last = t;
    sum += dt;
    n++;
    if (dt > worst) worst = dt;
    if (t - windowStart >= 1000) {
      onSample(sum / Math.max(1, n), worst);
      sum = 0;
      n = 0;
      worst = 0;
      windowStart = t;
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}

export const heapMb = (): number | null => {
  const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return m ? Math.round(m.usedJSHeapSize / 1048576) : null;
};
