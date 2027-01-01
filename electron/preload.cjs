// The only bridge between the app window and the operating system: files the OS asks Kubiro to open, and updates.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('kubiroDesktop', {
  platform: process.platform,
  /** cb gets [{ name, data: Uint8Array }]; files that arrived before the app was ready are delivered at once. */
  onOpenFiles(cb) {
    const handler = (_event, files) => cb(files);
    ipcRenderer.on('open-files', handler);
    ipcRenderer.send('renderer-ready');
    return () => ipcRenderer.removeListener('open-files', handler);
  },
  /** Disk path of a dropped File ('' when it has none). */
  pathForFile(file) {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },
  /** Opens what the Windows shortcuts in the dropped folders / shortcut files (paths) point to. Resolves { files: [{ name, data }], unresolved: [{ shortcut, target, reason }] }. */
  resolveShortcuts(paths) {
    return ipcRenderer.invoke('resolve-shortcuts', paths);
  },
  /** cb gets the update to tell the user about ({ kind: 'install' | 'download', version, current }) or null, now and on every change. */
  onUpdate(cb) {
    const handler = (_event, state) => cb(state);
    ipcRenderer.on('update-state', handler);
    void ipcRenderer.invoke('update-state').then(cb);
    return () => ipcRenderer.removeListener('update-state', handler);
  },
  /** The user's answer to that update: 'now' | 'later' | 'week' | 'skip'. */
  answerUpdate(answer) {
    ipcRenderer.send('update-answer', answer);
  },
});
