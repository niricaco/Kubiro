/** Zoom speed of the controls: touch pinch, touchpads and dragging. */
export const ZOOM_SPEED = 1.35;

/**
 * Zoom speed for one wheel event. A wheel with notches sends few, large steps (about 100 px, or 3 lines in some
 * browsers): each brings the camera about 11 % nearer. A touchpad sends a stream of small ones, which would race at
 * that speed, and a pinch on it comes as a wheel event with Ctrl.
 */
export function wheelZoomSpeed(e: { deltaY: number; deltaMode: number; ctrlKey: boolean }): number {
  if (e.ctrlKey) return ZOOM_SPEED;
  if (e.deltaMode !== 0) return 4.7; // lines or pages: the controls count a line as 16 px, so 3 lines are half a notch
  return Math.abs(e.deltaY) >= 60 ? 2.3 : ZOOM_SPEED;
}
