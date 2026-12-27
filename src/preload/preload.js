'use strict';

// The offline page (a file inside the software) gets the offline bridge. OneNexa's own pages get only the header
// buttons (refresh, zoom, sync now, offline copy, update the software): a few named actions, no data. Other sites get nothing.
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
  rememberLogin();
}

// The sign-in page: fill in the remembered e-mail and password, and hand over what is typed when it is sent
// (savedLogin.js keeps it only if "Remember me" is ticked and the sign-in works). The page gets no new function.
function rememberLogin() {
  const fields = (form) => ({
    email: form.querySelector('input[autocomplete="email"]'),
    password: form.querySelector('input[autocomplete="current-password"]'),
    remember: form.querySelector('input[type="checkbox"]'),
  });
  const type = (input, value) => {          // as if typed, so the page's own state follows
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const seen = new WeakSet();
  const fill = async () => {
    if (location.pathname !== '/login') return;
    for (const form of document.querySelectorAll('form')) {
      const f = fields(form);
      if (!f.email || !f.password || seen.has(form)) continue;
      seen.add(form);
      const saved = await ipcRenderer.invoke('login:saved');
      if (!saved || f.email.value || f.password.value) continue;
      type(f.email, saved.email);
      type(f.password, saved.password);
      if (f.remember && !f.remember.checked) f.remember.click();
    }
  };
  addEventListener('DOMContentLoaded', () => {
    new MutationObserver(fill).observe(document.documentElement, { childList: true, subtree: true });
    fill();
  });
  addEventListener('submit', (e) => {
    const f = fields(e.target);
    if (location.pathname === '/login' && f.email && f.password) {
      ipcRenderer.send('login:typed', { email: f.email.value, password: f.password.value, remember: !!(f.remember && f.remember.checked) });
    }
  }, true);
}
