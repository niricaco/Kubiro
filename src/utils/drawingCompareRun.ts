import { compareInk, compareTexts, inkFromRgba, type CompareResult, type TextChange } from '../engine/drawingCompare';

/** What the viewport can do for the comparison: one model seen from above, alone. */
export interface PlanPictureSource {
  (req: { modelId: string; cx: number; cz: number; sizeX: number; sizeZ: number; width: number; height: number }): {
    width: number;
    height: number;
    rgba: Uint8Array;
    texts: { s: string; x: number; y: number }[];
  } | null;
}

export interface ModelBounds {
  id: string;
  /** Viewer space, metres. */
  min: [number, number, number];
  max: [number, number, number];
}

export type DrawingCompareOutcome =
  | { status: 'ok'; result: CompareResult & { rgba: Uint8ClampedArray }; width: number; height: number; texts: TextChange[]; textsAvailable: boolean; shiftMetres: { x: number; z: number } }
  | { status: 'mismatch' | 'empty' | 'failed'; matchA?: number; matchB?: number };

const MAX_SIDE = 2048;
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/**
 * Compares two models drawn in plan. Each is pictured in a window of its own (centred on its own extent), both at the
 * same scale, so where the two files put their origin does not matter; the remaining shift is found from the pictures.
 */
export async function compareDrawings(
  render: PlanPictureSource,
  a: ModelBounds,
  b: ModelBounds,
  onStep?: (step: 'pictures' | 'compare') => void,
): Promise<DrawingCompareOutcome> {
  const ext = (m: ModelBounds) => ({ x: Math.max(m.max[0] - m.min[0], 1e-6), z: Math.max(m.max[2] - m.min[2], 1e-6) });
  const ea = ext(a);
  const eb = ext(b);
  // Both drawings sit in their own window, and one of them is moved by the shift found later: if one grew on a side,
  // its new part lies that much further out, so the window holds 2 * the larger extent less the smaller one.
  const frame = (p: number, q: number) => (2 * Math.max(p, q) - Math.min(p, q)) * 1.04;
  const sizeX = frame(ea.x, eb.x);
  const sizeZ = frame(ea.z, eb.z);
  const scale = Math.min(MAX_SIDE / sizeX, MAX_SIDE / sizeZ);
  const width = Math.max(64, Math.round(sizeX * scale));
  const height = Math.max(64, Math.round(sizeZ * scale));
  const picture = (m: ModelBounds) =>
    render({ modelId: m.id, cx: (m.min[0] + m.max[0]) / 2, cz: (m.min[2] + m.max[2]) / 2, sizeX, sizeZ, width, height });
  onStep?.('pictures');
  await tick();
  const pa = picture(a);
  await tick();
  const pb = picture(b);
  if (!pa || !pb) return { status: 'failed' };
  onStep?.('compare');
  await tick();
  const inkA = inkFromRgba(pa.rgba, width, height);
  const inkB = inkFromRgba(pb.rgba, width, height);
  const result = compareInk(inkA, inkB);
  if (!result.aligned || !result.rgba) return { status: result.reason ?? 'mismatch', matchA: result.matchA, matchB: result.matchB };
  const texts = compareTexts(pa.texts, pb.texts, result.shift, Math.max(30, width * 0.03));
  // the shift in metres: B was moved by (dx, dy) pixels to meet A (a window of its own each, so this is the difference
  // between the two drawings' own positions in their windows)
  return {
    status: 'ok',
    result: result as CompareResult & { rgba: Uint8ClampedArray },
    width,
    height,
    texts,
    textsAvailable: pa.texts.length + pb.texts.length > 0,
    shiftMetres: { x: result.shift.dx / scale, z: result.shift.dy / scale },
  };
}
