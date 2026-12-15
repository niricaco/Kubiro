import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from '../i18n/useTranslation';
import { formatDistance } from '../utils/units';
import type { UnitSystem } from '../types/bim';

interface Props {
  /** Current real-world scale denominator (paper = 1). */
  ratio: number;
  /** Length of the latest measurement in metres, for calibration. */
  lastMeasured: number | null;
  /** The unit selected in the header: the real length is typed and shown in it. */
  unit: UnitSystem;
  onApply: (ratio: number) => void;
  /** Moves the PDF to the document panel. */
  onOpenAsDocument?: () => void;
  /** Changes on each measurement that should open this block with the measured length ready to confirm. */
  focusKey?: number;
  /** Scales found in the sheet's text, best first: shown for confirmation, never applied on their own. */
  detected?: { ratio: number; labelled: boolean; count: number }[];
  /** The sheet's bottom strip is being read (text recognition). */
  scanning?: boolean;
}

const STANDARD_SCALES = [1, 2, 5, 10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000, 10000];

/** The denominator as shown: a standard scale (1:100) when within 0.1 %, otherwise up to two decimals. */
export function formatScaleRatio(r: number): string {
  const std = STANDARD_SCALES.find((s) => Math.abs(r - s) / s <= 0.001);
  if (std !== undefined) return String(std);
  // enlargements (2:1 details, ratio below 1) keep four significant digits, so 1:0.004 does not show as 1:0
  return String(r >= 1 ? Math.round(r * 100) / 100 : Number(r.toPrecision(4)));
}

const METRES_PER_UNIT: Record<UnitSystem, number> = { m: 1, cm: 0.01, mm: 0.001, ft: 0.3048, in: 0.0254 };

