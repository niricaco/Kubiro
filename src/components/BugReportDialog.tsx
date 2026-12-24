import React, { useMemo, useState } from 'react';
import { Bug, X } from 'lucide-react';
import type { LoadedIfcModel } from '../types/bim';
import { useTranslation } from '../i18n/useTranslation';
import { useBackdropDismiss } from '../hooks/useBackdropDismiss';
import { buildReport, defaultReportOptions, issueUrl, type ReportOptions } from '../utils/bugReport';
import { liveStats } from './PerfWatch';
import { debugRecorder } from '../utils/debugRecorder';

interface Props {
  open: boolean;
  onClose: () => void;
  models: LoadedIfcModel[];
  clashCount: number;
  settings: Record<string, string | number | boolean>;
}

/** Opt-in report: the user ticks what to include, sees the exact text, and decides to open an issue or copy it. */
export const BugReportDialog: React.FC<Props> = ({ open, onClose, models, clashCount, settings }) => {
  const { t } = useTranslation();
  const backdrop = useBackdropDismiss(onClose);
  const [opts, setOpts] = useState<ReportOptions>(defaultReportOptions);
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);
  const [recShots, setRecShots] = useState(false);
  const [recNames, setRecNames] = useState(false);

  const text = useMemo(
    () =>
      open
        ? buildReport(note, opts, {
            models,
            clashCount,
            settings,
            frameMs: liveStats.frame,
            drawCalls: Number(document.querySelector('canvas')?.dataset.drawCalls) || null,
          })
        : '',
    [open, note, opts, models, clashCount, settings],
  );
  if (!open) return null;

  const set = <K extends keyof ReportOptions>(k: K, v: ReportOptions[K]) => setOpts((o) => ({ ...o, [k]: v }));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // the preview is selectable text: the user can copy it by hand
    }
  };
  const { url, truncated } = issueUrl(t.report.issueTitle, text);
  const box = (key: 'app' | 'perf' | 'longTasks' | 'settings' | 'models', label: string, extra?: React.ReactNode) => (
    <label className="flex items-center gap-2 flex-wrap cursor-pointer">
      <input
        type="checkbox"
        autoComplete="off"
        data-1p-ignore
        data-lpignore="true"
        data-form-type="other"
        checked={opts[key]}
        onChange={(e) => set(key, e.target.checked)}
      />
      <span>{label}</span>
      {extra}
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4" data-testid="report-dialog" {...backdrop}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.report.title}
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl bg-[#141922] border border-white/10 p-5 space-y-3 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-base font-semibold text-white">
            <Bug className="w-4 h-4 text-sky-400" />
            {t.report.title}
          </div>
          <button onClick={onClose} aria-label={t.report.close} className="p-1 rounded text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">{t.report.intro}</p>
        <label className="block text-xs text-slate-300 space-y-1">
          {t.report.note}
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t.report.notePlaceholder}
            autoComplete="off"
            data-1p-ignore
            data-lpignore="true"
            data-form-type="other"
            rows={2}
            className="w-full rounded bg-[#0E1116] border border-white/10 p-2 text-xs text-slate-200"
          />
        </label>
        <div className="space-y-1.5 text-xs text-slate-300">
          {box('app', t.report.app)}
          {box('perf', t.report.perf)}
          {box(
            'longTasks',
            t.report.longTasks,
            <select
              value={opts.longTasksDetail}
              disabled={!opts.longTasks}
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
              data-form-type="other"
              onChange={(e) => set('longTasksDetail', e.target.value as 'summary' | 'full')}
              className="bg-[#0E1116] border border-white/10 rounded px-1 py-0.5 text-[11px]"
            >
              <option value="summary">{t.report.detailSummary}</option>
              <option value="full">{t.report.detailFull}</option>
            </select>,
          )}
          {box('settings', t.report.settings)}
          {box(
            'models',
            t.report.models,
            <label className="flex items-center gap-1 text-[11px] text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
                data-form-type="other"
                disabled={!opts.models}
                checked={opts.fileNames}
                onChange={(e) => set('fileNames', e.target.checked)}
              />
              {t.report.fileNames}
            </label>,
          )}
        </div>
        <div className="rounded-lg border border-white/10 p-3 space-y-2 text-xs text-slate-300" data-testid="recorder-section">
          <div className="font-semibold text-slate-200">{t.recorder.title}</div>
          <p className="text-[11px] text-slate-400 leading-relaxed">{t.recorder.intro}</p>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" checked={recShots} onChange={(e) => setRecShots(e.target.checked)} />
            {t.recorder.screenshots}
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" checked={recNames} onChange={(e) => setRecNames(e.target.checked)} />
            {t.recorder.fileNames}
          </label>
          <button
            data-testid="recorder-start"
            onClick={() => {
              debugRecorder.start({ screenshots: recShots, fileNames: recNames });
              debugRecorder.setModels(models);
              onClose();
            }}
            className="px-3 py-1.5 rounded bg-red-600 hover:bg-red-500 text-xs font-semibold text-white"
          >
            {t.recorder.start}
          </button>
        </div>
        <div className="text-xs font-semibold text-slate-200">{t.report.preview}</div>
        <textarea
          readOnly
          data-testid="report-preview"
          value={text}
          autoComplete="off"
          data-1p-ignore
          data-lpignore="true"
          data-form-type="other"
          rows={9}
          className="w-full rounded bg-[#0E1116] border border-white/10 p-2 font-mono text-[10px] text-slate-300"
        />
        {truncated && <p className="text-[11px] text-amber-300">{t.report.tooLong}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            data-testid="report-copy"
            onClick={() => void copy()}
            className="px-3 py-1.5 rounded bg-white/[0.08] hover:bg-white/[0.14] text-xs text-slate-100"
          >
            {copied ? t.report.copied : t.report.copy}
          </button>
          <a
            data-testid="report-issue"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => truncated && void copy()}
            className="px-3 py-1.5 rounded bg-sky-500 hover:bg-sky-400 text-xs font-semibold text-black"
          >
            {t.report.openIssue} ↗
          </a>
        </div>
      </div>
    </div>
  );
};
