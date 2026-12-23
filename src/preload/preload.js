'use strict';

// The offline page (a file inside the software) gets the offline bridge. OneNexa's own pages get only the header
// buttons (refresh, zoom, sync now, offline copy): five named actions, no data. Other sites get nothing.
const { contextBridge, ipcRenderer } = require('electron');

const ONENEXA = /^(?:[a-z0-9-]+\.)*onenexa\.in$/i;

if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('onenexaOffline', {
    list: (kind) => ipcRenderer.invoke('offline:list', kind),
    change: (op) => ipcRenderer.invoke('offline:change', op),
    status: () => ipcRenderer.invoke('offline:status'),
    conflicts: () => ipcRenderer.invoke('offline:conflicts'),
    clearConflicts: () => ipcRenderer.invoke('offline:clearConflicts'),
    goOnline: () => ipcRenderer.invoke('offline:goOnline'),
    onStatus: (fn) => ipcRenderer.on('offline:status', (_e, s) => fn(s)),
  });
} else if (location.protocol === 'https:' && ONENEXA.test(location.hostname)) {
  contextBridge.exposeInMainWorld('onenexaDesktop', {
    action: (name) => ipcRenderer.invoke('desktop:action', String(name)),
  });
}