/** Scale of a PDF drawing: type a ratio (1:50) or calibrate from a measured known distance. */
export const ScaleControl: React.FC<Props> = ({ ratio, lastMeasured, unit, onApply, onOpenAsDocument, focusKey, detected, scanning }) => {
  const { t } = useTranslation();
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const best = detected && detected.length > 0 ? detected[0].ratio : null;
  const [value, setValue] = useState(() => formatScaleRatio(best ?? ratio));
  // the field follows the scale whenever it changes (typed, calibrated or set)
  useEffect(() => {
    setValue(formatScaleRatio(detected && detected.length > 0 ? detected[0].ratio : ratio));
  }, [ratio]);
  // a scale read from the sheet: the block opens with it in the field, one Enter (or the button) confirms it
  const detectedKey = detected?.map((d) => d.ratio).join(',') ?? '';
  useEffect(() => {
    if (!detectedKey) return;
    if (detailsRef.current) detailsRef.current.open = true;
    setValue(formatScaleRatio(Number(detectedKey.split(',')[0])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detectedKey]);
  const [actual, setActual] = useState('');
  const unitLabel = unit;
  const toMetres = (v: number) => v * METRES_PER_UNIT[unit];
  const actualRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focusKey || lastMeasured === null) return;
    if (detailsRef.current) detailsRef.current.open = true;
    setActual(String(Number((lastMeasured / METRES_PER_UNIT[unit]).toFixed(3))));
    // after the field shows the measured value: select it, so typing replaces it and Enter confirms
    const id = window.setTimeout(() => {
      // keyboard focus only: no scrolling of the side panel, and the mouse pointer stays where it is
      actualRef.current?.focus({ preventScroll: true });
      actualRef.current?.select();
    }, 0);
    return () => window.clearTimeout(id);
  }, [focusKey]);
  const parse = (s: string) => parseFloat(s.replace(',', '.'));
  const inputCls = 'w-20 px-1.5 py-1 rounded bg-[#0E1116] border border-white/10 text-xs font-mono text-slate-100';
  const btnCls = 'px-2 py-1 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 text-[11px] font-semibold disabled:opacity-40';
  const canApply = parse(value) > 0;
  const canCalibrate = lastMeasured !== null && lastMeasured > 0 && parse(actual) > 0;
  const applyRatio = () => {
    if (canApply) onApply(parse(value));
  };
  const calibrate = () => {
    if (!canCalibrate || lastMeasured === null) return;
    onApply((ratio * toMetres(parse(actual))) / lastMeasured);
  };
  // Enter in a field presses that field's own button
  const enterPresses = (action: () => void) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    // not while an input method (IME) is composing: that Enter confirms the composed text
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      action();
    }
  };
  return (
    <details ref={detailsRef} className="group mt-2 rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-2" data-testid="scale-control">
      {/* closed by default; the chevron says it opens (list-none hides the browser marker; Safari needs the webkit rule too) */}
      <summary
        data-testid="scale-control-toggle"
        className="cursor-pointer list-none [&::-webkit-details-marker]:hidden flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-200 select-none"
      >
        <span className="flex items-center gap-1">
          <ChevronRight className="w-3 h-3 text-slate-400 transition-transform group-open:rotate-90" />
          {t.pdfScale.title}
        </span>
        <span className="font-mono font-normal text-slate-400">
          {best !== null && <span className="text-sky-300 mr-1">{t.pdfScale.detected} 1:{formatScaleRatio(best)}</span>}
          1:{formatScaleRatio(ratio)}
        </span>
      </summary>
      <div className="mt-2 space-y-2">
      {scanning && !detected && (
        <div className="text-[10px] text-slate-400 leading-snug" data-testid="scale-scanning">
          {t.pdfScale.scanning}
        </div>
      )}
      {detected && detected.length > 0 && (
        <div className="space-y-1" data-testid="scale-detected">
          <div className="text-[10px] text-sky-300 leading-snug">{detected.length === 1 ? t.pdfScale.detectedOne : t.pdfScale.detectedMany}</div>
          <div className="flex flex-wrap gap-1">
            {detected.map((d) => (
              <button
                key={d.ratio}
                type="button"
                className={`px-1.5 py-0.5 rounded border text-[11px] font-mono ${parse(value) === d.ratio ? 'border-sky-400 bg-sky-500/20 text-sky-100' : 'border-white/15 text-slate-300 hover:bg-white/10'}`}
                title={d.labelled ? t.pdfScale.detectedLabelled : undefined}
                onClick={() => setValue(String(d.ratio))}
              >
                1:{d.ratio}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="flex items-center gap-1.5 text-xs text-slate-300">
        <span>1 :</span>
        <input aria-label={t.pdfScale.ratio} className={inputCls} value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={enterPresses(applyRatio)} />
        <button className={btnCls} disabled={!canApply} onClick={applyRatio}>
          {t.pdfScale.apply}
        </button>
      </div>
      <div className="text-[10px] text-slate-400 leading-snug">{t.pdfScale.hint}</div>
      {onOpenAsDocument && (
        <button
          className="text-[11px] text-sky-300 hover:text-sky-200 underline underline-offset-2"
          title={t.docs.asDocumentHint}
          onClick={onOpenAsDocument}
          data-testid="open-as-document"
        >
          {t.docs.asDocument}
        </button>
      )}
      {lastMeasured !== null && (
        <div className="space-y-1.5">
        <div className="text-[10px] text-slate-400">
          {t.pdfScale.lastMeasured}: <span className="font-mono text-slate-200">{formatDistance(lastMeasured, unit)}</span>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-slate-300">
          <span className="text-[10px] text-slate-400 whitespace-nowrap">{t.pdfScale.actualIs}</span>
          <input ref={actualRef} aria-label={t.pdfScale.actual} placeholder={t.pdfScale.actual} className={inputCls} value={actual} onChange={(e) => setActual(e.target.value)} onKeyDown={enterPresses(calibrate)} />
          <span>{unitLabel}</span>
          <button
            className={btnCls}
            disabled={!canCalibrate}
            onClick={calibrate}
          >
            {t.pdfScale.calibrate}
          </button>
        </div>
        </div>
      )}
      </div>
    </details>
  );
};
