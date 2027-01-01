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
const REMIND_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
const fs = require('fs');
const path = require('path');

// The user's answer to an update offer, kept between runs: { skipVersion?: 'x.y.z', remindAfter?: epoch ms }.
// "Skip this version" stays quiet until a newer version comes; "Remind me in a week" stays quiet about any update
// until then. Neither installs the waiting update when the app closes.
function readChoice(file) {
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf8'));
    return c && typeof c === 'object' ? c : {};
  } catch {
    return {};
  }
}

function writeChoice(file, choice) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(choice));
  } catch (err) {
    console.warn('[updates] could not save the update choice', err && err.message);
  }
}

/** Whether to offer `version` now, given the saved choice. */
function shouldOffer(version, choice, now) {
  if (choice.skipVersion && !newerThan(version, choice.skipVersion)) return false;
  if (typeof choice.remindAfter === 'number' && now < choice.remindAfter) return false;
  return true;
}

/** The saved choice after the user picked a button: 'skip' | 'week' | anything else (clears the choice). */
function choiceAfter(answer, version, now) {
  if (answer === 'skip') return { skipVersion: version };
  if (answer === 'week') return { remindAfter: now + REMIND_AFTER_MS };
  return {};
}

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

/** KUBIRO_NO_UPDATE=1 turns the whole updater off: no check, no download, nothing installed when the app closes (test runs, kiosks). */
function updatesDisabled(env) {
  return !!env && env.KUBIRO_NO_UPDATE === '1';
}

/**
 * Checks for updates and tells the window about one; the window shows a quiet notice (src/components/UpdateNotice.tsx)
 * and sends the user's answer back. Nothing opens over the work by itself.
 *
 * To the window: 'update-state' { kind: 'install' | 'download', version, current } | null (also answers the window's
 * question for the current state, asked when it starts). From the window: 'update-answer' 'now' | 'later' | 'week' | 'skip'.
 */
function setupUpdates({ app, ipcMain, shell, net, getWindow, updater = null, selfUpdate = canSelfUpdate(process.platform, process.env), env = process.env }) {
  let state = null; // the update the window shows now
  ipcMain.handle('update-state', () => state);
  if (updatesDisabled(env)) return;
  const current = app.getVersion();
  let offered = null; // version already offered in this run, shown once only
  const choiceFile = path.join(app.getPath('userData'), 'update-choice.json');

  const setState = (next) => {
    state = next;
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send('update-state', state);
  };
  const onAnswer = (act) => {
    ipcMain.on('update-answer', (_event, answer) => {
      if (!state || !['now', 'later', 'week', 'skip'].includes(answer)) return;
      const { version } = state;
      writeChoice(choiceFile, choiceAfter(answer, version, Date.now()));
      setState(null);
      act(answer);
    });
  };

  if (selfUpdate) {
    let autoUpdater = updater;
    try {
      if (!autoUpdater) ({ autoUpdater } = require('electron-updater'));
    } catch (err) {
      console.warn('[updates] electron-updater unavailable', err);
      return;
    }
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('error', (err) => console.warn('[updates]', err && err.message));
    autoUpdater.on('update-downloaded', (info) => {
      if (offered === info.version) return;
      offered = info.version;
      if (!shouldOffer(info.version, readChoice(choiceFile), Date.now())) {
        autoUpdater.autoInstallOnAppQuit = false; // the user put this update off: closing the app must not install it
        return;
      }
      autoUpdater.autoInstallOnAppQuit = true; // an unanswered notice counts as "Later"
      setState({ kind: 'install', version: info.version, current });
    });
    onAnswer((answer) => {
      if (answer === 'week' || answer === 'skip') autoUpdater.autoInstallOnAppQuit = false;
      // silent: the installer asks nothing again (same install mode and folder as before); then Kubiro starts again
      if (answer === 'now') autoUpdater.quitAndInstall(true, true);
    });
    const check = () => autoUpdater.checkForUpdates().catch((err) => console.warn('[updates]', err && err.message));
    setTimeout(check, FIRST_CHECK_MS);
    setInterval(check, CHECK_EVERY_MS);
    return;
  }

  let page = RELEASES_PAGE;
  onAnswer((answer) => {
    if (answer === 'now') shell.openExternal(page);
  });
  const check = async () => {
    try {
      const res = await net.fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } });
      if (!res.ok) return;
      const rel = await res.json();
      const latest = String(rel.tag_name || '').replace(/^v/, '');
      if (!latest || !newerThan(latest, current) || offered === latest) return;
      offered = latest;
      if (!shouldOffer(latest, readChoice(choiceFile), Date.now())) return;
      page = rel.html_url || RELEASES_PAGE;
      setState({ kind: 'download', version: latest, current });
    } catch (err) {
      console.warn('[updates]', err && err.message);
    }
  };
  setTimeout(check, FIRST_CHECK_MS);
  setInterval(check, CHECK_EVERY_MS);
}

module.exports = { setupUpdates, updatesDisabled, newerThan, canSelfUpdate, shouldOffer, choiceAfter, readChoice, writeChoice, REMIND_AFTER_MS };
