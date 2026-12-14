import { useRef, type MouseEvent } from 'react';

/**
 * Closes a modal when the user clicks its backdrop. A click counts only when the press also started on the
 * backdrop, so a text selection dragged out of the dialog (released over the backdrop) does not close it.
 */
export function useBackdropDismiss(onDismiss: () => void) {
  const pressedOnBackdrop = useRef(false);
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
