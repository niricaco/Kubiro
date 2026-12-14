/** The few WheelEvent fields needed to tell a mouse wheel from a touchpad. */
export interface WheelLike {
  deltaY: number;
  deltaMode: number;
  wheelDeltaY?: number;
}

/** A notched mouse wheel reports whole steps (lines, or multiples of 120 in the legacy delta); a touchpad reports small continuous deltas. */
export function isMouseWheel(e: WheelLike): boolean {
  if (e.deltaMode !== 0) return true;
  // deltaY itself is not checked: with page zoom or display scaling a wheel notch gives e.g. 90.9 or 125 px
  return typeof e.wheelDeltaY === 'number' && e.wheelDeltaY !== 0 && Math.abs(e.wheelDeltaY) % 120 === 0;
}

/**
 * Is this wheel/swipe "up" for the user? Mouse wheel: forward = up (deltaY < 0). Touchpad: the finger moving up = up. Both
 * the macOS default (natural scrolling) and the Windows precision touchpad report that as deltaY > 0, so touchpads are inverted.
 */
export function isScrollUp(e: WheelLike): boolean {
  return isMouseWheel(e) ? e.deltaY < 0 : e.deltaY > 0;
}
