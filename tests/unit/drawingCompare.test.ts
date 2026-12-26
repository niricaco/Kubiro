import { describe, expect, it } from 'vitest';
import { compareInk, compareTexts, type InkImage } from '../../src/engine/drawingCompare';

const W = 400;
const H = 300;
const blank = (): InkImage => ({ width: W, height: H, ink: new Uint8Array(W * H) });
const line = (img: InkImage, x0: number, y0: number, x1: number, y1: number) => {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let i = 0; i <= n; i++) img.ink[Math.round(y0 + ((y1 - y0) * i) / n) * W + Math.round(x0 + ((x1 - x0) * i) / n)] = 255;
};
/** A sheet: a frame, a room with a door gap, and a diagonal. */
const sheet = (ox = 0, oy = 0, extra = false) => {
  const img = blank();
  const L = (a: number, b: number, c: number, d: number) => line(img, a + ox, b + oy, c + ox, d + oy);
  L(40, 40, 300, 40); L(300, 40, 300, 200); L(300, 200, 40, 200); L(40, 200, 40, 40);
  L(120, 40, 120, 130); L(120, 160, 120, 200); L(40, 90, 120, 90); L(200, 80, 280, 160);
  L(60, 220, 160, 250);
  if (extra) L(200, 120, 260, 120);
  return img;
};

describe('comparing two drawing pictures', () => {
  it('finds nothing changed in the same picture', () => {
    const r = compareInk(sheet(), sheet());
    expect(r.aligned).toBe(true);
    expect(r.shift).toEqual({ dx: 0, dy: 0 });
    expect(r.removed + r.added).toBe(0);
    expect(r.changedPercent).toBe(0);
  });

  it('removes a shift before it compares: a moved copy shows no changes', () => {
    const r = compareInk(sheet(), sheet(23, -14));
    expect(r.aligned).toBe(true);
    // B was drawn 23 right and 14 up, so it moves back by the opposite
    expect(r.shift).toEqual({ dx: -23, dy: 14 });
    expect(r.changedPercent).toBeLessThan(1);
  });

  it('marks a new line blue and a removed line red, also when the sheet moved', () => {
    const added = compareInk(sheet(), sheet(9, 6, true));
    expect(added.aligned).toBe(true);
    expect(added.added).toBeGreaterThan(40);
    expect(added.removed).toBeLessThan(5);
    const removed = compareInk(sheet(0, 0, true), sheet(-7, 11));
    expect(removed.removed).toBeGreaterThan(40);
    expect(removed.added).toBeLessThan(5);
    // red on the removed line (200..260, 120), blue on the new one
    const at = (r: typeof added, x: number, y: number) => Array.from(r.rgba!.slice(4 * (y * W + x), 4 * (y * W + x) + 3));
    expect(at(added, 230, 120)).toEqual([25, 95, 215]);
    expect(at(removed, 230, 120)).toEqual([215, 40, 40]);
    expect(at(added, 40, 120)).toEqual([185, 185, 185]);
  });

  it('says so when the sheets cannot be lined up (another scale), instead of showing changes', () => {
    const big = blank();
    // the same room drawn at twice the size
    for (let i = 0; i < 2; i++) {
      line(big, 10, 10 + i, 390, 10 + i); line(big, 390, 10, 390, 290); line(big, 10, 290, 390, 290); line(big, 10, 10, 10, 290);
      line(big, 100, 10, 100, 290); line(big, 10, 150, 390, 150);
    }
    const r = compareInk(sheet(), big);
    expect(r.aligned).toBe(false);
    expect(r.reason).toBe('mismatch');
    expect(r.rgba).toBeNull();
  });

  it('says so for an empty picture', () => {
    const r = compareInk(sheet(), blank());
    expect(r.aligned).toBe(false);
    expect(r.reason).toBe('empty');
  });

  it('refuses pictures of different sizes', () => {
    expect(() => compareInk(sheet(), { width: 10, height: 10, ink: new Uint8Array(100) })).toThrow();
  });
});

