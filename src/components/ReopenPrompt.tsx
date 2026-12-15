import { useTranslation } from '../i18n/useTranslation';

interface Props {
  count: number;
  onReopen: () => void;
}

/** Primary action for models remembered from the last visit: the browser needs one click to allow access again. */
export function ReopenPrompt({ count, onReopen }: Props) {
  const { t } = useTranslation();
  return (
    <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 p-3 space-y-2 text-left" data-testid="reopen-prompt">
      <p className="text-xs text-slate-200">{t.storage.reopenText.replace('{n}', String(count))}</p>
      <button
        type="button"
        onClick={onReopen}
        data-testid="reopen-prompt-button"
        className="w-full px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors"
      >
        {t.storage.reopen}
      </button>
    </div>
  );
}
