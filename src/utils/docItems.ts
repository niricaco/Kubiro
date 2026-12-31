/** What the app itself needs to know about open documents; the panel that shows them is loaded with the first one. */
export interface DocItem {
  id: string;
  fileName: string;
  buffer: Uint8Array;
  /** Changed here and not saved to a file since. */
  unsaved?: boolean;
  /** Changed here at any time since it was opened: it is saved under its own name, never under the original one. */
  edited?: boolean;
  /** Counts the changes that the open viewer does not show by itself (pages rearranged): it loads the file again. */
  rev?: number;
}

export type DocPatch = Partial<Pick<DocItem, 'buffer' | 'unsaved' | 'edited' | 'rev'>>;

export const DOC_DEFAULT_WIDTH = 480;
/** The 3D area keeps at least ~460 px: the panel may take what the window has left after the sidebar. */
export const clampDocWidth = (w: number, sidebar = 340) =>
  Math.round(Math.max(240, Math.min(w, 1100, window.innerWidth * 0.7, window.innerWidth - sidebar - 460)));
