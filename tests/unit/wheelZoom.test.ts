import { describe, expect, it } from 'vitest';
import { wheelZoomSpeed, ZOOM_SPEED } from '../../src/utils/wheelZoom';

/** How much nearer one event brings the camera, by the formula of the controls (OrbitControls._getZoomScale). */
const step = (deltaY: number, deltaMode = 0, ctrlKey = false) =>
  1 - 0.95 ** (wheelZoomSpeed({ deltaY, deltaMode, ctrlKey }) * Math.abs(deltaY * (deltaMode === 1 ? 16 : 1) * 0.01));

describe('zoom step of the wheel', () => {
  it('is about 11 % for a notch, in pixels or in lines, in both directions', () => {
    for (const s of [step(-100), step(100), step(-3, 1), step(3, 1)]) expect(s).toBeCloseTo(0.11, 2);
  });
  it('stays fine for touchpads and for a pinch', () => {
    expect(wheelZoomSpeed({ deltaY: -4, deltaMode: 0, ctrlKey: false })).toBe(ZOOM_SPEED);
    expect(wheelZoomSpeed({ deltaY: -100, deltaMode: 0, ctrlKey: true })).toBe(ZOOM_SPEED);
  });
});
