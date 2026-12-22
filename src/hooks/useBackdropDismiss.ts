import { useEffect, useRef, type MouseEvent } from 'react';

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
  useEffect(() => {
    if (!open) return;
    const entry = { dismiss: () => latest.current() };
    openDialogs.push(entry);
    return () => {
      const i = openDialogs.indexOf(entry);
      if (i >= 0) openDialogs.splice(i, 1);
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
