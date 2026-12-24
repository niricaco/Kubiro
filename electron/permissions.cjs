'use strict';
// What the app window may ask the operating system for. Electron grants every permission by default; Kubiro grants
// only the ones it uses, and only to its own page (never to a frame or page from somewhere else).
const { isAppUrl } = require('./navigation.cjs');

/**
 * clipboard-sanitized-write: "Copy" buttons (links, diagnostics); fullscreen: the full-screen view;
 * pointerLock: walking with the mouse; fileSystem: saving back to a file the user chose in a file dialog.
 * Everything else (camera, microphone, location, notifications, reading the clipboard, screen capture, MIDI, USB,
 * opening other programs ...) is refused.
 */
const ALLOWED_PERMISSIONS = ['clipboard-sanitized-write', 'fullscreen', 'pointerLock', 'fileSystem'];

/** True when `permission` asked by the page at `url` is granted. opts: { isDev, indexPath } as for isAppUrl. */
function isPermissionAllowed(permission, url, opts) {
  return ALLOWED_PERMISSIONS.includes(permission) && typeof url === 'string' && isAppUrl(url, opts);
}

/** Installs the handlers on an Electron session. */
function setupPermissions(session, opts) {
  const urlOf = (webContents, details) => {
    if (details && typeof details.requestingUrl === 'string' && details.requestingUrl) return details.requestingUrl;
    try {
      return webContents ? webContents.getURL() : '';
    } catch {
      return '';
    }
  };
  session.setPermissionRequestHandler((webContents, permission, callback, details) => {
    callback(isPermissionAllowed(permission, urlOf(webContents, details), opts));
  });
  session.setPermissionCheckHandler((webContents, permission, _origin, details) => isPermissionAllowed(permission, urlOf(webContents, details), opts));
  // devices (USB, serial, HID, Bluetooth) are never used
  if (typeof session.setDevicePermissionHandler === 'function') session.setDevicePermissionHandler(() => false);
}

module.exports = { ALLOWED_PERMISSIONS, isPermissionAllowed, setupPermissions };
