type Box = [number, number, number, number];
/** Rough XY box of a block's own entities (nested INSERT points included, not their contents). */
function blockBox(es: Record<string, unknown>[]): Box | null {
  let b: Box | null = null;
  const add = (p: unknown) => {
    const q = p as { x?: number; y?: number } | undefined;
    if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y)) return;
    if (!b) b = [q.x!, q.y!, q.x!, q.y!];
    else {
      b[0] = Math.min(b[0], q.x!);
      b[1] = Math.min(b[1], q.y!);
      b[2] = Math.max(b[2], q.x!);
      b[3] = Math.max(b[3], q.y!);
    }
  };
  for (const e of es) {
    add(e.startPoint);
    add(e.endPoint);
    add(e.center);
    add(e.insertionPoint);
    for (const v of (e.vertices as unknown[] | undefined) ?? []) add(v);
  }
  return b;
}
const boxHit = (a: Box, r: Box, pad: number) => a[0] <= r[2] + pad && a[2] >= r[0] - pad && a[1] <= r[3] + pad && a[3] >= r[1] - pad;

/**
 * Bound external references arrive as block INSERTs carrying a unit-conversion scale (e.g. 0.001) even though
 * their coordinates already sit in the host drawing's coordinate system. If the content lines up with the
 * other underlays only WITHOUT that scale (and lands far away with it), the scale is ignored.
 * Returns the names of the inserts that were corrected.
 */
export function fixUnitScaledInserts(model: Record<string, unknown>[], blocks: Map<string, Record<string, unknown>[]>): string[] {
  const refs: Box[] = [];
  const odd: { e: Record<string, unknown>; box: Box; s: number }[] = [];
  for (const e of model) {
    if (e.type !== 'INSERT') continue;
    const es = blocks.get(e.name as string);
    const box = es && blockBox(es);
    if (!box) continue;
    const xs = (e.xScale as number) || 1;
    const ys = (e.yScale as number) || 1;
    const zs = (e.zScale as number) || 1;
    const ip = e.insertionPoint as { x: number; y: number } | undefined;
    const atOrigin = !ip || (Math.abs(ip.x) < 1e-9 && Math.abs(ip.y) < 1e-9);
    if (Math.abs(xs - 1) < 1e-12 && Math.abs(ys - 1) < 1e-12) {
      refs.push(box);
    } else if (xs === ys && xs === zs && atOrigin && !(e.rotation as number)) {
      const k = Math.log10(xs);
      if (Math.abs(k - Math.round(k)) < 1e-9) odd.push({ e, box, s: xs });
    }
  }
  const fixed: string[] = [];
  if (!refs.length) return fixed;
  const ref: Box = [Math.min(...refs.map((r) => r[0])), Math.min(...refs.map((r) => r[1])), Math.max(...refs.map((r) => r[2])), Math.max(...refs.map((r) => r[3]))];
  const pad = Math.max(ref[2] - ref[0], ref[3] - ref[1]) * 0.1;
  for (const { e, box, s } of odd) {
    const scaled: Box = [box[0] * s, box[1] * s, box[2] * s, box[3] * s];
    if (boxHit(box, ref, pad) && !boxHit(scaled, ref, pad)) {
      e.xScale = 1;
      e.yScale = 1;
      e.zScale = 1;
      fixed.push(String(e.name));
    }
  }
  return fixed;
}

