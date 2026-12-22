'use strict';

// Only the offline page (a file inside the software) gets this bridge; onenexa.in pages do not.
const { contextBridge, ipcRenderer } = require('electron');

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
}
