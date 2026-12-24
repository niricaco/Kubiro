/**
 * Brings together two versions of a list that started from the same `base`: `mine` (this tab) and `theirs` (what another
 * tab stored meanwhile). Additions of both sides are kept, an item removed on either side is gone, and an item changed
 * here (a new object, as React state is updated) wins over the stored one, or is joined with it by `join`.
 */
export function mergeLists<T>(
  base: readonly T[],
  mine: readonly T[],
  theirs: readonly T[],
  idOf: (item: T) => string,
  join: (base: T, mine: T, theirs: T) => T = (_, own) => own,
): T[] {
  const baseById = new Map(base.map((x) => [idOf(x), x]));
  const mineById = new Map(mine.map((x) => [idOf(x), x]));
  const theirIds = new Set(theirs.map(idOf));
  const shared: T[] = [];
  for (const item of theirs) {
    const id = idOf(item);
    const own = mineById.get(id);
    if (own === undefined) {
      if (!baseById.has(id)) shared.push(item); // added there
      continue; // removed here
    }
    const before = baseById.get(id);
    shared.push(own === before ? item : before === undefined ? own : join(before, own, item));
  }
  // what this tab added, or changed while the other tab removed it: in front when it stood before every shared item
  const front: T[] = [];
  const back: T[] = [];
  let met = false;
  for (const item of mine) {
    const id = idOf(item);
    if (theirIds.has(id)) met = true;
    else if (baseById.get(id) !== item) (met ? back : front).push(item);
  }
  return [...front, ...shared, ...back];
}
