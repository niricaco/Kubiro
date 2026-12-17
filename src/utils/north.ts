/** Direction of map north in a model's XY plane (x east, y north of the local frame). */

/** From IfcMapConversion: the local X axis is rotated by `rotation` (radians) against grid east. */
export function northFromRotation(rotation: number): [number, number] | undefined {
  if (!Number.isFinite(rotation) || Math.abs(rotation) < 1e-9) return undefined;
  return [Math.sin(rotation), Math.cos(rotation)];
}

/** From IfcGeometricRepresentationContext.TrueNorth (a 2D direction in the local frame). */
export function northFromRatios(r: number[] | undefined): [number, number] | undefined {
  if (!r || r.length < 2 || !Number.isFinite(r[0]) || !Number.isFinite(r[1])) return undefined;
  const l = Math.hypot(r[0], r[1]);
  if (l < 1e-9) return undefined;
  const n: [number, number] = [r[0] / l, r[1] / l];
  return Math.abs(n[0]) < 1e-9 && Math.abs(n[1] - 1) < 1e-9 ? undefined : n;
}
