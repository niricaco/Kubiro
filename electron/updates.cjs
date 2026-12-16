// Desktop updates from GitHub Releases.
//
// - Windows installer (NSIS) and Linux AppImage: electron-updater downloads the new version in the
//   background and installs it on the next restart (the user can restart at once).
// - macOS (not code-signed, so macOS refuses in-place updates), Windows Portable and Linux .deb:
//   the app checks the latest release and offers to open its download page.
const RELEASES_API = 'https://api.github.com/repos/niricaco/Kubiro/releases/latest';
const RELEASES_PAGE = 'https://github.com/niricaco/Kubiro/releases/latest';
const FIRST_CHECK_MS = 8000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/** Compares two x.y.z versions (a leading "v" and any pre-release suffix are ignored). */
function newerThan(a, b) {
  const parse = (v) => String(v).replace(/^v/, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

function canSelfUpdate(platform, env) {
  if (platform === 'win32') return !env.PORTABLE_EXECUTABLE_DIR;
  if (platform === 'linux') return !!env.APPIMAGE;
  return false;
}

function setupUpdates({ app, dialog, shell, net, getWindow }) {
  const current = app.getVersion();
  let offered = null; // version already offered in this run, asked once only

  const ask = async (opts) => {
    const win = getWindow();
    return win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts);
  };

  if (canSelfUpdate(process.platform, process.env)) {
    let autoUpdater;
    try {
      ({ autoUpdater } = require('electron-updater'));
    } catch (err) {
      console.warn('[updates] electron-updater unavailable', err);
      return;
    }
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('error', (err) => console.warn('[updates]', err && err.message));
    autoUpdater.on('update-downloaded', async (info) => {
      if (offered === info.version) return;
      offered = info.version;
      const { response } = await ask({
        type: 'info',
        buttons: ['Restart now', 'Later'],
        defaultId: 0,
        cancelId: 1,
        title: 'Kubiro update',
        message: `Kubiro ${info.version} is ready to install.`,
        detail: 'Restart now to update, or it will be installed the next time you close Kubiro.',
      });
      if (response === 0) autoUpdater.quitAndInstall();
    });
    const check = () => autoUpdater.checkForUpdates().catch((err) => console.warn('[updates]', err && err.message));
    setTimeout(check, FIRST_CHECK_MS);
    setInterval(check, CHECK_EVERY_MS);
    return;
  }

  const check = async () => {
    try {
      const res = await net.fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } });
      if (!res.ok) return;
      const rel = await res.json();
      const latest = String(rel.tag_name || '').replace(/^v/, '');
      if (!latest || !newerThan(latest, current) || offered === latest) return;
      offered = latest;
      const { response } = await ask({
        type: 'info',
        buttons: ['Download', 'Later'],
        defaultId: 0,
        cancelId: 1,
        title: 'Kubiro update',
        message: `Kubiro ${latest} is available (you have ${current}).`,
        detail: 'Open the download page to get the new version.',
      });
      if (response === 0) shell.openExternal(rel.html_url || RELEASES_PAGE);
    } catch (err) {
      console.warn('[updates]', err && err.message);
    }
  };
  setTimeout(check, FIRST_CHECK_MS);
  setInterval(check, CHECK_EVERY_MS);
}

module.exports = { setupUpdates, newerThan, canSelfUpdate };
