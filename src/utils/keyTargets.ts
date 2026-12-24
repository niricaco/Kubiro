/** Which focused element swallows the single-letter shortcuts, and whether a dialog is in front of the model. */

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'number', 'date', 'datetime-local', 'month', 'time', 'week', '']);

/** True when typing goes into the focused element: a text field, a text area, a list, anything editable.
 *  A checkbox, radio button, slider or button takes no text, so the shortcuts keep working after it was used. */
export function isTextEntry(el: Element | null | undefined): boolean {
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if ((el as HTMLElement).isContentEditable) return true;
  if (tag === 'input') return TEXT_INPUT_TYPES.has(((el as HTMLInputElement).type || '').toLowerCase());
  return false;
}

/** A button, link or other control that Space or Enter presses: those keys belong to it, not to the camera. */
export function isPressable(el: Element | null | undefined): boolean {
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'button' || tag === 'a' || tag === 'summary') return true;
  if (tag === 'input') return !isTextEntry(el);
  const role = el.getAttribute('role');
  return role === 'button' || role === 'checkbox' || role === 'switch' || role === 'tab' || role === 'menuitem';
}

/** A dialog is open: the keys belong to it, the model behind must not move. */
export function dialogOpen(): boolean {
  return typeof document !== 'undefined' && document.querySelector('[role="dialog"][aria-modal="true"], [role="dialog"]') !== null;
}
