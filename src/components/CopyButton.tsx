import { useEffect, useRef, useState, type RefObject } from 'react';
import { Check, Copy } from 'lucide-react';
import { useTranslation } from '../i18n/useTranslation';

interface Props {
  /** Copies the text; resolves true on success, false when the clipboard is blocked. */
  copy: () => Promise<boolean>;
  /** Field holding the text. On failure it is selected so Ctrl+C works. */
  selectRef?: RefObject<HTMLInputElement | HTMLTextAreaElement | null>;
  label: string;
  className?: string;
  title?: string;
  testId?: string;
}

const FEEDBACK_MS = 2000;
const IS_APPLE = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

/** A copy button that shows what happened: a check and "Copied!" on success, "Press Ctrl+C" when the clipboard is blocked. */
export function CopyButton({ copy, selectRef, label, className, title, testId }: Props) {
  const { t } = useTranslation();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onClick = async () => {
    const ok = await copy();
    if (!ok) {
      const el = selectRef?.current;
      if (el) {
        el.focus();
        el.select();
      }
    }
    setState(ok ? 'copied' : 'failed');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('idle'), FEEDBACK_MS);
  };

  const text = state === 'copied' ? t.copyFeedback.copied : state === 'failed' ? (IS_APPLE ? t.copyFeedback.pressCtrlC.replace('Ctrl+C', '⌘C') : t.copyFeedback.pressCtrlC) : label;
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      data-testid={testId}
      data-copy-state={state}
      className={className}
    >
      {state === 'copied' ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
      {/* the label itself announces the result; the element stays a real button for keyboards and screen readers */}
      <span aria-live="polite">{text}</span>
    </button>
  );
}
