import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpCircle } from 'lucide-react';
import { useTranslation } from '../i18n/useTranslation';

interface UpdateState {
  kind: 'install' | 'download';
  version: string;
  current: string;
}
type Answer = 'now' | 'later' | 'week' | 'skip';
interface UpdateBridge {
  onUpdate?: (cb: (state: UpdateState | null) => void) => () => void;
  answerUpdate?: (answer: Answer) => void;
}
const bridge = () => (window as unknown as { kubiroDesktop?: UpdateBridge }).kubiroDesktop;

/** Whether leaving now would lose something: asks the same listeners that guard closing the window. */
const leavingLosesWork = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

/** Desktop app: a new version is told by a small button beside the version number. Nothing opens until it is clicked. */
export function UpdateNotice() {
  const { t } = useTranslation();
  const [update, setUpdate] = useState<UpdateState | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(
    () =>
      bridge()?.onUpdate?.((next) => {
        setUpdate(next);
        if (!next) setOpen(false);
      }),
    [],
  );

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector('button')?.focus();
    const away = (e: PointerEvent) => {
      const at = e.target as Node;
      if (!panel.current?.contains(at) && !button.current?.contains(at)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // Escape closes this panel only, not the tool behind it
      setOpen(false);
      button.current?.focus();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [open]);

  if (!update) return null;
  const fill = (s: string) => s.replace('{v}', update.version).replace('{c}', update.current);
  const install = update.kind === 'install';
  const answer = (a: Answer) => {
    if (a === 'now' && install && leavingLosesWork()) {
      setBusy(true);
      return;
    }
    setOpen(false);
    bridge()?.answerUpdate?.(a);
  };
  const choices: [Answer, string][] = [
    ['now', install ? t.update.restart : t.update.download],
    ['later', t.update.later],
    ['week', t.update.week],
    ['skip', t.update.skip],
  ];

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => {
          setLeft(button.current?.getBoundingClientRect().left ?? 0);
          setBusy(false);
          setOpen((v) => !v);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={fill(t.update.chip)}
        title={fill(t.update.chip)}
        data-testid="update-chip"
        className="shrink-0 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-xs font-medium text-sky-200 whitespace-nowrap transition-colors"
      >
        <ArrowUpCircle className="w-3.5 h-3.5" />
        {/* the header is full below 1600 px: the number alone says enough there */}
        <span className="min-[1600px]:hidden">{update.version}</span>
        <span className="max-[1599px]:hidden">{fill(t.update.chip)}</span>
      </button>
      <span role="status" className="sr-only">
        {fill(t.update.chip)}
      </span>
      {open &&
        createPortal(
          <div
            ref={panel}
            role="dialog"
            aria-label={fill(install ? t.update.installTitle : t.update.downloadTitle)}
            data-testid="update-panel"
            style={{ left: Math.max(8, Math.min(left, window.innerWidth - 328)) }}
            className="fixed top-14 z-[60] w-80 rounded-lg bg-[#141922] border border-white/10 p-3 shadow-2xl text-xs text-slate-300 space-y-3"
          >
            <div className="space-y-1">
              <p className="text-sm font-semibold text-white">{fill(install ? t.update.installTitle : t.update.downloadTitle)}</p>
              <p className="leading-relaxed">{fill(install ? t.update.installText : t.update.downloadText)}</p>
            </div>
            {busy && (
              <p role="alert" className="leading-relaxed text-amber-300">
                {t.update.busy}
              </p>
            )}
            <div className="flex flex-col gap-1">
              {choices.map(([a, label]) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => answer(a)}
                  data-testid={`update-${a}`}
                  className={
                    a === 'now'
                      ? 'px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold transition-colors'
                      : 'px-3 py-1.5 rounded-lg hover:bg-white/[0.08] text-slate-200 text-left transition-colors'
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
