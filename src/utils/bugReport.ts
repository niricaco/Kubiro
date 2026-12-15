import type { LoadedIfcModel } from '../types/bim';
import { buildLabel } from '../buildInfo';
import { getStalls, heapMb, likelyCause } from './perfWatch';

export interface ReportOptions {
  app: boolean;
  perf: boolean;
  longTasks: boolean;
  /** summary only (counts) or every recorded stall */
  longTasksDetail: 'summary' | 'full';
  settings: boolean;
  models: boolean;
  fileNames: boolean;
}

export const defaultReportOptions: ReportOptions = {
  app: true,
  perf: true,
  longTasks: true,
  longTasksDetail: 'summary',
  settings: false,
  models: true,
  fileNames: false,
};

export interface ReportContext {
  models: LoadedIfcModel[];
  clashCount: number;
  settings: Record<string, string | number | boolean>;
  frameMs?: { avg: number; worst: number } | null;
  drawCalls?: number | null;
}

const fmtExt = (name: string) => (name.split('.').pop() ?? '?').toLowerCase().slice(0, 8);

/** Builds the Markdown report. Only the sections the user ticked are included; nothing leaves the page. */
export function buildReport(note: string, opts: ReportOptions, ctx: ReportContext): string {
  const out: string[] = [];
  out.push('### What happened', note.trim() || '_(please describe what you were doing)_', '');
  if (opts.app) {
    out.push(
      '### App and browser',
      `- Kubiro: ${buildLabel}`,
      `- Browser: ${navigator.userAgent}`,
      `- Platform: ${navigator.platform || '?'} · cores ${navigator.hardwareConcurrency ?? '?'} · memory ${(navigator as any).deviceMemory ?? '?'} GB`,
      `- Screen: ${window.screen.width}x${window.screen.height} @${window.devicePixelRatio}x · window ${window.innerWidth}x${window.innerHeight}`,
      `- Language: ${navigator.language}`,
      '',
    );
  }
  if (opts.perf) {
    const heap = heapMb();
    out.push(
      '### Performance',
      `- Frame time: ${ctx.frameMs ? `${ctx.frameMs.avg.toFixed(1)} ms avg, ${ctx.frameMs.worst.toFixed(0)} ms worst` : 'not measured (turn on the performance overlay)'}`,
      `- Draw calls: ${ctx.drawCalls ?? '?'}`,
      `- JS heap: ${heap === null ? 'not available in this browser' : `${heap} MB`}`,
      '',
    );
  }
  if (opts.longTasks) {
    const stalls = getStalls();
    const big = stalls.filter((s) => s.durationMs >= 1000);
    out.push(
      '### Long stalls',
      `- Recorded stalls of 0.5 s or more: ${stalls.length} (of which 1 s or more: ${big.length})`,
      `- Most likely cause: ${likelyCause(stalls)}`,
    );
    if (opts.longTasksDetail === 'full') {
      for (const s of stalls) out.push(`  - at ${(s.at / 1000).toFixed(1)} s: ${s.durationMs} ms, ${s.source}${s.script ? ` (${s.script})` : ''}`);
    } else if (stalls.length) {
      const total = stalls.reduce((a, s) => a + s.durationMs, 0);
      out.push(`- Total stalled time: ${(total / 1000).toFixed(1)} s, longest ${Math.max(...stalls.map((s) => s.durationMs))} ms`);
    }
    const ext = stalls.find((s) => s.source === 'extension');
    if (ext?.script) out.push(`- Browser extension involved: ${ext.script}`);
    out.push('');
  }
  if (opts.settings) {
    out.push('### Settings', ...Object.entries(ctx.settings).map(([k, v]) => `- ${k}: ${v}`), '');
  }
  if (opts.models) {
    out.push('### Models (counts only)', `- Models loaded: ${ctx.models.length}`, `- Clashes listed: ${ctx.clashCount}`);
    ctx.models.forEach((m, i) => {
      const label = opts.fileNames ? m.fileName : `model ${i + 1} (.${fmtExt(m.fileName)})`;
      out.push(`- ${label}: ${m.elementCount} elements, ${m.triangleCount} triangles, ${(m.fileSize / 1048576).toFixed(1)} MB`);
    });
    out.push('');
  }
  out.push('_Report built in the browser from the ticked sections; no geometry and no file contents are included._');
  return out.join('\n');
}

export const ISSUE_URL = 'https://github.com/niricaco/Kubiro/issues/new';
/** Browsers and GitHub cut very long addresses: longer reports are copied instead. */
export const MAX_URL_BODY = 6000;
/** GitHub answers 414 above about 8 KB of address; the limit is on the encoded address, not the text. */
export const MAX_ISSUE_URL = 7500;
const CUT_NOTE = '\n\n_(cut: paste the full copied report here)_';

export function issueUrl(title: string, body: string): { url: string; truncated: boolean } {
  const make = (b: string) => `${ISSUE_URL}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(b)}`;
  // whole characters only: cutting inside an emoji's surrogate pair would make encodeURIComponent throw
  const chars = Array.from(body);
  if (chars.length <= MAX_URL_BODY) {
    const full = make(body);
    if (full.length <= MAX_ISSUE_URL) return { url: full, truncated: false };
  }
  // accents and line breaks grow 3-6x when encoded: find the longest prefix whose address still fits
  let lo = 0;
  let hi = Math.min(chars.length, MAX_URL_BODY);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (make(chars.slice(0, mid).join('') + CUT_NOTE).length <= MAX_ISSUE_URL) lo = mid;
    else hi = mid - 1;
  }
  return { url: make(chars.slice(0, lo).join('') + CUT_NOTE), truncated: true };
}
