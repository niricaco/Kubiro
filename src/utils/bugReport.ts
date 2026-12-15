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

export function issueUrl(title: string, body: string): { url: string; truncated: boolean } {
  const truncated = body.length > MAX_URL_BODY;
  const b = truncated ? `${body.slice(0, MAX_URL_BODY)}\n\n_(cut: paste the full copied report here)_` : body;
  return { url: `${ISSUE_URL}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(b)}`, truncated };
}
