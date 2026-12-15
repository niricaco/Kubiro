// Finds the printed drawing scale ("M 1:100", "SCALE / LÉPTÉK : 1:50") in the text of a PDF page.
// Pure text work on the items pdf.js reads; nothing is applied here: the user confirms the result.

export interface ScaleText {
  str: string;
  /** Position of the item's baseline start in drawing coordinates (any consistent unit, y up). */
  x: number;
  y: number;
  /** Text height in the same unit. */
  h: number;
}

export interface ScaleCandidate {
  /** The denominator N of 1:N (paper = 1). */
  ratio: number;
  /** Higher = more likely the scale of the whole sheet. */
  score: number;
  /** True when a SCALE / LÉPTÉK / MÉRETARÁNY label stands next to it. */
  labelled: boolean;
  /** How often this scale is written on the page. */
  count: number;
}

export const STANDARD_RATIOS = [2, 5, 10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000, 10000];

// "1:100", "M1:100", "M 1:100", "1 : 100" (also the full-width colon); not part of a time, a version or a longer ratio
// (no lookbehind: Safari before 16.4 rejects it, and a regex the browser cannot parse stops the whole app from loading;
// the character before is matched as group 1 instead)
const RATIO = /(^|[^\d:.,/])(?:M\s*)?1\s*[:：]\s*(\d{1,5})(?![\d:.,/]*\d)/gi;
const LABEL = /(scale|lépték|lepték|leptek|méretarány|meretarany|mérték|massstab|maßstab|échelle|escala)/i;

/** Groups items into text lines (same baseline), left to right. */
function lines(items: ScaleText[]): { text: string; x: number; y: number; h: number }[] {
  const sorted = items.filter((i) => i.str && i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const out: { text: string; x: number; y: number; h: number; parts: ScaleText[] }[] = [];
  for (const it of sorted) {
    const tol = Math.max(0.35 * (it.h || 1), 0.01);
    const line = out.find((l) => Math.abs(l.y - it.y) <= tol);
    if (line) line.parts.push(it);
    else out.push({ text: '', x: it.x, y: it.y, h: it.h, parts: [it] });
  }
  return out.map((l) => {
    const parts = l.parts.sort((a, b) => a.x - b.x);
    return { text: parts.map((p) => p.str.trim()).join(' '), x: parts[0].x, y: l.y, h: Math.max(...parts.map((p) => p.h || 0)) };
  });
}

/**
 * Scale candidates of a page, best first. `width`/`height` are the page size in the same coordinates as the items;
 * the title block is usually at the bottom right and scales are often along the bottom edge, so that band counts for a little.
 */
export function detectScales(items: ScaleText[], width: number, height: number): ScaleCandidate[] {
  const ls = lines(items);
  const labels = ls.filter((l) => LABEL.test(l.text));
  const byRatio = new Map<number, ScaleCandidate>();
  for (const l of ls) {
    RATIO.lastIndex = 0;
    for (let m = RATIO.exec(l.text); m; m = RATIO.exec(l.text)) {
      const n = parseInt(m[2], 10);
      if (!(n >= 1 && n <= 10000)) continue;
      const standard = STANDARD_RATIOS.includes(n);
      // a label in the same line before the number, or a label line close by (above, beside)
      const before = l.text.slice(0, m.index + m[1].length);
      const near = labels.some((b) => Math.hypot(b.x - l.x, b.y - l.y) <= Math.max(60, 6 * Math.max(b.h, l.h)));
      const labelled = LABEL.test(before) || near;
      if (!standard && !labelled) continue; // "1:37" somewhere in a note is not a drawing scale
      if (n === 1 && !labelled) continue;
      let score = 1 + (standard ? 2 : 0) + (labelled ? 4 : 0);
      // main scales sit in the title block (bottom right) or along the bottom edge (also bottom left); detail views elsewhere
      if (width > 0 && height > 0 && l.y < height * 0.3) score += l.x > width * 0.5 ? 1.5 : 1;
      const cur = byRatio.get(n);
      if (cur) {
        cur.count++;
        cur.score = Math.max(cur.score, score) + 0.3;
        cur.labelled = cur.labelled || labelled;
      } else byRatio.set(n, { ratio: n, score, labelled, count: 1 });
    }
  }
  return [...byRatio.values()].sort((a, b) => b.score - a.score || b.count - a.count).slice(0, 5);
}
