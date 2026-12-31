import { describe, expect, it } from 'vitest';
import { standardFontCanWrite, withTextPictures, type SerializedEdit } from '../../src/engine/pdfTextImage';

const text = (value: string, more: Partial<SerializedEdit> = {}): SerializedEdit => ({
  annotationType: 3,
  pageIndex: 0,
  value,
  fontSize: 10,
  color: [0, 0, 0],
  rect: [10, 10, 60, 24],
  rotation: 0,
  ...more,
});
const bitmap = {} as ImageBitmap;

describe('typed text the standard PDF font cannot write', () => {
  it('knows which letters the font has', () => {
    expect(standardFontCanWrite('Átvéve: 12 €\nKész – öü')).toBe(true);
    expect(standardFontCanWrite('tűzoltó')).toBe(false);
    expect(standardFontCanWrite('erdő')).toBe(false);
  });

  it('becomes a picture in the same place; other edits are left alone', () => {
    const plain = text('Kész');
    const drawn: SerializedEdit = { annotationType: 15, pageIndex: 0 };
    const { map, bitmaps } = withTextPictures(new Map([['a', plain], ['b', text('Tűz')], ['c', drawn]]), () => bitmap);
    expect(map.get('a')).toBe(plain);
    expect(map.get('c')).toBe(drawn);
    expect(map.has('b')).toBe(false);
    expect(map.get('b_picture')).toMatchObject({ annotationType: 13, rect: [10, 10, 60, 24], bitmap });
    expect(bitmaps).toEqual([bitmap]);
  });

  it('replaces a text that is already in the file', () => {
    const { map } = withTextPictures(new Map([['a', text('Tűz', { id: '12R', popupRef: '' })]]), () => bitmap);
    expect(map.get('a')).toEqual({ id: '12R', deleted: true, pageIndex: 0, popupRef: '' });
    expect(map.has('a_picture')).toBe(true);
  });
});
