import './embed/enter';
import { initDrive } from './utils/driveRuntime';
// the fonts come with the app: nothing is asked from another server
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/jetbrains-mono';
import './index.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { LanguageProvider, getInitialLanguage } from './i18n/LanguageContext';
import { migrateLocalStorage } from './utils/legacyMigration';
import { embedded } from './embed/mode';
import { flushSessionMeta, prepareSession } from './utils/modelStorage';

// Settings saved under the old app name (BIMScope Viewer) move to the new keys before anything reads them.
migrateLocalStorage();

// After an update, a tab still running the old build can fail to load a lazy chunk (the old files are gone).
// Save the session and reload once; the flag stops a reload loop.
window.addEventListener('vite:preloadError', (event) => {
  const KEY = 'kubiro_preload_reloaded';
  try {
    if (sessionStorage.getItem(KEY)) return;
    sessionStorage.setItem(KEY, '1');
  } catch {
    return;
  }
  event.preventDefault();
  try {
    flushSessionMeta();
  } catch {
    // ignore: the reload still gets the new build
  }
  window.location.reload();
});

if (import.meta.env.DEV && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => {
      let unregistered = false;
      for (const reg of regs) {
        reg.unregister();
        unregistered = true;
      }
      if (unregistered && 'caches' in window) {
        caches.keys().then((keys) => keys.forEach((k) => caches.delete(k)));
      }
    })
    .catch(() => {
      // ignore SW cleanup errors
    });
}

// The web app works offline through its service worker. An embedded Kubiro leaves nothing in the visitor's browser, so it
// registers none (the desktop build has none either).
declare const __HAS_SERVICE_WORKER__: boolean;
if (import.meta.env.PROD && __HAS_SERVICE_WORKER__ && !embedded && 'serviceWorker' in navigator) {
  const register = () => void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => undefined);
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register);
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      let isHu = false;
      try {
        isHu = getInitialLanguage() === 'hu';
      } catch {
        // ignore
      }

      const title = isHu ? 'Alkalmazás indítási hiba' : 'Application Startup Error';
      const raw = this.state.error.message || (isHu ? 'Ismeretlen hiba történt a 3D nézet betöltése közben.' : 'An unknown error occurred while loading the 3D view.');
      // no WebGL (blocked in the browser, a remote desktop, an old graphics driver): say what to do instead of the engine's message
      const noWebGl = /webgl/i.test(raw);
      const message = noWebGl
        ? isHu
          ? 'A böngésző nem tud 3D-s rajzolást (WebGL) indítani. Engedélyezd a hardveres gyorsítást a böngésző beállításaiban, frissítsd a grafikus illesztőt, vagy próbálj másik böngészőt vagy az asztali alkalmazást. Távoli asztalon vagy virtuális gépen a 3D gyakran nem érhető el.'
          : 'The browser cannot start 3D drawing (WebGL). Turn on hardware acceleration in the browser settings, update the graphics driver, or try another browser or the desktop app. On a remote desktop or a virtual machine 3D is often not available.'
        : raw;
      const btnText = isHu ? 'Oldal újratöltése' : 'Reload Page';
      const retryText = isHu ? 'Újra (a munkamenet megmarad)' : 'Try again (keeps the session)';

      return (
        <div className="min-h-screen w-full bg-[#0E1116] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-lg w-full rounded-xl border border-red-500/30 bg-[#141922] p-6 space-y-3 shadow-2xl">
            <h1 className="text-base font-semibold text-red-300">
              {title}
            </h1>
            <p data-testid="startup-error-text" className={`text-xs text-slate-300 leading-relaxed break-words ${noWebGl ? '' : 'font-mono'}`}>
              {message}
            </p>
            {noWebGl && <p className="text-[10px] text-slate-500 font-mono break-words">{raw}</p>}
            <div className="flex flex-wrap gap-2">
              {/* the saved session (open files, views, markup) lives in the browser storage, so showing the app again restores it */}
              <button
                data-testid="error-retry"
                onClick={() => this.setState({ error: null })}
                className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors"
              >
                {retryText}
              </button>
              <button
                onClick={() => window.location.reload()}
                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-100 text-xs font-semibold transition-colors"
              >
                {btnText}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Session data (and a closed tab's workspace a new tab takes over) must be settled before the app reads it.
void prepareSession().then(() => {
  initDrive();
  createRoot(document.getElementById('root')!).render(
    <AppErrorBoundary>
      <LanguageProvider>
        <App />
      </LanguageProvider>
    </AppErrorBoundary>
  );
});
