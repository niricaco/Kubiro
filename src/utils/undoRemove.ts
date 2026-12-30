/**
 * Puts back what was dropped from a list, in its old place. `before` is the list as it was, `after` what was left of it, `now`
 * the list today: an entry that has been changed since keeps the change, one deleted since stays deleted, and new ones stay
 * at the end.
 */
export function putBack<T extends { id: string }>(before: readonly T[], after: readonly T[], now: readonly T[]): T[] {
  const current = new Map(now.map((x) => [x.id, x]));
  const left = new Set(after.map((x) => x.id));
  const known = new Set(before.map((x) => x.id));
  const out: T[] = [];
  for (const x of before) {
    const today = current.get(x.id);
    if (today) out.push(today);
    else if (!left.has(x.id)) out.push(x);
  }
  for (const x of now) if (!known.has(x.id)) out.push(x);
  return out;
}
