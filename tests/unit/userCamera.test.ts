import { describe, expect, it, vi } from 'vitest';
import { autoFrameAllowed, markUserCamera, moveKeyHeld } from '../../src/utils/userCamera';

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

describe('keys that move the camera', () => {
  it('count for W, A, S, D, Q, E, C, Space and the arrow keys, and for nothing else', () => {
    for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyC', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])
      expect(moveKeyHeld(new Set([k]))).toBe(true);
    expect(moveKeyHeld(new Set(['ShiftLeft', 'KeyZ', 'Escape']))).toBe(false);
    expect(moveKeyHeld(new Set())).toBe(false);
  });
});
