import { describe, expect, it } from 'vitest';
import { isShortDosName, nameFromTitle } from '../../src/utils/shortName';

describe('Windows short names', () => {
  it('recognises the 8.3 form', () => {
    expect(isShortDosName('UNI-TI-2.PDF')).toBe(true);
    expect(isShortDosName('PLAN~1.PDF')).toBe(true);
  });
  it('leaves normal names alone', () => {
    expect(isShortDosName('plan-02.pdf')).toBe(false);
    expect(isShortDosName('Architecture_North_Wing.ifc')).toBe(false);
    expect(isShortDosName('UNI-TIM-AER-CON-SPR-DET-002-V2.PDF')).toBe(false);
    // ordinary upper-case drawing names keep their own name
    expect(isShortDosName('PLAN-2.PDF')).toBe(false);
    expect(isShortDosName('S-01.PDF')).toBe(false);
    expect(isShortDosName('A-101.PDF')).toBe(false);
  });
});

describe('name from title', () => {
  it('uses the title with the short name extension', () => {
    expect(nameFromTitle('Polcközi védelem részletrajz II', 'UNI-TI-2.PDF')).toBe('Polcközi védelem részletrajz II.pdf');
  });
  it('removes characters that are not allowed in names', () => {
    expect(nameFromTitle('A/B: C?', 'X~1.PDF')).toBe('A B C.pdf');
  });
  it('falls back to the short name for an empty title', () => {
    expect(nameFromTitle('   ', 'X~1.PDF')).toBe('X~1.PDF');
  });
});
