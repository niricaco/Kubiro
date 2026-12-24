import { useMemo, useRef, useState } from 'react';
import { Cloud, X } from 'lucide-react';
import { buildOpenLink, parseCloudLink } from '../utils/cloudLink';
import { useTranslation, type Language } from '../i18n/useTranslation';
import { LangChoice } from './LangChoice';
import { CopyButton } from './CopyButton';
import { ShareMessage } from './ShareMessage';
import { useBackdropDismiss } from '../hooks/useBackdropDismiss';

interface Props {
  open: boolean;
  onClose: () => void;
  onOpenLink: (url: string) => void;
  /** Link of this app without query or hash. */
  baseUrl: string;
  hasDriveKey: boolean;
  onCopied: (text: string) => void;
}

/** Open a file from a public cloud link, or turn such a link into a Kubiro link to send around. */
export function CloudLinkDialog({ open, onClose, onOpenLink, baseUrl, hasDriveKey, onCopied }: Props) {
  const { t, lang } = useTranslation();
  const [openUrl, setOpenUrl] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [linkLang, setLinkLang] = useState<Language>(lang);
  const linkInput = useRef<HTMLInputElement>(null);
  const backdrop = useBackdropDismiss(onClose);
  const openSrc = useMemo(() => (openUrl.trim() ? parseCloudLink(openUrl) : null), [openUrl]);
  const shareSrc = useMemo(() => (shareUrl.trim() ? parseCloudLink(shareUrl) : null), [shareUrl]);
  const kubiroLink = shareSrc ? buildOpenLink(baseUrl, [shareSrc.url], linkLang) : '';
  if (!open) return null;
  const input =
    'w-full bg-white/[0.04] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60';
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4" {...backdrop} data-testid="cloud-dialog">
      <div role="dialog" aria-modal="true" aria-label={t.cloud.title} className="w-full max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl bg-[#11151c] border border-white/10 shadow-2xl p-5 space-y-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Cloud className="w-4 h-4 text-sky-400" />
            {t.cloud.title}
          </h2>
          <button onClick={onClose} aria-label={t.modules.close} className="p-1 rounded text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <section className="space-y-2">
          <h3 className="text-xs font-semibold text-slate-200">{t.cloud.openTitle}</h3>
          <p className="text-[11px] text-slate-400">{t.cloud.openHelp}</p>
          <p className="text-[11px] text-slate-500">{t.cloud.folderHint}</p>
          <div className="flex gap-2">
            <input
              value={openUrl}
              onChange={(e) => setOpenUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && openSrc) {
                  e.preventDefault();
                  onOpenLink(openSrc.url);
                  onClose();
                }
              }}
              placeholder={t.cloud.placeholder}
              className={input}
              data-testid="cloud-open-input"
            />
            <button
              disabled={!openSrc}
              onClick={() => {
                if (!openSrc) return;
                onOpenLink(openSrc.url);
                onClose();
              }}
              data-testid="cloud-open-go"
              className="px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-white text-xs font-medium whitespace-nowrap"
            >
              {t.cloud.openAction}
            </button>
          </div>
          {openUrl.trim() && !openSrc && <p className="text-[11px] text-red-400">{t.cloud.invalid}</p>}
          {(openSrc?.provider === 'drive' || openSrc?.provider === 'drivefolder') && !hasDriveKey && <p className="text-[11px] text-amber-400">{t.cloud.noKey}</p>}
        </section>

        <section className="space-y-2 border-t border-white/[0.08] pt-4">
          <h3 className="text-xs font-semibold text-slate-200">{t.cloud.shareTitle}</h3>
          <p className="text-[11px] text-slate-400">{t.cloud.shareHelp}</p>
          <input value={shareUrl} onChange={(e) => setShareUrl(e.target.value)} placeholder={t.cloud.placeholder} className={input} data-testid="cloud-share-input" />
          {shareUrl.trim() && !shareSrc && <p className="text-[11px] text-red-400">{t.cloud.invalid}</p>}
          {kubiroLink && (
            <div className="space-y-1.5">
              <LangChoice value={linkLang} onChange={setLinkLang} label={t.cloud.linkLanguage} testId="cloud-link-lang" />
              <label className="text-[11px] text-slate-400">{t.cloud.kubiroLink}</label>
              <div className="flex gap-2">
                <input ref={linkInput} readOnly value={kubiroLink} onFocus={(e) => e.currentTarget.select()} className={input} data-testid="cloud-kubiro-link" />
                <CopyButton
                  testId="cloud-copy"
                  selectRef={linkInput}
                  label={t.cloud.copy}
                  className="px-3 py-2 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-slate-100 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
                  copy={async () => {
                    try {
                      await navigator.clipboard.writeText(kubiroLink);
                      onCopied(t.cloud.copied);
                      return true;
                    } catch {
                      return false;
                    }
                  }}
                />
              </div>
            </div>
          )}
          {kubiroLink && <ShareMessage key={linkLang} lang={linkLang} link={kubiroLink} />}
          <p className="text-[11px] text-slate-500">{t.cloud.shareNote}</p>
        </section>
      </div>
    </div>
  );
}
