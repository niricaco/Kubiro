import { describe, expect, it } from 'vitest';
import { wheelZoomSpeed, ZOOM_SPEED } from '../../src/utils/wheelZoom';

/** How much nearer one event brings the camera, by the formula of the controls (OrbitControls._getZoomScale). */
const step = (deltaY: number, deltaMode = 0, ctrlKey = false) =>
  1 - 0.95 ** (wheelZoomSpeed({ deltaY, deltaMode, ctrlKey }) * Math.abs(deltaY * (deltaMode === 1 ? 16 : 1) * 0.01));

describe('zoom step of the wheel', () => {
  it('is about 11 % for a notch, in pixels or in lines, in both directions', () => {
    for (const s of [step(-100), step(100), step(-3, 1), step(3, 1)]) expect(s).toBeCloseTo(0.11, 2);
  });
  it('is the same for a notch on a scaled display, for its size', () => {
    for (const px of [67, 80, 100, 120]) expect(wheelZoomSpeed({ deltaY: -px, deltaMode: 0, ctrlKey: false })).toBeCloseTo(2.3, 9);
  });
  it('grows with the size of the event without a sudden change', () => {
    for (let px = 1; px <= 150; px++) {
      const more = step(-px) - step(-(px - 1));
      expect(more, `${px} px`).toBeGreaterThan(0);
      expect(more, `${px} px`).toBeLessThan(0.003);
    }
  });
  it('stays fine for touchpads and for a pinch', () => {
    expect(wheelZoomSpeed({ deltaY: -4, deltaMode: 0, ctrlKey: false })).toBe(ZOOM_SPEED);
    expect(wheelZoomSpeed({ deltaY: -100, deltaMode: 0, ctrlKey: true })).toBe(ZOOM_SPEED);
  });
});
