'use strict';

// The offline page (a file inside the software) gets the offline bridge. OneNexa's own pages get only the header
// buttons (refresh, zoom, sync now, offline copy): five named actions, no data. Other sites get nothing.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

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
    printDocument: (title) => ipcRenderer.invoke('desktop:print-document', String(title || '')),
  });
  // Windows the page opens to write a document into: their print() offers Save as PDF with the document's name
  // (printing.js). Only blank windows; the page's own print() and other windows are left as they are.
  webFrame.executeJavaScript(`(() => {
    const open = window.open.bind(window);
    window.open = (url, ...rest) => {
      const w = open(url, ...rest);
      if (w && (!url || url === 'about:blank')) w.print = () => window.onenexaDesktop.printDocument(w.document.title);
      return w;
    };
  })();`);
}
