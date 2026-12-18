import React, { useState } from 'react';
import { MonitorDown } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useTranslation } from '../i18n/useTranslation';
import { InstallDialog } from './InstallDialog';

/** Header button that opens the Install dialog (web app on this device + desktop downloads). */
export const PWAInstallButton: React.FC = () => {
  const { t } = useTranslation();
  const { isInstallable, isInstalled, isIOS, isElectron, install } = usePWAInstall();
  const [open, setOpen] = useState(false);
  const isAndroid = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);

  // The desktop app updates itself; an installed phone/tablet app has nothing more to install.
  if (isElectron || (isInstalled && (isIOS || isAndroid))) return null;

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        title={t.pwa.installTitle}
        aria-label={t.pwa.installTitle}
        className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        data-testid="nav-install"
      >
        <MonitorDown className="w-3.5 h-3.5 text-sky-400" />
        <span className="hidden min-[1440px]:inline">{t.pwa.install}</span>
      </button>
      {open && (
        <InstallDialog
          onClose={() => setOpen(false)}
          canPrompt={isInstallable}
          isInstalled={isInstalled}
          onPrompt={async () => {
            if (await install()) setOpen(false);
          }}
        />
      )}
    </>
  );
};
