// The only bridge between the app window and the operating system: files the OS asks Kubiro to open.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kubiroDesktop', {
  platform: process.platform,
  /** cb gets [{ name, data: Uint8Array }]; files that arrived before the app was ready are delivered at once. */
  onOpenFiles(cb) {
    const handler = (_event, files) => cb(files);
    ipcRenderer.on('open-files', handler);
    ipcRenderer.send('renderer-ready');
    return () => ipcRenderer.removeListener('open-files', handler);
  },
});
