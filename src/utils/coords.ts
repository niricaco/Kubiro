import type { GeoReference } from '../types/bim';

export interface FileCoords {
  /** File axes: X east/right, Y north (plan depth), Z up; the viewer's translation is removed. */
  x: number;
  y: number;
  z: number;
  /** Projected coordinates when the file carries a map conversion. */
  map?: { e: number; n: number; h: number };
}

/**
 * Viewer space is Y-up (x, y, z) = (file x, file z, -file y) for every format (IFC, STEP, DWG ... are Z-up).
 * `offset` is the translation the viewer applied to the model.
 */
export function viewerToFile(
  p: { x: number; y: number; z: number },
  offset: [number, number, number] | undefined,
  georef?: GeoReference,
): FileCoords {
  const o = offset ?? [0, 0, 0];
  const x = p.x - o[0];
  const y = -(p.z - o[2]);
  const z = p.y - o[1];
  if (!georef) return { x, y, z };
  const c = Math.cos(georef.rotation);
  const s = Math.sin(georef.rotation);
  return {
    x,
    y,
    z,
    map: {
      e: georef.eastings + georef.scale * (x * c - y * s),
      n: georef.northings + georef.scale * (x * s + y * c),
      h: georef.height + georef.scale * z,
    },
  };
}
