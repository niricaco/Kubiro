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

function setupUpdates({ app, dialog, shell, net, getWindow, updater = null, selfUpdate = canSelfUpdate(process.platform, process.env), env = process.env }) {
  if (updatesDisabled(env)) return;
  const current = app.getVersion();
  let offered = null; // version already offered in this run, asked once only
  const choiceFile = path.join(app.getPath('userData'), 'update-choice.json');
  // buttons after the main action and "Later": index 2 = remind in a week, 3 = skip this version
  const answerOf = (response) => (response === 2 ? 'week' : response === 3 ? 'skip' : response === 0 ? 'now' : 'later');

  const ask = async (opts) => {
    const win = getWindow();
    return win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts);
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
    autoUpdater.on('update-downloaded', async (info) => {
      if (offered === info.version) return;
      offered = info.version;
      if (!shouldOffer(info.version, readChoice(choiceFile), Date.now())) {
        autoUpdater.autoInstallOnAppQuit = false; // the user put this update off: closing the app must not install it
        return;
      }
      const { response } = await ask({
        type: 'info',
        buttons: ['Restart now', 'Later', 'Remind me in a week', 'Skip this version'],
        defaultId: 0,
        cancelId: 1,
        title: 'Kubiro update',
        message: `Kubiro ${info.version} is ready to install.`,
        detail: 'Restart now to update (Kubiro opens again by itself), or it will be installed the next time you close Kubiro.',
      });
      const answer = answerOf(response);
      writeChoice(choiceFile, choiceAfter(answer, info.version, Date.now()));
      if (answer === 'week' || answer === 'skip') autoUpdater.autoInstallOnAppQuit = false;
      // silent: the installer asks nothing again (same install mode and folder as before); then Kubiro starts again
      if (answer === 'now') autoUpdater.quitAndInstall(true, true);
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
      if (!shouldOffer(latest, readChoice(choiceFile), Date.now())) return;
      const { response } = await ask({
        type: 'info',
        buttons: ['Download', 'Later', 'Remind me in a week', 'Skip this version'],
        defaultId: 0,
        cancelId: 1,
        title: 'Kubiro update',
        message: `Kubiro ${latest} is available (you have ${current}).`,
        detail: 'Open the download page to get the new version.',
      });
      writeChoice(choiceFile, choiceAfter(answerOf(response), latest, Date.now()));
      if (response === 0) shell.openExternal(rel.html_url || RELEASES_PAGE);
    } catch (err) {
      console.warn('[updates]', err && err.message);
    }
  };
  setTimeout(check, FIRST_CHECK_MS);
  setInterval(check, CHECK_EVERY_MS);
}

module.exports = { setupUpdates, updatesDisabled, newerThan, canSelfUpdate, shouldOffer, choiceAfter, readChoice, writeChoice, REMIND_AFTER_MS };