describe('comparing the texts of two drawings', () => {
  const t = (s: string, x: number, y: number) => ({ s, x, y });
  it('pairs a gone text with a new one that stands where it stood (after the shift)', () => {
    const r = compareTexts([t('DN50', 100, 100), t('ROOM 101', 200, 50)], [t('DN65', 110, 95), t('ROOM 101', 210, 45)], { dx: -10, dy: 5 }, 40);
    expect(r).toEqual([{ kind: 'changed', from: 'DN50', to: 'DN65', x: 100, y: 100 }]);
  });
  it('lists removed and new texts that have no partner, and ignores spacing', () => {
    const r = compareTexts([t('A  B', 10, 10), t('GONE', 300, 300)], [t('A B', 10, 10), t('NEW', 20, 200)], { dx: 0, dy: 0 }, 40);
    expect(r.map((c) => [c.kind, c.from, c.to])).toEqual([['removed', 'GONE', undefined], ['added', undefined, 'NEW']]);
  });
});

import { inkFromRgba } from '../../src/engine/drawingCompare';
import { compareDrawings, type PlanPictureSource } from '../../src/utils/drawingCompareRun';

describe('ink from a rendered picture', () => {
  const picture = (w: number, h: number, fill: (x: number, y: number) => [number, number, number, number]) => {
    const rgba = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgba.set(fill(x, y), 4 * (y * w + x));
    return rgba;
  };
  it('counts every opaque pixel of a drawing of lines on nothing, whatever their colour', () => {
    const rgba = picture(50, 50, (x, y) => (y === 25 ? [230, 230, 230, 255] : x === 10 ? [255, 255, 0, 255] : [0, 0, 0, 0]));
    const ink = inkFromRgba(rgba, 50, 50).ink;
    expect(ink[25 * 50 + 30]).toBe(255);
    expect(ink[10 * 50 + 10]).toBe(255);
    expect(ink[5 * 50 + 30]).toBe(0);
  });
  it('takes what differs from the paper as ink on a sheet that has paper', () => {
    const rgba = picture(50, 50, (x, y) => (y === 25 ? [20, 20, 20, 255] : [250, 250, 250, 255]));
    const ink = inkFromRgba(rgba, 50, 50).ink;
    expect(ink[25 * 50 + 3]).toBeGreaterThan(200);
    expect(ink[5 * 50 + 3]).toBe(0);
  });
  it('ignores the transparent margin around a page', () => {
    const rgba = picture(50, 50, (x, y) => (x < 10 ? [0, 0, 0, 0] : y === 25 ? [20, 20, 20, 255] : [250, 250, 250, 255]));
    const ink = inkFromRgba(rgba, 50, 50).ink;
    expect(ink[5 * 50 + 3]).toBe(0);
    expect(ink[25 * 50 + 30]).toBeGreaterThan(200);
  });
});

