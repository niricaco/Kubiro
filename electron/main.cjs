const { app, BrowserWindow, shell, dialog, net } = require('electron');
const path = require('path');
const { setupUpdates } = require('./updates.cjs');

app.commandLine.appendSwitch('ignore-gpu-blocklist');

// The bundled main file lives in build/electron/, the sources in electron/.
const ROOT = path.join(__dirname, '..', '..');

function createWindow() {
  const isDev = process.env.ELECTRON_DEV === '1';

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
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
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  if (isDev) {
    win.loadURL('http://localhost:3000');
  } else {
    win.loadFile(path.join(ROOT, 'dist', 'index.html'));
  }
  return win;
}

app.whenReady().then(() => {
  const win = createWindow();
  if (app.isPackaged) setupUpdates({ app, dialog, shell, net, getWindow: () => BrowserWindow.getAllWindows()[0] || win });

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
