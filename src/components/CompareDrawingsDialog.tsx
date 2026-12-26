import { useEffect, useMemo, useState } from 'react';
import { GitCompareArrows, X } from 'lucide-react';
import { useTranslation } from '../i18n/useTranslation';
import { useBackdropDismiss } from '../hooks/useBackdropDismiss';
import type { DrawingCompareOutcome } from '../utils/drawingCompareRun';

interface Props {
  open: boolean;
  onClose: () => void;
  models: { id: string; fileName: string }[];
  run: (olderId: string, newerId: string, onStep: (step: 'pictures' | 'compare') => void) => Promise<DrawingCompareOutcome>;
}

const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');

/** Two open drawings side by side in one picture: what was removed (red), what is new (blue) and what stayed (grey). */
export function CompareDrawingsDialog({ open, onClose, models, run }: Props) {
  const { t } = useTranslation();
  const backdrop = useBackdropDismiss(onClose, open);
  const [older, setOlder] = useState('');
  const [newer, setNewer] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<DrawingCompareOutcome | null>(null);
  const [picture, setPicture] = useState<string | null>(null);
  const ids = models.map((m) => m.id).join('|');
  useEffect(() => {
    if (!open) return;
    // the two newest files by default: the older of them first
    if (models.length >= 2) {
      setOlder((v) => (models.some((m) => m.id === v) ? v : models[models.length - 2].id));
      setNewer((v) => (models.some((m) => m.id === v) ? v : models[models.length - 1].id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ids]);
  const result = outcome?.status === 'ok' ? outcome : null;
  const done = useMemo(() => {
    if (!result) return null;
    const c = document.createElement('canvas');
    c.width = result.width;
    c.height = result.height;
    c.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(result.result.rgba), result.width, result.height), 0, 0);
    return c.toDataURL('image/png');
  }, [result]);
  useEffect(() => setPicture(done), [done]);
  if (!open) return null;
  const select = 'w-full bg-white/[0.04] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60';
  const go = async () => {
    setBusy(true);
    setOutcome(null);
    try {
      setOutcome(await run(older, newer, () => undefined));
    } catch {
      setOutcome({ status: 'failed' });
    } finally {
      setBusy(false);
    }
  };
  const message =
    outcome && outcome.status !== 'ok' ? (outcome.status === 'mismatch' ? t.compare.mismatch : outcome.status === 'empty' ? t.compare.empty : t.compare.failed) : null;
  const num = (n: number) => (Math.round(n * 100) / 100).toString();
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4" {...backdrop} data-testid="compare-dialog">
      <div role="dialog" aria-modal="true" aria-label={t.compare.title} className="w-full max-w-3xl max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl bg-[#11151c] border border-white/10 shadow-2xl p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <GitCompareArrows className="w-4 h-4 text-sky-400" />
            {t.compare.title}
          </h2>
          <button onClick={onClose} aria-label={t.compare.close} className="p-1 rounded text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
        {models.length < 2 ? (
          <p className="text-xs text-slate-400" data-testid="compare-need-two">{t.compare.needTwo}</p>
        ) : (
          <>
            <p className="text-[11px] text-slate-400">{t.compare.help}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-[11px] text-slate-300">
                {t.compare.older}
                <select value={older} onChange={(e) => setOlder(e.target.value)} className={select} data-testid="compare-older">
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>{m.fileName}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-[11px] text-slate-300">
                {t.compare.newer}
                <select value={newer} onChange={(e) => setNewer(e.target.value)} className={select} data-testid="compare-newer">
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>{m.fileName}</option>
                  ))}
                </select>
              </label>
            </div>
            {older === newer && <p className="text-[11px] text-amber-400">{t.compare.sameModel}</p>}
            <button
              disabled={busy || !older || !newer || older === newer}
              onClick={() => void go()}
              data-testid="compare-run"
              className="px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 text-xs font-semibold"
            >
              {busy ? t.compare.working : t.compare.run}
            </button>
          </>
        )}
        {message && <p className="text-xs text-amber-300" data-testid="compare-message">{message}</p>}
        {result && picture && (
          <div className="space-y-3" data-testid="compare-result">
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
              <span className="flex items-center gap-1"><i className="inline-block w-3 h-3 rounded-sm bg-[#d72828]" />{t.compare.legendRemoved}</span>
              <span className="flex items-center gap-1"><i className="inline-block w-3 h-3 rounded-sm bg-[#195fd7]" />{t.compare.legendNew}</span>
              <span className="flex items-center gap-1"><i className="inline-block w-3 h-3 rounded-sm bg-[#b9b9b9]" />{t.compare.legendSame}</span>
            </div>
            <p className="text-[11px] text-slate-400" data-testid="compare-summary">
              {fill(t.compare.summary, { percent: num(result.result.changedPercent) })}
            </p>
            <img src={picture} alt={t.compare.title} className="w-full rounded-lg border border-white/10 bg-white" data-testid="compare-picture" />
            <a href={picture} download="kubiro-comparison.png" className="inline-block px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-xs text-slate-200" data-testid="compare-save">
              {t.compare.savePicture}
            </a>
            <div className="space-y-1">
              <h3 className="text-xs font-semibold text-slate-200">{t.compare.textsTitle}</h3>
              {result.texts.length === 0 ? (
                <p className="text-[11px] text-slate-400" data-testid="compare-no-texts">{result.textsAvailable ? t.compare.noTexts : t.compare.noTextsKnown}</p>
              ) : (
                <ul className="text-[11px] text-slate-300 space-y-0.5 max-h-40 overflow-y-auto" data-testid="compare-texts">
                  {result.texts.map((c, i) => (
                    <li key={i}>
                      {c.kind === 'changed'
                        ? fill(t.compare.textChanged, { from: c.from ?? '', to: c.to ?? '' })
                        : c.kind === 'removed'
                          ? fill(t.compare.textRemoved, { text: c.from ?? '' })
                          : fill(t.compare.textAdded, { text: c.to ?? '' })}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