describe('comparing two models that sit at different places', () => {
  // each model is a small plan in metres; the fake renderer draws it into the window it is given
  type Seg = [number, number, number, number];
  const room = (ox: number, oz: number, extra = false): Seg[] => [
    [0, 0, 10, 0], [10, 0, 10, 8], [10, 8, 0, 8], [0, 8, 0, 0], [4, 0, 4, 5], [6, 3, 9, 6], ...(extra ? ([[1, 6, 8, 6]] as Seg[]) : []),
  ].map(([a, b, c, d]) => [a + ox, b + oz, c + ox, d + oz] as Seg);
  const models: Record<string, Seg[]> = { a: room(100, 200), b: room(-30.35, 7.2, true) };
  const bounds = (id: string) => {
    const segs = models[id];
    return { id, min: [Math.min(...segs.map((s) => Math.min(s[0], s[2]))), 0, Math.min(...segs.map((s) => Math.min(s[1], s[3])))] as [number, number, number], max: [Math.max(...segs.map((s) => Math.max(s[0], s[2]))), 0, Math.max(...segs.map((s) => Math.max(s[1], s[3])))] as [number, number, number] };
  };
  const render: PlanPictureSource = (req) => {
    const rgba = new Uint8Array(req.width * req.height * 4);
    for (const [x0, z0, x1, z1] of models[req.modelId]) {
      const px = (x: number, z: number): [number, number] => [((x - (req.cx - req.sizeX / 2)) / req.sizeX) * req.width, ((z - (req.cz - req.sizeZ / 2)) / req.sizeZ) * req.height];
      const [ax, ay] = px(x0, z0);
      const [bx, by] = px(x1, z1);
      const n = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)));
      for (let i = 0; i <= n; i++) {
        const x = Math.round(ax + ((bx - ax) * i) / n);
        const y = Math.round(ay + ((by - ay) * i) / n);
        if (x >= 0 && x < req.width && y >= 0 && y < req.height) rgba.set([255, 255, 255, 255], 4 * (y * req.width + x));
      }
    }
    return { width: req.width, height: req.height, rgba, texts: req.modelId === 'a' ? [{ s: 'DN50', x: 300, y: 300 }] : [{ s: 'DN65', x: 300, y: 300 }] };
  };
  it("lines the two up from the pictures, however far apart the files put them, and shows the new wall", async () => {
    const out = await compareDrawings(render, bounds('a'), bounds('b'));
    expect(out.status).toBe('ok');
    if (out.status !== 'ok') return;
    expect(out.result.added).toBeGreaterThan(100);
    expect(out.result.removed).toBeLessThan(out.result.added / 5);
    expect(out.texts).toEqual([expect.objectContaining({ kind: 'changed', from: 'DN50', to: 'DN65' })]);
  });
  it('reports a drawing it cannot picture', async () => {
    expect((await compareDrawings(() => null, bounds('a'), bounds('b'))).status).toBe('failed');
  });
});

describe('a rotation or another scale is not shown as changes', () => {
  const GW = 1024;
  const GH = 768;
  /** A sheet of a frame, a grid and a few lines, drawn through a transform (rotation about the centre, scale). */
  const drawn = (angle = 0, scale = 1, extra = false, ox = 0, oy = 0): InkImage => {
    const img: InkImage = { width: GW, height: GH, ink: new Uint8Array(GW * GH) };
    const c = Math.cos((angle * Math.PI) / 180);
    const s = Math.sin((angle * Math.PI) / 180);
    const map = (x: number, y: number): [number, number] => {
      const px = (x - GW / 2) * scale;
      const py = (y - GH / 2) * scale;
      return [GW / 2 + px * c - py * s + ox, GH / 2 + px * s + py * c + oy];
    };
    const seg = (a: number, b: number, c2: number, d: number) => {
      const [x0, y0] = map(a, b);
      const [x1, y1] = map(c2, d);
      const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)));
      for (let i = 0; i <= n; i++) {
        const x = Math.round(x0 + ((x1 - x0) * i) / n);
        const y = Math.round(y0 + ((y1 - y0) * i) / n);
        if (x >= 0 && x < GW && y >= 0 && y < GH) img.ink[y * GW + x] = 255;
      }
    };
    for (let x = 100; x <= 920; x += 80) seg(x, 80, x, 700);
    for (let y = 80; y <= 700; y += 70) seg(100, y, 920, y);
    seg(150, 150, 400, 560); seg(600, 120, 860, 600);
    if (extra) seg(300, 300, 700, 330);
    return img;
  };
  it('still sees the plain sheet and one new line', () => {
    const same = compareInk(drawn(), drawn());
    expect(same.aligned).toBe(true);
    const more = compareInk(drawn(), drawn(0, 1, true));
    expect(more.aligned).toBe(true);
    expect(more.added).toBeGreaterThan(200);
    expect(more.removed).toBeLessThan(20);
  });
  it('lines up the same sheet drawn half a pixel off, where 1-pixel lines round differently', () => {
    // a frame and 160 walls at random places (always the same ones), 1 pixel thick
    const walls = (ox: number, oy: number): InkImage => {
      const img: InkImage = { width: 1024, height: 724, ink: new Uint8Array(1024 * 724) };
      let seed = 12345;
      const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
      const seg = (x0: number, y0: number, x1: number, y1: number) => {
        const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)));
        for (let i = 0; i <= n; i++) {
          const x = Math.round(x0 + ox + ((x1 - x0) * i) / n);
          const y = Math.round(y0 + oy + ((y1 - y0) * i) / n);
          if (x >= 0 && x < 1024 && y >= 0 && y < 724) img.ink[y * 1024 + x] = 255;
        }
      };
      seg(40, 40, 980, 40); seg(980, 40, 980, 680); seg(980, 680, 40, 680); seg(40, 680, 40, 40);
      for (let i = 0; i < 160; i++) {
        const x = 60 + rnd() * 880;
        const y = 60 + rnd() * 600;
        const len = 30 + rnd() * 120;
        if (rnd() < 0.5) seg(x, y, x + len, y + rnd() * 3);
        else seg(x, y, x + rnd() * 3, y + len);
      }
      return img;
    };
    for (const [ox, oy] of [[0, 0.5], [0.5, 0.5], [10.3, -4.7], [0.3, 0.2]]) {
      const r = compareInk(walls(0, 0), walls(ox, oy));
      expect(r.aligned, `offset ${ox}, ${oy}`).toBe(true);
      expect(r.changedPercent, `offset ${ox}, ${oy}`).toBeLessThan(1);
    }
  });
  it('says mismatch for a rotation of a quarter of a degree', () => {
    expect(compareInk(drawn(), drawn(0.25)).aligned).toBe(false);
    expect(compareInk(drawn(), drawn(-0.5)).aligned).toBe(false);
  });
  it('says mismatch for a scale one percent off', () => {
    expect(compareInk(drawn(), drawn(0, 1.01)).aligned).toBe(false);
    expect(compareInk(drawn(), drawn(0, 0.99)).aligned).toBe(false);
  });
});

