import { describe, expect, it } from 'vitest';
import { parseXml } from '../../src/engine/xmlLite';

/** Reading time grows with the size of the text, not with its square: 8 times the text within about 8 times the time. */
function growth(make: (n: number) => string): number {
  const time = (n: number) => {
    const s = make(n);
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const t = performance.now();
      parseXml(s);
      best = Math.min(best, performance.now() - t);
    }
    return Math.max(best, 0.05);
  };
  time(1000);
  return time(160_000) / time(20_000);
}

describe('XML reading time is linear in the size of the text', () => {
  const shapes: [string, (n: number) => string][] = [
    ['a run of opening brackets', (n) => '<'.repeat(n)],
    ['closing tags that never end', (n) => '</ '.repeat(n / 3)],
    ['comments that never end', (n) => '<!-- '.repeat(n / 5)],
    ['processing instructions that never end', (n) => '<? '.repeat(n / 3)],
    ['character data sections that never end', (n) => '<![CDATA[ '.repeat(n / 10)],
    ['document types that never end', (n) => '<!DOCTYPE '.repeat(n / 10)],
    ['attributes that hold tags and end wrongly', (n) => '<a' + ' x="<a"'.repeat(n / 7) + ' !>'],
    ['tags with attributes and no end', (n) => '<a x="1" '.repeat(n / 9)],
    ['an ordinary document', (n) => '<r>' + '<t a="1">x &amp; y</t>'.repeat(n / 22) + '</r>'],
  ];
  for (const [name, make] of shapes) {
    it(name, () => {
      expect(growth(make)).toBeLessThan(40);
    });
  }

  it('still reads comments, instructions, character data and attributes', () => {
    const n = parseXml('<?xml version="1.0"?><!-- c --><a:r k="v &lt; w"><t><![CDATA[1 < 2]]></t><e/>tail</a:r>');
    expect(n.name).toBe('r');
    expect(n.attrs.k).toBe('v < w');
    expect(n.children.map((c) => c.name)).toEqual(['t', 'e']);
    expect(n.children[0].text).toBe('1 < 2');
    expect(n.text).toBe('tail');
  });

  it('keeps the text after an opener that never closes', () => {
    expect(parseXml('<r>a<!-- b</r>').text).toBe('a!-- b');
  });
});
