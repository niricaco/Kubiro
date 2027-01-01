const { app, BrowserWindow, shell, net, ipcMain, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { setupUpdates } = require('./updates.cjs');
const { filesFromArgv, OPEN_EXTENSIONS } = require('./openFiles.cjs');
const { loadState, saveState } = require('./windowState.cjs');
const { isAppUrl } = require('./navigation.cjs');
const { resolveDropPaths } = require('./shortcuts.cjs');
const { setupPermissions } = require('./permissions.cjs');
const { parseLnk, parseUrlShortcut } = require('../src/utils/shortcuts.ts');

app.commandLine.appendSwitch('ignore-gpu-blocklist');

// The bundled main file lives in build/electron/, the sources in electron/.
const ROOT = path.join(__dirname, '..', '..');

// Files the OS asked us to open (double-click on a model, "Open with", drag onto the icon). They wait here until the
// app window has started listening, then go to it as { name, data }.
let pendingFiles = [];
let rendererReady = false;
let mainWindow = null;

async function deliverFiles(paths) {
  const files = [];
  for (const p of paths) {
    try {
      files.push({ name: path.basename(p), data: new Uint8Array(await fs.promises.readFile(p)) });
    } catch (err) {
      console.warn('[open-file] could not read', p, err && err.message);
    }
  }
  if (files.length && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('open-files', files);
}

function openPaths(paths) {
  if (paths.length === 0) return;
  if (rendererReady) void deliverFiles(paths);
  else pendingFiles.push(...paths);
}

// one running Kubiro: a second start (e.g. another double-click) hands its files to the first
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on('second-instance', (_event, argv) => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
  openPaths(filesFromArgv(argv.slice(1)));
});
// macOS delivers files through this event, also before the app is ready
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (OPEN_EXTENSIONS.includes(path.extname(filePath).slice(1).toLowerCase())) openPaths([filePath]);
});
ipcMain.on('renderer-ready', () => {
  rendererReady = true;
  const paths = pendingFiles;
  pendingFiles = [];
  void deliverFiles(paths);
});

// Where a shortcut points: Windows asks the shell (it also knows shortcuts without a stored path); elsewhere, or when
// that fails, the .lnk file is read directly.
async function readShortcutTarget(p) {
  if (/\.url$/i.test(p)) return parseUrlShortcut(await fs.promises.readFile(p, 'utf8'));
  if (process.platform === 'win32') {
    try {
      const t = shell.readShortcutLink(p).target;
      if (t) return t;
    } catch {
      // fall through to reading the file
    }
  }
  const info = parseLnk(new Uint8Array(await fs.promises.readFile(p)));
  return (info && (info.target || info.relativePath)) || null;
}

// Something was dropped on the window: it sends the paths of the dropped folders and shortcut files; the models the
// shortcuts in them point to come back as { name, data }.
ipcMain.handle('resolve-shortcuts', async (_event, paths) => {
  const list = (Array.isArray(paths) ? paths : []).filter((p) => typeof p === 'string' && path.isAbsolute(p));
  const { files, unresolved } = await resolveDropPaths(list, readShortcutTarget);
  const out = [];
  for (const p of files) {
    try {
      out.push({ name: path.basename(p), data: new Uint8Array(await fs.promises.readFile(p)) });
    } catch (err) {
      unresolved.push({ shortcut: '', target: p, reason: 'missing' });
      console.warn('[shortcut] could not read', p, err && err.message);
    }
  }
  return { files: out, unresolved };
});

function createWindow() {
  const isDev = process.env.ELECTRON_DEV === '1';

  const stateFile = path.join(app.getPath('userData'), 'window-state.json');
  const state = loadState(stateFile, screen.getAllDisplays());
  const win = new BrowserWindow({
    width: state.width,
    height: state.height,
    ...(state.x !== undefined ? { x: state.x, y: state.y } : {}),
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#0F2342',
    title: 'Kubiro',
    icon: path.join(ROOT, 'electron', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  // the page gets only the permissions the app uses (see permissions.cjs); everything else is refused
  setupPermissions(win.webContents.session, { isDev, indexPath: path.join(ROOT, 'dist', 'index.html') });

  // the window only ever shows the app itself: a link that would replace it opens in the system browser instead
  win.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url, { isDev, indexPath: path.join(ROOT, 'dist', 'index.html') })) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    // only web and mail links leave the app (never file:, or another program's custom scheme)
    if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  if (isDev) {
    win.loadURL('http://localhost:3000');
  } else {
    win.loadFile(path.join(ROOT, 'dist', 'index.html'));
  }
  if (state.maximized) win.maximize();
  let saveTimer = null;
  const saveSoon = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveState(stateFile, win), 400);
  };
  win.on('resize', saveSoon);
  win.on('move', saveSoon);
  win.on('close', () => saveState(stateFile, win));
  mainWindow = win;
  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
      rendererReady = false;
    }
  });
  return win;
}

app.whenReady().then(() => {
  if (!gotLock) return;
  pendingFiles.push(...filesFromArgv(process.argv.slice(1)));
  const win = createWindow();
  if (!app.isPackaged) ipcMain.handle('update-state', () => null); // a development run has no updates
  else setupUpdates({ app, ipcMain, shell, net, getWindow: () => BrowserWindow.getAllWindows()[0] || win });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