describe('a drawing that grew on one side', () => {
  it('keeps the new part in the picture', async () => {
    type Seg = [number, number, number, number];
    const small: Seg[] = [[0, 0, 10, 0], [10, 0, 10, 8], [10, 8, 0, 8], [0, 8, 0, 0], [5, 0, 5, 5], [2, 2, 8, 6]];
    // the same plan with a wing of 20 units added to the right
    const big: Seg[] = [...small, [10, 0, 30, 0], [30, 0, 30, 8], [30, 8, 10, 8], [15, 0, 15, 8], [20, 2, 28, 6]];
    const models: Record<string, Seg[]> = { a: small, b: big };
    const bounds = (id: string) => {
      const m = models[id];
      return { id, min: [0, 0, 0] as [number, number, number], max: [Math.max(...m.map((s) => Math.max(s[0], s[2]))), 0, 8] as [number, number, number] };
    };
    const render: PlanPictureSource = (req) => {
      const rgba = new Uint8Array(req.width * req.height * 4);
      for (const [x0, z0, x1, z1] of models[req.modelId]) {
        const px = (x: number, z: number): [number, number] => [((x - (req.cx - req.sizeX / 2)) / req.sizeX) * req.width, ((z - (req.cz - req.sizeZ / 2)) / req.sizeZ) * req.height];
        const [ax, ay] = px(x0, z0);
        const [bx, by] = px(x1, z1);
        const n = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)));
        for (let i = 0; i <= n; i++) {
          const x = Math.round(ax + ((bx - ax) * i) / n);
          const y = Math.round(ay + ((by - ay) * i) / n);
          if (x >= 0 && x < req.width && y >= 0 && y < req.height) rgba.set([255, 255, 255, 255], 4 * (y * req.width + x));
        }
      }
      return { width: req.width, height: req.height, rgba, texts: [] };
    };
    const out = await compareDrawings(render, bounds('a'), bounds('b'));
    expect(out.status).toBe('ok');
    if (out.status !== 'ok') return;
    // the wing is about 4/5 of the new drawing's lines: all of it must be there as new lines
    expect(out.result.added).toBeGreaterThan(out.result.unchanged * 1.2);
    expect(out.textsAvailable).toBe(false);
  });
});
