import type { Page, TestInfo } from "@playwright/test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

// Layout guard: finds the layout faults a person sees at once on a screenshot, without comparing pictures.
// - a control (button, field, link) that is cut off by the window or by a box that hides its overflow;
// - two controls of the same layer lying on top of each other;
// - a label that does not fit in its button and is cut without an ellipsis.
// A control inside a scrolling strip may be partly scrolled away (the header strip does that on purpose).
// Controls on different layers (a dialog over the page, a floating panel) may cover each other.
export type LayoutProblem = string;

export const layoutProblems = (page: Page): Promise<LayoutProblem[]> =>
  page.evaluate(() => {
    const SEL = "button,[role=button],[role=tab],input:not([type=hidden]),select,textarea,a[href]";
    type R = { x1: number; y1: number; x2: number; y2: number };
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cut = (a: R, b: R): R => ({ x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), x2: Math.min(a.x2, b.x2), y2: Math.min(a.y2, b.y2) });
    const area = (r: R) => Math.max(0, r.x2 - r.x1) * Math.max(0, r.y2 - r.y1);
    const rectOf = (el: Element): R => {
      const b = el.getBoundingClientRect();
      return { x1: b.left, y1: b.top, x2: b.right, y2: b.bottom };
    };
    const name = (el: Element) => {
      const t = (el.getAttribute("data-testid") || el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || "").trim().replace(/\s+/g, " ");
      return `${el.tagName.toLowerCase()} "${t.slice(0, 40)}"`;
    };
    const hidden = (el: Element) => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        const s = getComputedStyle(e);
        if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return true;
      }
      return false;
    };
    // the layer an element belongs to: the nearest fixed, absolute or sticky box, itself included (or the page)
    const layer = (el: Element): Element | null => {
      for (let e: Element | null = el; e; e = e.parentElement) {
        const p = getComputedStyle(e).position;
        if (p === "fixed" || p === "absolute" || p === "sticky" || e.tagName === "DIALOG") return e;
      }
      return null;
    };
    const out: string[] = [];
    type C = { el: Element; r: R; vis: R; layer: Element | null };
    const controls: C[] = [];
    for (const el of document.querySelectorAll(SEL)) {
      const r = rectOf(el);
      if (area(r) < 1 || hidden(el)) continue;
      if (el.closest("[aria-hidden=true],[inert]")) continue;
      // visible part: inside every clipping ancestor, then the window
      let vis = r;
      let scrolled = false;
      let clippedBy: Element | null = null;
      for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
        const s = getComputedStyle(e);
        const clipX = s.overflowX !== "visible";
        const clipY = s.overflowY !== "visible";
        if (!clipX && !clipY) continue;
        const b = rectOf(e);
        const before = area(vis);
        vis = cut(vis, { x1: clipX ? b.x1 : -1e9, y1: clipY ? b.y1 : -1e9, x2: clipX ? b.x2 : 1e9, y2: clipY ? b.y2 : 1e9 });
        if (area(vis) < before - 0.5) {
          const scroller = /(auto|scroll)/.test(s.overflowX + s.overflowY);
          if (scroller) scrolled = true;
          else clippedBy ??= e;
        }
      }
      vis = cut(vis, { x1: 0, y1: 0, x2: vw, y2: vh });
      if (area(vis) < 1) continue; // scrolled away or folded: not on screen
      const shown = area(vis) / area(r);
      if (shown < 0.98 && !scrolled) {
        const by = clippedBy ? `cut by ${name(clippedBy)}` : "outside the window";
        out.push(`cut off (${Math.round(shown * 100)} % shown, ${by}): ${name(el)}`);
      }
      // a label wider than its control, cut without an ellipsis
      const s = getComputedStyle(el);
      if ((el.tagName === "BUTTON" || el.getAttribute("role") === "button") && s.overflowX !== "visible" && s.textOverflow !== "ellipsis" && el.scrollWidth > el.clientWidth + 2 && (el.textContent ?? "").trim())
        out.push(`label does not fit (${el.scrollWidth} > ${el.clientWidth} px): ${name(el)}`);
      controls.push({ el, r, vis, layer: layer(el) });
    }
    for (let i = 0; i < controls.length; i++)
      for (let j = i + 1; j < controls.length; j++) {
        const a = controls[i];
        const b = controls[j];
        if (a.layer !== b.layer || a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const o = area(cut(a.vis, b.vis));
        if (o > 4 && o > 0.1 * Math.min(area(a.vis), area(b.vis))) out.push(`overlap (${Math.round(o)} px²): ${name(a.el)} and ${name(b.el)}`);
      }
    return out;
  });

// Geometry snapshot: where the main parts of the screen are. Kept as numbers in layout-baseline.json, not as pictures,
// so a part that moves, grows or shrinks between versions fails the test with its old and new place.
// UPDATE_LAYOUT=1 writes the current values as the new baseline (do it only for an intended change).
const LANDMARKS: Record<string, string> = {
  header: "header",
  panel: '[data-testid="inspector-aside"]',
  view: "main canvas",
  toolbar: '[data-testid="main-dock"]',
};
const BASELINE = "tests/e2e/layout-baseline.json";
export const TOLERANCE_PX = 4;

export const landmarks = (page: Page) =>
  page.evaluate((marks) => {
    const out: Record<string, number[] | null> = {};
    for (const [k, sel] of Object.entries(marks)) {
      const el = document.querySelector(sel);
      const b = el?.getBoundingClientRect();
      const visible = !!el && !!b && b.width > 0 && b.height > 0 && getComputedStyle(el).visibility !== "hidden";
      out[k] = visible ? [b!.left, b!.top, b!.width, b!.height].map((v) => Math.round(v)) : null;
    }
    return out;
  }, LANDMARKS);

export const compareToBaseline = (key: string, now: Record<string, number[] | null>): string[] => {
  const all: Record<string, Record<string, number[] | null>> = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : {};
  if (process.env.UPDATE_LAYOUT === "1") {
    all[key] = now;
    const sorted = Object.fromEntries(Object.keys(all).sort().map((k) => [k, all[k]]));
    writeFileSync(BASELINE, JSON.stringify(sorted, null, 1) + "\n");
    return [];
  }
  const was = all[key];
  if (!was) return [`no baseline for "${key}" (run once with UPDATE_LAYOUT=1)`];
  const diffs: string[] = [];
  for (const part of new Set([...Object.keys(was), ...Object.keys(now)])) {
    const a = was[part] ?? null;
    const b = now[part] ?? null;
    if (!a || !b) {
      if (a !== b) diffs.push(`${part}: was ${a ? "shown" : "hidden"}, now ${b ? "shown" : "hidden"}`);
      continue;
    }
    if (a.some((v, i) => Math.abs(v - b[i]) > TOLERANCE_PX)) diffs.push(`${part}: was [x ${a[0]}, y ${a[1]}, w ${a[2]}, h ${a[3]}], now [x ${b[0]}, y ${b[1]}, w ${b[2]}, h ${b[3]}]`);
  }
  return diffs;
};

// A screenshot of the state goes with the test report (not into the repository), for a person to look at.
export const attachShot = async (page: Page, info: TestInfo, label: string) => {
  const path = info.outputPath(label.replace(/[^\w-]+/g, "_") + ".png");
  await page.screenshot({ path });
  await info.attach(label, { path, contentType: "image/png" });
};
