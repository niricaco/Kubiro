import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { LogIn, LogOut } from 'lucide-react';
import { useTranslation } from '../i18n/useTranslation';
import { authAvailable, authUser, onAuthChange, signIn, signOut } from '../utils/authRuntime';

/** Header button: "Sign in with Google" (name and e-mail only; hidden when the build has no Google client). */
export const AccountChip: React.FC = () => {
  const { t } = useTranslation();
  const user = useSyncExternalStore(onAuthChange, authUser, authUser);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  if (!authAvailable()) return null;

  if (!user) {
    return (
      <button
        data-testid="auth-signin"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setFailed(false);
          const u = await signIn();
          setBusy(false);
          if (!u) setFailed(true);
        }}
        className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-60 text-xs font-semibold text-slate-200 transition-colors shrink-0 flex items-center gap-1.5 whitespace-nowrap"
        title={failed ? t.auth.failed : t.auth.signInHint}
        aria-label={t.auth.signIn}
      >
        <LogIn className="w-3.5 h-3.5" />
        <span className="hidden xl:inline">{t.auth.signIn}</span>
      </button>
    );
  }
  const initial = (user.name || user.email).trim().charAt(0).toUpperCase();
  return (
    <div className="relative shrink-0" ref={box}>
      <button
        data-testid="auth-user"
        onClick={() => setOpen((v) => !v)}
        className="w-8 h-8 rounded-full bg-sky-500/20 border border-sky-500/40 text-sky-200 text-xs font-bold flex items-center justify-center"
        title={`${user.name} · ${user.email}`}
        aria-label={`${user.name} · ${user.email}`}
        aria-expanded={open}
      >
        {initial}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-60 rounded-lg bg-[#141922] border border-white/10 shadow-2xl p-3 space-y-2 z-50" data-testid="auth-menu">
          <div className="text-xs">
            <div className="font-semibold text-white truncate">{user.name}</div>
            <div className="text-slate-400 truncate">{user.email}</div>
          </div>
          <p className="text-[11px] text-slate-500">{t.auth.note}</p>
          <button
            data-testid="auth-signout"
            onClick={() => {
              signOut();
              setOpen(false);
            }}
            className="w-full px-2 py-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-xs text-slate-200 flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            {t.auth.signOut}
          </button>
        </div>
      )}
    </div>
  );
};
