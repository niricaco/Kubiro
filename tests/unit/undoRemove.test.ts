import { describe, expect, it } from 'vitest';
import { putBack } from '../../src/utils/undoRemove';

const list = (s: string) => s.split('').map((id) => ({ id, note: '' }));
const ids = (l: { id: string }[]) => l.map((x) => x.id).join('');

describe('undo of a removal', () => {
  it('puts the dropped entries back in their old places', () => {
    expect(ids(putBack(list('abcd'), list('ac'), list('ac')))).toBe('abcd');
    expect(ids(putBack(list('abc'), [], []))).toBe('abc');
  });
  it('keeps what was changed, deleted or added since', () => {
    const now = [{ id: 'a', note: 'edited' }, { id: 'x', note: '' }];
    const back = putBack(list('abcd'), list('acd'), now);
    expect(ids(back)).toBe('abx');
    expect(back[0].note).toBe('edited');
  });
});
