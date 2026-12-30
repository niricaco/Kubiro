/** Zoom speed of the controls: touch pinch, touchpads and dragging. */
export const ZOOM_SPEED = 1.35;

/** Zoom speed of a full notch, and the event sizes (px) between which the speed grows from the one to the other. */
const NOTCH_SPEED = 2.3;
const FINE_PX = 20;
const NOTCH_PX = 60; // a notch is 100 px or more, but only 67 on a display scaled to 150 %

/**
 * Zoom speed for one wheel event. A wheel with notches sends few, large steps (about 100 px, or 3 lines in some
 * browsers): each brings the camera about 11 % nearer. A touchpad sends a stream of small ones, which would race at
 * that speed, and a pinch on it comes as a wheel event with Ctrl. In between the speed grows evenly, so a quick swipe
 * or a wheel with fine steps has no sudden change.
 */
export function wheelZoomSpeed(e: { deltaY: number; deltaMode: number; ctrlKey: boolean }): number {
  if (e.ctrlKey) return ZOOM_SPEED;
  if (e.deltaMode !== 0) return 4.7; // lines or pages: the controls count a line as 16 px, so 3 lines are half a notch
  const notch = Math.min(1, Math.max(0, (Math.abs(e.deltaY) - FINE_PX) / (NOTCH_PX - FINE_PX)));
  return ZOOM_SPEED + (NOTCH_SPEED - ZOOM_SPEED) * notch;
}
