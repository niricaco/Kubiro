import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useTranslation } from '../i18n/useTranslation';
import {
  getLongTaskCount,
  getStalls,
  heapMb,
  likelyCause,
  markNoticeShown,
  noticeDue,
  quietStallsNow,
  sampleFrames,
  startPerfWatch,
  subscribePerf,
} from '../utils/perfWatch';

export const DESKTOP_URL = 'https://github.com/niricaco/Kubiro/releases/latest';

export interface FrameStats {
  avg: number;
  worst: number;
}

/** Frame stats of the last second, shared with the bug report. */
export const liveStats: { frame: FrameStats | null } = { frame: null };

/** Unobtrusive notice when several long stalls happen in a short time, saying where they probably come from. */
export const PerfNotice: React.FC<{ onReport: () => void; loading?: boolean }> = ({ onReport, loading }) => {
  const { t } = useTranslation();
  const [cause, setCause] = useState<'own' | 'extension' | 'unknown' | null>(null);

  const loadingRef = useRef(!!loading);
  loadingRef.current = !!loading;
  // stalls while models are loading (and the moment they finish) are expected: they never raise the notice
  useEffect(() => {
    if (loading) quietStallsNow();
    else {
      const id = window.setTimeout(quietStallsNow, 400);
      return () => window.clearTimeout(id);
    }
  }, [loading]);

  useEffect(() => {
    startPerfWatch();
    return subscribePerf(() => {
      if (loadingRef.current) {
        quietStallsNow();
        return;
      }
      if (noticeDue()) {
        markNoticeShown();
        setCause(likelyCause(getStalls()));
      }
    });
  }, []);

  if (!cause) return null;
  const text = cause === 'extension' ? t.perf.noticeExtension : cause === 'own' ? t.perf.noticeOwn : t.perf.noticeUnknown;
  return (
    <div
      role="status"
      data-testid="perf-notice"
      className="fixed left-4 bottom-20 z-40 max-w-sm rounded-lg bg-[#141922] border border-amber-400/30 p-3 shadow-2xl text-xs text-slate-300 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-semibold text-amber-300">
          <AlertTriangle className="w-3.5 h-3.5" />
          {t.perf.noticeTitle}
        </span>
        <button onClick={() => setCause(null)} aria-label={t.perf.dismiss} className="p-0.5 text-slate-400 hover:text-white">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <p className="leading-relaxed">{text}</p>
      <div className="flex flex-wrap items-center gap-3">
        {cause !== 'own' && !/Electron/i.test(navigator.userAgent) && (
          <a href={DESKTOP_URL} target="_blank" rel="noopener noreferrer" className="text-sky-400 hover:underline">
            {t.perf.desktop} ↗
          </a>
        )}
        <button
          data-testid="perf-notice-report"
          onClick={() => {
            setCause(null);
            onReport();
          }}
          className="px-2 py-1 rounded bg-white/[0.08] hover:bg-white/[0.14] text-slate-100"
        >
          {t.perf.report}
        </button>
      </div>
    </div>
  );
};

/** Small overlay with frame time, draw calls and memory (only measures while it is shown). */
export const PerfOverlay: React.FC = () => {
  const { t } = useTranslation();
  const [frame, setFrame] = useState<FrameStats | null>(null);
  const [calls, setCalls] = useState<string>('?');
  const [heap, setHeap] = useState<number | null>(null);
  const [stalls, setStalls] = useState(0);

  useEffect(() => {
    startPerfWatch();
    const stop = sampleFrames((avg, worst) => {
      const s = { avg, worst };
      liveStats.frame = s;
      setFrame(s);
      setCalls(document.querySelector('canvas')?.dataset.drawCalls ?? '?');
      setHeap(heapMb());
      setStalls(getLongTaskCount());
    });
    return stop;
  }, []);

  return (
    <div
      data-testid="perf-overlay"
      className="fixed right-3 top-16 z-40 rounded-md bg-black/70 border border-white/10 px-2.5 py-1.5 font-mono text-[10px] text-slate-200 leading-snug pointer-events-none"
    >
      <div>
        {t.perf.overlayFrame}: {frame ? `${frame.avg.toFixed(1)} ms (max ${frame.worst.toFixed(0)})` : '…'}
      </div>
      <div>
        {t.perf.overlayCalls}: {calls}
      </div>
      <div>
        {t.perf.overlayHeap}: {heap === null ? 'n/a' : `${heap} MB`}
      </div>
      <div>
        {t.perf.overlayStalls}: {stalls}
      </div>
    </div>
  );
};
