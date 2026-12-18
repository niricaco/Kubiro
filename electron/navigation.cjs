'use strict';
const { fileURLToPath } = require('node:url');
const path = require('node:path');

/** True when the window may navigate to `url`: the app's own index.html (any #hash or ?query), or, in development only, the dev server. */
function isAppUrl(url, { isDev, indexPath }) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol === 'file:') {
    try {
      return path.resolve(fileURLToPath(u)) === path.resolve(indexPath);
    } catch {
      return false;
    }
  }
  return !!isDev && u.protocol === 'http:' && u.hostname === 'localhost' && u.port === '3000';
}

module.exports = { isAppUrl };
