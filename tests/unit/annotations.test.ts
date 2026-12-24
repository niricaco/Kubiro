import { describe, expect, it } from 'vitest';
import {
  annotationKey,
  arrowHead,
  distToPolyline,
  fromStored,
  jpegToPdf,
  loadAnnotations,
  outlinePoints,
  saveAnnotations,
  thinStroke,
  toStored,
  type Annotation,
} from '../../src/utils/annotations';

const mem = () => {
  const m: Record<string, string> = {};
  return { getItem: (k: string) => m[k] ?? null, setItem: (k: string, v: string) => void (m[k] = v) };
};
const mark = (id: string, n = 2): Annotation => ({
  id,
  kind: 'pen',
  color: '#f00',
  width: 4,
  pts: Array.from({ length: n }, (_, i) => [i, 0, 1] as [number, number, number]),
  t: 1,
});

describe('markup storage', () => {
  it('keeps marks per file and returns them again', () => {
    const s = mem();
    const k = annotationKey('plan.pdf', 123);
    expect(saveAnnotations(k, [mark('a'), mark('b')], s)).toBe(true);
    expect(loadAnnotations(k, s).map((x) => x.id)).toEqual(['a', 'b']);
    expect(loadAnnotations(annotationKey('plan.pdf', 124), s)).toEqual([]);
  });
  it('drops a file entry when its last mark is deleted', () => {
    const s = mem();
    saveAnnotations('k', [mark('a')], s);
    saveAnnotations('k', [], s);
    expect(loadAnnotations('k', s)).toEqual([]);
  });
  it('ignores damaged entries', () => {
    const s = mem();
    s.setItem('kubiro_annotations', JSON.stringify({ k: { t: 1, items: [{ id: 'x', kind: 'pen', pts: [[1, 2]] }, mark('ok')] } }));
    expect(loadAnnotations('k', s).map((x) => x.id)).toEqual(['ok']);
  });
  it('forgets the oldest files when the store gets too big', () => {
    const s = mem();
    for (let i = 0; i < 40; i++) saveAnnotations(`f${i}`, [mark('a', 12000)], s);
    expect(loadAnnotations("f39", s).length).toBe(1);
    expect(loadAnnotations('f0', s).length).toBe(0);
  });
  it('saves quickly even when the store is full, and keeps it under the size limit', () => {
    const s = mem();
    for (let i = 0; i < 40; i++) saveAnnotations(`f${i}`, [mark('a', 12000)], s);
    const t0 = performance.now();
    // a small stroke on a full store: each save used to write the whole store out again for every file it dropped
    for (let i = 0; i < 40; i++) saveAnnotations('g', [mark(`s${i}`)], s);
    expect(performance.now() - t0).toBeLessThan(1000);
    expect((s.getItem('kubiro_annotations') ?? '').length).toBeLessThanOrEqual(3_500_000);
    expect(loadAnnotations('g', s).map((x) => x.id)).toEqual(['s39']);
  });
});

describe('markup geometry', () => {
  it('survives a shift and a rescale of the drawing', () => {
    const p: [number, number, number] = [12, 0, -7];
    const stored = toStored(p, [2, 0, 1], 0.5);
    expect(fromStored(stored, [2, 0, 1], 0.5)).toEqual(p);
    // after the drawing is rescaled to twice the size the mark moves with it
    const q = fromStored(stored, [2, 0, 1], 1);
    expect(q[0]).toBeCloseTo((12 - 2) / 0.5 + 2);
  });
  it('thins a stroke but keeps its ends', () => {
    const pts = Array.from({ length: 100 }, (_, i) => ({ x: i * 0.1, y: 0 }));
    const t = thinStroke(pts, 1.5);
    expect(t[0]).toBe(pts[0]);
    expect(t[t.length - 1]).toBe(pts[99]);
    expect(t.length).toBeLessThan(15);
  });
  it('builds a closed cloud outline', () => {
    const o = outlinePoints(0, 0, 100, 60, 20);
    expect(o[0]).toEqual(o[o.length - 1]);
    expect(o.length).toBeGreaterThan(10);
  });
  it('puts the arrow head behind the tip', () => {
    const [a, b] = arrowHead(0, 0, 100, 0, 10);
    expect(a.x).toBeLessThan(100);
    expect(a.y).toBeCloseTo(-b.y);
  });
  it('measures the distance to a stroke', () => {
    expect(distToPolyline(5, 3, [{ x: 0, y: 0 }, { x: 10, y: 0 }])).toBeCloseTo(3);
    expect(distToPolyline(20, 0, [{ x: 0, y: 0 }, { x: 10, y: 0 }])).toBeCloseTo(10);
  });
});

describe('view as PDF', () => {
  it('wraps a JPEG into a one page PDF with a valid cross reference', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    const pdf = jpegToPdf(jpeg, 640, 480);
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/MediaBox [0 0 640 480]');
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    const start = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(start, start + 4)).toBe('xref');
    const off = Number(/5 0 obj/.exec(text) && /(\d{10}) 00000 n \n(?=trailer)/.exec(text)![1]);
    expect(text.slice(off, off + 7)).toBe('5 0 obj');
  });
});

describe('annotation storage size', () => {
  it('keeps coordinates to 7 significant digits', async () => {
    const { saveAnnotations, loadAnnotations } = await import('../../src/utils/annotations');
    const data: Record<string, string> = {};
    const s = { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
    expect(saveAnnotations('f|1', [{ id: 'a', kind: 'pen', color: '#000', width: 2, pts: [[0.123456789123, 12345.6789123, 0]], t: 1 }], s)).toBe(true);
    expect(loadAnnotations('f|1', s)[0].pts[0]).toEqual([0.1234568, 12345.68, 0]);
  });
});
