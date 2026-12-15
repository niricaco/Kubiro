/**
 * Windows 8.3 short names (UNI-TI~2.PDF, shown as UNI-TI-2.PDF): the long name is not available then.
 * Names are upper case, the base is at most 8 characters, the part before the number is marked by ~ or -.
 */
// With "~" the form is unambiguous. With "-" (how some tools show the "~") only the exact Windows shape counts: the
// base cut to 6 characters plus one digit, 8 in all. A wider pattern would also catch ordinary upper-case drawing
// names (PLAN-2.PDF, S-01.PDF) and rename them after the PDF's Title, which is often something like "Layout1".
const SHORT_TILDE_RE = /^[A-Z0-9_-]{1,6}~\d{1,2}\.[A-Z0-9]{1,3}$/;
const SHORT_DASH_RE = /^[A-Z0-9_-]{6}-\d\.[A-Z0-9]{3}$/;

export function isShortDosName(fileName: string): boolean {
  return SHORT_TILDE_RE.test(fileName) || SHORT_DASH_RE.test(fileName);
}

/** A display name from a document title, keeping the extension of the short name. */
export function nameFromTitle(title: string, shortName: string): string {
  const ext = shortName.includes('.') ? shortName.slice(shortName.lastIndexOf('.')) : '';
  const clean = title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return clean ? `${clean}${ext.toLowerCase()}` : shortName;
}
