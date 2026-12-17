'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  meta: () => ipcRenderer.invoke('meta'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (s) => ipcRenderer.invoke('settings:set', s),
  start: (opts) => ipcRenderer.invoke('collect:start', opts),
  testKey: (k, p) => ipcRenderer.invoke('key:test', k, p),
  stop: () => ipcRenderer.invoke('collect:stop'),
  stats: (f) => ipcRenderer.invoke('stats:get', f),
  prune: (k) => ipcRenderer.invoke('data:prune', k),
  clearData: () => ipcRenderer.invoke('data:clear'),
  summary: () => ipcRenderer.invoke('data:summary'),
  openPortal: () => ipcRenderer.invoke('open:portal'),
  openFolder: () => ipcRenderer.invoke('open:folder'),
  onProgress: (cb) => ipcRenderer.on('collect:progress', (_e, s) => cb(s)),
  onLog: (cb) => ipcRenderer.on('collect:log', (_e, m) => cb(m)),
  openMini: () => ipcRenderer.invoke('mini:open'),
  closeMini: () => ipcRenderer.invoke('mini:close'),
  miniOpacity: (v) => ipcRenderer.invoke('mini:opacity', v),
  itemImgs: () => ipcRenderer.invoke('names:items'),
  champs: () => ipcRenderer.invoke('names:champs'),
  patchInfo: (p) => ipcRenderer.invoke('patch:info', p),
  onWait: (cb) => ipcRenderer.on('collect:wait', (_e, v) => cb(v)),
  onRound: (cb) => ipcRenderer.on('collect:round', (_e, v) => cb(v)),
  onNames: (cb) => ipcRenderer.on('names:ready', (_e, v) => cb(v))
});
