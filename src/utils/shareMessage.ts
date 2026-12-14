/**
 * The message sent along with a Kubiro link. The template keeps the placeholder {link}; the concrete link is
 * filled in when shown or copied. Edited templates are stored per language in this browser.
 */
import type { Language } from '../i18n/useTranslation';

export interface ShareMessage {
  subject: string;
  body: string;
}

export const SHARE_LINK_PLACEHOLDER = '{link}';
const STORAGE_KEY = 'kubiro_share_message';

export const DEFAULT_SHARE_MESSAGE: Record<Language, ShareMessage> = {
  hu: {
    subject: 'Modell megtekintése böngészőben',
    body:
      'Szia!\n\nA modelleket telepítés nélkül, közvetlenül a böngészőben is megtekintheted:\n' +
      `${SHARE_LINK_PLACEHOLDER}\n\n` +
      'A gyors és gondtalan megtekintéshez a Kubiro ingyenes, nyílt forráskódú BIM-nézegetőjét ajánlom. ' +
      'Kattints a linkre, és pár másodperc múlva forgathatod, mérheted a modellt, az elemekre kattintva pedig látod a tulajdonságaikat. ' +
      'A fájlok csak a te gépedre töltődnek le.',
  },
  en: {
    subject: 'View the model in your browser',
    body:
      'Hi!\n\nYou can view the models directly in your browser, without installing anything:\n' +
      `${SHARE_LINK_PLACEHOLDER}\n\n` +
      'For quick and hassle-free viewing I recommend Kubiro, a free, open-source BIM viewer. ' +
      'Click the link, and after a few seconds you can rotate and measure the model, and click on elements to see their properties. ' +
      'The files are downloaded only to your own computer.',
  },
};

function readAll(): Partial<Record<Language, ShareMessage>> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const d = raw ? JSON.parse(raw) : null;
    return d && typeof d === 'object' ? d : {};
  } catch {
    return {};
  }
}

function writeAll(data: Partial<Record<Language, ShareMessage>>): void {
  try {
    if (Object.keys(data).length === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore: the template then falls back to the default next time
  }
}

export function hasCustomShareMessage(lang: Language): boolean {
  return readAll()[lang] !== undefined;
}

export function loadShareMessage(lang: Language): ShareMessage {
  const saved = readAll()[lang];
  if (saved && typeof saved.subject === 'string' && typeof saved.body === 'string') {
    return { subject: saved.subject, body: saved.body };
  }
  return DEFAULT_SHARE_MESSAGE[lang];
}

export function saveShareMessage(lang: Language, msg: ShareMessage): void {
  const all = readAll();
  all[lang] = { subject: msg.subject, body: msg.body };
  writeAll(all);
}

export function resetShareMessage(lang: Language): void {
  const all = readAll();
  delete all[lang];
  writeAll(all);
}

/** Template text with the link filled in, for display and copying. Without a link the text is shown as it is. */
export function fillShareLink(text: string, link: string): string {
  return link ? text.split(SHARE_LINK_PLACEHOLDER).join(link) : text;
}

/** Text as edited by the user, turned back into a template: the concrete link becomes {link} again. */
export function templateFromShareText(text: string, link: string): string {
  return link ? text.split(link).join(SHARE_LINK_PLACEHOLDER) : text;
}

/** mailto link; line breaks become CRLF as RFC 6068 asks (Outlook drops bare LF breaks). */
export function mailtoHref(subject: string, body: string): string {
  const crlf = (v: string) => v.replace(/\r?\n/g, '\r\n');
  return `mailto:?subject=${encodeURIComponent(crlf(subject))}&body=${encodeURIComponent(crlf(body))}`;
}

/** Above about 2000 characters some mail apps (Outlook on Windows, older clients) cut a mailto link or ignore it. */
export const MAILTO_SAFE_LENGTH = 2000;
