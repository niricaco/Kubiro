import { describe, expect, it } from 'vitest';
import { pictureMaxSide } from '../../src/engine/pdfPicture';

describe('pictureMaxSide', () => {
  it('gives weaker devices a smaller picture', () => {
    expect(pictureMaxSide(true, 8)).toBe(3000);
    expect(pictureMaxSide(false, 2)).toBe(3072);
    expect(pictureMaxSide(false, 4)).toBe(4096);
    expect(pictureMaxSide(false, 8)).toBe(8192);
    expect(pictureMaxSide(false, undefined)).toBe(8192);
  });
});
