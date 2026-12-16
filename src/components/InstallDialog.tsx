import React, { useEffect, useMemo, useState } from 'react';
import { Download, ExternalLink, MonitorDown, Smartphone, X } from 'lucide-react';
import { useTranslation } from '../i18n/useTranslation';
import { useBackdropDismiss } from '../hooks/useBackdropDismiss';
import {
  desktopDownloads,
  detectDevice,
  guessAppleSilicon,
  recommendedKinds,
  type DesktopDownload,
  type ReleaseAsset,
} from '../utils/installTargets';

export const RELEASES_API = 'https://api.github.com/repos/niricaco/Kubiro/releases/latest';
export const RELEASES_PAGE = 'https://github.com/niricaco/Kubiro/releases/latest';
export const INSTALL_GUIDE = 'https://github.com/niricaco/Kubiro/blob/main/docs/INSTALL.md';

interface Props {
  onClose: () => void;
  canPrompt: boolean;
  isInstalled: boolean;
  onPrompt: () => void;
}

type ReleaseState =
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'ok'; version: string; downloads: DesktopDownload[] };

function webglRenderer(): string | null {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  } catch {
    return null;
  }
}

const mb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1048576))} MB`;

export const InstallDialog: React.FC<Props> = ({ onClose, canPrompt, isInstalled, onPrompt }) => {
  const { t } = useTranslation();
  const backdrop = useBackdropDismiss(onClose);
  const device = useMemo(
    () => detectDevice(navigator.userAgent, navigator.maxTouchPoints || 0),
    [],
  );
  const appleSilicon = useMemo(() => (device.os === 'mac' ? guessAppleSilicon(webglRenderer()) : null), [device.os]);
  const [release, setRelease] = useState<ReleaseState>({ status: 'loading' });

  useEffect(() => {
    let alive = true;
    fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const rel = (await res.json()) as { tag_name?: string; assets?: ReleaseAsset[] };
        const downloads = desktopDownloads(rel.assets ?? []);
        if (!alive) return;
        setRelease(
          downloads.length
            ? { status: 'ok', version: String(rel.tag_name ?? '').replace(/^v/, ''), downloads }
            : { status: 'none' },
        );
      })
      .catch(() => alive && setRelease({ status: 'none' }));
    return () => {
      alive = false;
    };
  }, []);

  const mobile = device.os === 'ios' || device.os === 'android';
  let steps: string;
  if (device.os === 'ios') steps = device.browser === 'safari' ? t.pwa.iosSteps : `${t.pwa.iosOtherBrowser}<br /><br />${t.pwa.iosSteps}`;
  else if (device.os === 'android') steps = device.browser === 'samsung' ? t.pwa.androidSamsung : t.pwa.androidSteps;
  else if (device.browser === 'firefox') steps = t.pwa.firefoxDesktop;
  else if (device.os === 'mac' && device.browser === 'safari') steps = t.pwa.macSafariSteps;
  else if (device.browser === 'chrome' || device.browser === 'edge') steps = t.pwa.chromiumSteps;
  else steps = t.pwa.otherBrowser;

  const recommended = recommendedKinds(device.os, appleSilicon);
  const downloads = release.status === 'ok' ? release.downloads : [];
  const mine = downloads.filter((d) => recommended.includes(d.kind));
  const others = downloads.filter((d) => !recommended.includes(d.kind));

  const row = (d: DesktopDownload, primary: boolean) => (
    <a
      key={d.kind}
      href={d.url}
      className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs transition-colors ${
        primary ? 'bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold' : 'bg-white/[0.05] hover:bg-white/[0.1] text-slate-200'
      }`}
      data-testid={`install-download-${d.kind}`}
    >
      <Download className="w-3.5 h-3.5 shrink-0" />
      <span className="flex-1 min-w-0 truncate">{t.pwa.kinds[d.kind]}</span>
      <span className={primary ? 'text-slate-900/70' : 'text-slate-500'}>{mb(d.size)}</span>
    </a>
  );

  const html = (s: string) => ({ __html: s });

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4" {...backdrop}>
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl bg-[#141922] border border-white/10 p-6 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={t.pwa.title}
        data-testid="install-dialog"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-base font-semibold text-white">
            <MonitorDown className="w-4 h-4 text-sky-400" />
            <span>{t.pwa.title}</span>
          </div>
          <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-white" aria-label={t.modules.close}>
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-slate-400">{t.pwa.intro}</p>

        <section className="space-y-2" data-testid="install-web">
          <div className="flex items-center gap-2 text-sm font-medium text-slate-100">
            <Smartphone className="w-4 h-4 text-sky-400" />
            <span>{t.pwa.thisDevice}</span>
          </div>
          <p className="text-xs text-slate-400">{t.pwa.webAppNote}</p>
          {isInstalled ? (
            <p className="text-xs text-emerald-300">{t.pwa.installed}</p>
          ) : canPrompt ? (
            <button
              onClick={onPrompt}
              className="px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5"
              data-testid="install-prompt"
            >
              <MonitorDown className="w-3.5 h-3.5" />
              {t.pwa.installNow}
            </button>
          ) : (
            <p className="text-xs text-slate-300 leading-relaxed" dangerouslySetInnerHTML={html(steps)} />
          )}
        </section>

        {!mobile && (
          <section className="space-y-2 border-t border-white/[0.06] pt-4" data-testid="install-desktop">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-100">
              <Download className="w-4 h-4 text-sky-400" />
              <span>{t.pwa.desktopTitle}</span>
            </div>
            <p className="text-xs text-slate-400">{t.pwa.desktopNote}</p>
            {release.status === 'loading' && <p className="text-xs text-slate-500">{t.pwa.loading}</p>}
            {release.status === 'none' && <p className="text-xs text-slate-400">{t.pwa.noRelease}</p>}
            {release.status === 'ok' && (
              <div className="space-y-2">
                <p className="text-[11px] text-slate-500">{t.pwa.latest.replace('{v}', release.version)}</p>
                {mine.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] uppercase tracking-wide text-slate-500">{t.pwa.forThisComputer}</div>
                    {mine.map((d, i) => row(d, i === 0))}
                  </div>
                )}
                {others.length > 0 && (
                  <details open={mine.length === 0}>
                    <summary className="cursor-pointer text-[11px] uppercase tracking-wide text-slate-500">{t.pwa.otherPlatforms}</summary>
                    <div className="space-y-1.5 mt-1.5">{others.map((d) => row(d, false))}</div>
                  </details>
                )}
                {device.os === 'windows' && <p className="text-[11px] text-slate-400" dangerouslySetInnerHTML={html(t.pwa.unsignedWin)} />}
                {device.os === 'mac' && <p className="text-[11px] text-slate-400" dangerouslySetInnerHTML={html(t.pwa.unsignedMac)} />}
                {device.os === 'linux' && <p className="text-[11px] text-slate-400" dangerouslySetInnerHTML={html(t.pwa.linuxHint)} />}
              </div>
            )}
          </section>
        )}

        <div className="flex flex-wrap gap-3 border-t border-white/[0.06] pt-3 text-xs">
          <a href={INSTALL_GUIDE} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sky-300 hover:text-sky-200">
            <ExternalLink className="w-3 h-3" />
            {t.pwa.guide}
          </a>
          <a href={RELEASES_PAGE} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sky-300 hover:text-sky-200">
            <ExternalLink className="w-3 h-3" />
            {t.pwa.releasesPage}
          </a>
        </div>
      </div>
    </div>
  );
};
