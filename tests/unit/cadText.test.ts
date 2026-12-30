import { describe, expect, it } from 'vitest';
import { cleanCadText } from '../../src/engine/cadTextClean';

describe('cleanCadText', () => {
  it('splits MTEXT paragraphs and strips formatting', () => {
    expect(cleanCadText('{\\fArial|b1;Line one}\\PLine \\H2.5;two', true)).toEqual(['Line one', 'Line two']);
  });
  it('maps %% control codes', () => {
    expect(cleanCadText('%%c50 at 45%%d %%p2', false)).toEqual(['Ø50 at 45° ±2']);
  });
  it('keeps escaped backslashes and drops empty text', () => {
    expect(cleanCadText('a\\\\b', true)).toEqual(['a\\b']);
    expect(cleanCadText('', true)).toEqual([]);
  });
  it('strips alignment, height, colour and paragraph codes without leaking', () => {
    expect(cleanCadText('\\A1;Sprinkler \\H2.5x;tank', true)).toEqual(['Sprinkler tank']);
    expect(cleanCadText('\\pxqc;{\\C1;Red\\P}text', true)).toEqual(['Red', 'text']);
    expect(cleanCadText('\\\\pxqc;DN100', true)).toEqual(['DN100']);
  });
  it('drops alignment codes terminated by a slash', () => {
    expect(cleanCadText('SPRINKLER GÉPHÁZ\\A1/', true)).toEqual(['SPRINKLER GÉPHÁZ']);
    expect(cleanCadText('31,20 m\\A12/', true)).toEqual(['31,20 m']);
  });

  it('drops leaked codes whose backslash is missing', () => {
    expect(cleanCadText('xqc;sprinkler tartály', true)).toEqual(['sprinkler tartály']);
    expect(cleanCadText('qc;DN50 t0;x', true)).toEqual(['DN50 x']);
  });

  it('writes stacked fractions on one line', () => {
    expect(cleanCadText('\\S1/2; x \\S3^4; \\S5#6;', true)).toEqual(['1/2 x 3/4 5/6']);
  });

  it('cleans a text made to be slow in a moment', () => {
    for (const text of ['\\S'.repeat(100_000), '\\Sa/'.repeat(100_000), `${'\\S'.repeat(100_000)};`, `${' '.repeat(100_000)}x`]) {
      const started = performance.now();
      cleanCadText(text, true);
      expect(performance.now() - started, text.slice(0, 8)).toBeLessThan(200);
    }
  });
});
