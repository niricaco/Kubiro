import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useTranslation, type Language } from '../i18n/useTranslation';
import {
  DEFAULT_SHARE_MESSAGE,
  fillShareLink,
  hasCustomShareMessage,
  loadShareMessage,
  mailtoHref,
  MAILTO_SAFE_LENGTH,
  resetShareMessage,
  saveShareMessage,
  templateFromShareText,
  type ShareMessage as Template,
} from '../utils/shareMessage';
import { CopyButton } from './CopyButton';

interface Props {
  /** Language of the message; the link switch above the dialog decides it. */
  lang: Language;
  /** The generated Kubiro link. */
  link: string;
}

const input =
  'w-full bg-white/[0.04] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60';
const button =
  'px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-slate-100 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap';

const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

/** A ready-to-send message with the Kubiro link inside, editable and remembered per language. */
export function ShareMessage({ lang, link }: Props) {
  const { t } = useTranslation();
  const [tpl, setTpl] = useState<Template>(() => loadShareMessage(lang));
  const [custom, setCustom] = useState(() => hasCustomShareMessage(lang));
  const subject = fillShareLink(tpl.subject, link);
  const body = fillShareLink(tpl.body, link);
  const all = `${subject}\n\n${body}`;
  const mailto = mailtoHref(subject, body);

  const edit = (next: Template) => {
    setTpl(next);
    saveShareMessage(lang, next);
    setCustom(true);
  };

  return (
    <div className="space-y-2 rounded-lg border border-white/[0.08] p-3" data-testid="share-message">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold text-slate-200">{t.cloud.msgTitle}</h4>
        <button
          type="button"
          disabled={!custom}
          onClick={() => {
            resetShareMessage(lang);
            setTpl(DEFAULT_SHARE_MESSAGE[lang]);
            setCustom(false);
          }}
          data-testid="share-message-reset"
          className="text-[11px] text-slate-400 hover:text-slate-200 disabled:opacity-40 flex items-center gap-1"
        >
          <RotateCcw className="w-3 h-3" />
          {t.cloud.msgReset}
        </button>
      </div>
      <p className="text-[11px] text-slate-500">{t.cloud.msgHelp}</p>

      <div className="space-y-1">
        <label className="text-[11px] text-slate-400">{t.cloud.msgSubject}</label>
        <div className="flex gap-2">
          <input
            value={subject}
            onChange={(e) => edit({ ...tpl, subject: templateFromShareText(e.target.value, link) })}
            className={input}
            data-testid="share-message-subject"
          />
          <CopyButton testId="share-message-copy-subject" label={t.cloud.msgCopy} className={button} copy={() => copyText(subject)} />
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-[11px] text-slate-400">{t.cloud.msgBody}</label>
        <div className="flex gap-2 items-start">
          <textarea
            value={body}
            rows={8}
            onChange={(e) => edit({ ...tpl, body: templateFromShareText(e.target.value, link) })}
            className={`${input} resize-y`}
            data-testid="share-message-body"
          />
          <CopyButton testId="share-message-copy-body" label={t.cloud.msgCopy} className={button} copy={() => copyText(body)} />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <CopyButton testId="share-message-copy-all" label={t.cloud.msgCopyAll} className={button} copy={() => copyText(all)} />
        <a href={mailto} data-testid="share-message-email" className={button}>
          {t.cloud.msgEmail}
        </a>
      </div>
      {mailto.length > MAILTO_SAFE_LENGTH && (
        <p className="text-[11px] text-amber-400" data-testid="share-message-too-long">
          {t.cloud.msgTooLong}
        </p>
      )}
    </div>
  );
}
