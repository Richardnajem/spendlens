const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('spendlens', {
  isDesktop: true,
  platform: process.platform,
  fetchSheet: (url) => ipcRenderer.invoke('sheet:fetch', url),
});
