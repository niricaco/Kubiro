import { useLayoutEffect, useRef, type MouseEvent } from 'react';

/**
 * Closes a modal when the user clicks its backdrop. A click counts only when the press also started on the
 * backdrop, so a text selection dragged out of the dialog (released over the backdrop) does not close it. Escape closes it too.
 */
// Escape closes the dialog that opened last (not every dialog under it at once).
const openDialogs: Array<{ dismiss: () => void }> = [];
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const top = openDialogs[openDialogs.length - 1];
    if (top) top.dismiss();
  });
}

/** `open` is for a dialog whose hook lives in an always-mounted component: only while it is open does it take part in Escape. */
export function useBackdropDismiss(onDismiss: () => void, open = true) {
  const pressedOnBackdrop = useRef(false);
  const latest = useRef(onDismiss);
  latest.current = onDismiss;
  // a layout effect: the dialog takes part in Escape and holds the focus from the moment it is on screen (a passive effect can run a moment later)
  useLayoutEffect(() => {
    if (!open) return;
    const entry = { dismiss: () => latest.current() };
    openDialogs.push(entry);
    // the keyboard goes into the dialog (not on the page behind), Tab stays inside it, and the focus goes back when it closes
    const before = document.activeElement as HTMLElement | null;
    const dialogs = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'));
    const mine = dialogs[dialogs.length - 1];
    if (mine) {
      if (!mine.contains(document.activeElement)) {
        if (!mine.hasAttribute('tabindex')) mine.setAttribute('tabindex', '-1');
        mine.focus({ preventScroll: true });
      }
    }
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !mine || openDialogs[openDialogs.length - 1] !== entry) return;
      const items = Array.from(mine.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter((x) => x.offsetParent !== null);
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === mine || !mine.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !mine.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onTab);
    return () => {
      window.removeEventListener('keydown', onTab);
      const i = openDialogs.indexOf(entry);
      if (i >= 0) openDialogs.splice(i, 1);
      if (before && before.isConnected && typeof before.focus === 'function') before.focus({ preventScroll: true });
    };
  }, [open]);
  return {
    onMouseDown: (e: MouseEvent<HTMLElement>) => {
      pressedOnBackdrop.current = e.target === e.currentTarget;
    },
    onClick: (e: MouseEvent<HTMLElement>) => {
      const dismiss = pressedOnBackdrop.current && e.target === e.currentTarget;
      pressedOnBackdrop.current = false;
      if (dismiss) onDismiss();
    },
  };
}
