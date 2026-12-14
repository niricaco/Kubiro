import { describe, expect, it } from 'vitest';
import { isMouseWheel, isScrollUp } from '../../src/utils/wheelDirection';

describe('wheel direction', () => {
  it('mouse wheel: forward (deltaY < 0) is up', () => {
    const fwd = { deltaY: -100, deltaMode: 0, wheelDeltaY: 120 };
    expect(isMouseWheel(fwd)).toBe(true);
    expect(isScrollUp(fwd)).toBe(true);
    expect(isScrollUp({ deltaY: 100, deltaMode: 0, wheelDeltaY: -120 })).toBe(false);
    expect(isScrollUp({ deltaY: -3, deltaMode: 1 })).toBe(true);
  });
  it('touchpad: fingers moving up (deltaY > 0 with natural scrolling or Windows precision touchpad) is up', () => {
    const up = { deltaY: 7.5, deltaMode: 0, wheelDeltaY: -22.5 };
    expect(isMouseWheel(up)).toBe(false);
    expect(isScrollUp(up)).toBe(true);
    expect(isScrollUp({ deltaY: -4, deltaMode: 0, wheelDeltaY: 12 })).toBe(false);
  });
});
