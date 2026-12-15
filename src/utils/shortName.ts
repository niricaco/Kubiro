/**
 * Windows 8.3 short names (UNI-TI~2.PDF, shown as UNI-TI-2.PDF): the long name is not available then.
 * Names are upper case, the base is at most 8 characters, the part before the number is marked by ~ or -.
 */
const SHORT_NAME_RE = /^[A-Z0-9_-]{1,7}[~-]\d{1,2}\.[A-Z0-9]{1,3}$/;

export function isShortDosName(fileName: string): boolean {
  return SHORT_NAME_RE.test(fileName);
}

/** A display name from a document title, keeping the extension of the short name. */
export function nameFromTitle(title: string, shortName: string): string {
  const ext = shortName.includes('.') ? shortName.slice(shortName.lastIndexOf('.')) : '';
  const clean = title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return clean ? `${clean}${ext.toLowerCase()}` : shortName;
}
