import type { ClashRecord, ClashStatus } from '../types/bim';

// Clash statuses outlive a run and a reload: the same two elements of the same two files keep their status, but only
// while the clash itself is the same. When the overlap changed (a new version of a file), an Approved clash must be
// looked at again, so it comes back as Open.
const KEY = 'kubiro_clash_status';
const MAX = 5000;

type Stored = { s: ClashStatus; f: string };

/** The two elements, by file, id, name and type (an id alone may name another element in a new version of the file). */
export const clashKey = (c: ClashRecord) =>
  [
    `${c.modelAName}#${c.elementAExpressID}#${c.elementAName}#${c.elementAType}`,
    `${c.modelBName}#${c.elementBExpressID}#${c.elementBName}#${c.elementBType}`,
  ]
    .sort()
    .join('~');

/** What the clash looks like, to the centimetre: the depth and the size of the overlap. */
export const clashFingerprint = (c: ClashRecord) =>
  [Math.round(c.penetrationMm / 10), ...c.intersectionMax.map((v, i) => Math.round((v - c.intersectionMin[i]) * 100))].join(',');

function readAll(storage: Storage): Record<string, Stored> {
  try {
    const raw = JSON.parse(storage.getItem(KEY) || '{}') as Record<string, Stored | ClashStatus>;
    const out: Record<string, Stored> = {};
    // 1.86.1 stored the bare status: without a fingerprint it cannot be trusted, so it is dropped
    for (const [k, v] of Object.entries(raw)) if (v && typeof v === 'object' && typeof v.f === 'string') out[k] = v;
    return out;
  } catch {
    return {};
  }
}

export function rememberClashStatus(c: ClashRecord, status: ClashStatus, storage: Storage = localStorage): void {
  try {
    const all = readAll(storage);
    const k = clashKey(c);
    delete all[k]; // re-added last: the newest stay when the list is trimmed
    if (status !== 'open') all[k] = { s: status, f: clashFingerprint(c) };
    const keys = Object.keys(all);
    for (const old of keys.slice(0, Math.max(0, keys.length - MAX))) delete all[old];
    storage.setItem(KEY, JSON.stringify(all));
  } catch {
    // not remembered
  }
}

/** The status the user gave this clash before, if the clash still looks the same; otherwise undefined (Open). */
export function recalledClashStatus(c: ClashRecord, storage: Storage = localStorage): ClashStatus | undefined {
  const hit = readAll(storage)[clashKey(c)];
  return hit && hit.f === clashFingerprint(c) ? hit.s : undefined;
}
