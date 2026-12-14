import type { Language } from '../i18n/useTranslation';

interface Props {
  value: Language;
  onChange: (lang: Language) => void;
  label: string;
  testId: string;
}

/** EN / HU switch for the language a shared link opens in. */
export function LangChoice({ value, onChange, label, testId }: Props) {
  return (
    <div className="flex items-center gap-2 text-[11px] text-slate-400" data-testid={testId}>
      <span>{label}</span>
      {(['en', 'hu'] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={value === l}
          onClick={() => onChange(l)}
          className={`px-2 py-0.5 rounded font-medium ${value === l ? 'bg-sky-500 text-white' : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.1]'}`}
        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
