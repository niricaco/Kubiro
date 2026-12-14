/**
 * The 3D viewport background. Blueprint Blue is the default; only a colour the user picked in the viewport
 * menu is stored (under the same key as before), so a default is never written and never sticks.
 */
export const DEFAULT_VIEWPORT_BG = '#0F2342';
export const VIEWPORT_BG_STORAGE_KEY = 'kubiro_bg_color';

const HEX_RE = /^#[0-9a-f]{6}$/i;

export function readStoredViewportBg(): string | null {
  try {
    const v = localStorage.getItem(VIEWPORT_BG_STORAGE_KEY);
    return v && HEX_RE.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function initialViewportBg(): string {
  return readStoredViewportBg() ?? DEFAULT_VIEWPORT_BG;
}

/** Called only when the user picks a colour in the viewport menu. */
export function storeViewportBg(hex: string): void {
  try {
    if (HEX_RE.test(hex)) localStorage.setItem(VIEWPORT_BG_STORAGE_KEY, hex);
  } catch {
    // ignore storage restrictions
  }
}
