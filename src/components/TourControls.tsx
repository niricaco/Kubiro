import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { useTranslation } from '../i18n/useTranslation';

export type TourSource = 'views' | 'issues';

interface TourControlsProps {
  source: TourSource;
  onSource: (s: TourSource) => void;
  count: number;
  index: number;
  label: string;
  playing: boolean;
  seconds: number;
  onSeconds: (s: number) => void;
  onPlay: () => void;
  onPause: () => void;
  onPrev: () => void;
  onNext: () => void;
}

/** Fly the camera through the saved viewpoints or the BCF issue viewpoints, one after another. */
export function TourControls({ source, onSource, count, index, label, playing, seconds, onSeconds, onPlay, onPause, onPrev, onNext }: TourControlsProps) {
  const { t } = useTranslation();
  const btn = 'p-1.5 rounded-md bg-white/[0.08] hover:bg-white/[0.16] text-slate-100 disabled:opacity-40 disabled:hover:bg-white/[0.08]';
  return (
    <div className="rounded-lg border border-white/[0.08] p-2.5 space-y-2" data-testid="tour-controls">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-slate-200">{t.tour.title}</h3>
        <select
          value={source}
          onChange={(e) => onSource(e.target.value as TourSource)}
          aria-label={t.tour.source}
          data-testid="tour-source"
          className="bg-[#0E1116] border border-white/10 rounded-md text-[11px] text-slate-200 px-1.5 py-1"
        >
          <option value="views">{t.tour.fromViews}</option>
          <option value="issues">{t.tour.fromIssues}</option>
        </select>
      </div>
      {count === 0 ? (
        <p className="text-[11px] text-slate-500">{source === 'views' ? t.tour.noViews : t.tour.noIssues}</p>
      ) : (
        <>
          <div className="flex items-center gap-1.5">
            <button className={btn} onClick={onPrev} aria-label={t.tour.prev} data-testid="tour-prev">
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button className={btn} onClick={playing ? onPause : onPlay} aria-label={playing ? t.tour.pause : t.tour.play} data-testid="tour-play">
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
            <button className={btn} onClick={onNext} aria-label={t.tour.next} data-testid="tour-next">
              <SkipForward className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] text-slate-400 tabular-nums ml-1" data-testid="tour-position">
              {Math.min(index + 1, count)} / {count}
            </span>
            <span className="text-[11px] text-slate-300 truncate flex-1 text-right">{label}</span>
          </div>
          <label className="flex items-center gap-2 text-[11px] text-slate-300">
            <span className="shrink-0">{t.tour.seconds}</span>
            <input
              type="range"
              min={1}
              max={12}
              step={1}
              value={seconds}
              onChange={(e) => onSeconds(parseInt(e.target.value, 10))}
              data-testid="tour-seconds"
              className="accent-sky-500 w-full"
            />
            <span className="tabular-nums w-6 text-right">{seconds} s</span>
          </label>
        </>
      )}
    </div>
  );
}
