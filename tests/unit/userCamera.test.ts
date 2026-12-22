import { describe, expect, it, vi } from 'vitest';
import { autoFrameAllowed, markUserCamera } from '../../src/utils/userCamera';

describe('framing after a file load', () => {
  it('still happens when the user has not touched the camera since the load began', () => {
    const started = performance.now();
    expect(autoFrameAllowed(started)).toBe(true);
  });

  it('is skipped when the user moved the camera after the load began, but not for a move made before it', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const spy = vi.spyOn(performance, 'now');
    spy.mockReturnValue(100);
    markUserCamera(); // moved at 100
    expect(autoFrameAllowed(50)).toBe(false); // the load began at 50: the user's move wins
    expect(autoFrameAllowed(100)).toBe(true); // the load began after the last move
    expect(autoFrameAllowed(200)).toBe(true);
    spy.mockRestore();
    vi.useRealTimers();
  });
});
