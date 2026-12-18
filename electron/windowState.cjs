// Remembers the window's size, position and maximized state between runs (a small JSON file in the user data folder).
const fs = require('fs');
const path = require('path');

const DEFAULTS = { width: 1440, height: 900 };

/** Saved bounds, made safe: sane sizes, and the window must still be (mostly) on a connected screen. */
function sanitize(saved, displays) {
  const out = { ...DEFAULTS };
  if (!saved || typeof saved !== 'object') return out;
  const w = Number(saved.width);
  const h = Number(saved.height);
  if (Number.isFinite(w) && Number.isFinite(h) && w >= 960 && h >= 620 && w <= 10000 && h <= 10000) {
    out.width = Math.round(w);
    out.height = Math.round(h);
  }
  const x = Number(saved.x);
  const y = Number(saved.y);
  if (Number.isFinite(x) && Number.isFinite(y)) {
    // at least a 100 x 50 px piece of the title area must be on some screen, or the window could not be grabbed
    const visible = (displays || []).some((d) => {
      const a = d.workArea || d.bounds;
      return x + out.width > a.x + 100 && x < a.x + a.width - 100 && y >= a.y - 10 && y < a.y + a.height - 50;
    });
    if (visible) {
      out.x = Math.round(x);
      out.y = Math.round(y);
    }
  }
  if (saved.maximized === true) out.maximized = true;
  return out;
}

function loadState(file, displays) {
  try {
    return sanitize(JSON.parse(fs.readFileSync(file, 'utf8')), displays);
  } catch {
    return sanitize(null, displays);
  }
}

function saveState(file, win) {
  try {
    const b = win.isMaximized() || win.isFullScreen() ? win.getNormalBounds() : win.getBounds();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ ...b, maximized: win.isMaximized() }));
  } catch {
    /* a failed save only means the next start uses the default size */
  }
}

module.exports = { sanitize, loadState, saveState, DEFAULTS };
