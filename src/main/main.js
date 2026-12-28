'use strict';

/**
 * OneNexa for Windows and Mac.
 *
 * Online: the full OneNexa web app in its own window, so every feature works exactly as on onenexa.in.
 * Offline: this computer's copy of the person's tasks and to-dos, which they can keep working on. Changes sync back to
 * OneNexa (and so to the firm's MongoDB and every other user) as soon as the internet is back.
 *
 * The sign-in is the web app's own: once the person signs in in the window, the software uses the same sign-in to
 * keep the offline copy fresh. Nothing is stored in MongoDB by this program directly.
 */

const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, net, Menu, Tray, nativeImage, shell, dialog, safeStorage, Notification, screen, powerMonitor, session: electronSession } = require('electron');
const { execFile } = require('child_process');
const separateAgent = require('./separateAgent');
const alertsMod = require('./alerts');
const updatesMod = require('./updates');
const startupMod = require('./startup');
const linksMod = require('./links');
const printingMod = require('./printing');
const savedLoginMod = require('./savedLogin');
const storeMod = require('./store');
const syncMod = require('./sync');
const apiMod = require('./api');
const secret = require('./secret');
const agentHostMod = require('./agentHost');

const WEB_URL = process.env.ONENEXA_WEB_URL || 'https://onenexa.in';
// onenexa.in sends people on to www.onenexa.in: both (and any onenexa.in address) are OneNexa's own pages.
const WEB_HOST = new URL(WEB_URL).hostname.replace(/^www\./, '');
function isOneNexa(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (u.hostname === WEB_HOST || u.hostname.endsWith(`.${WEB_HOST}`));
  } catch { return false; }
}
const SYNC_EVERY_MS = 60 * 1000;
const TOKEN_CHECK_MS = 20 * 1000;

let win = null;
let tray = null;
let token = null;
let session = null;          // { userId, store, sync }
let showingOffline = false;
let lastStatus = {};
let agentHost = null;

// The desktop agent, inside the software (asar-unpacked in the installed app, so it can run as its own process).
function startAgent() {
  const dir = path.join(__dirname, '..', '..', 'agent').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  agentHost = agentHostMod.create({
    agentDir: dir, dataDir: path.join(app.getPath('userData'), 'agent'), execPath: process.execPath,
    api: () => (session && token ? session.api : null),
  });
  // The separate Taskosphere Agent from the website, if this computer still has it, makes way for the built-in one.
  separateAgent.removeSeparateAgent({
    execFile: (file, args, opts) => new Promise((resolve, reject) => execFile(file, args, { windowsHide: true, ...opts }, (e, stdout) => (e ? reject(e) : resolve({ stdout })))),
    agentAnswers: async () => { try { return (await net.fetch('http://127.0.0.1:7432/health')).ok; } catch { return false; } },
  }).then((r) => {
    if (r === 'removed') notify('The separate Taskosphere Agent was removed: OneNexa now has the desktop agent built in.');
  }).catch(() => {}).finally(() => {
    agentHost.start().catch((e) => console.warn('[agent] could not start:', e.message));
  });
  const tick = async () => {
    if (!agentHost) return;
    try { await agentHost.connect(); await agentHost.refresh(); } catch { /* next time */ }
    for (const n of agentHost.changes()) notify(n.text);
    updateTray();
  };
  setTimeout(tick, 8000);
  setInterval(tick, 15000);
}

function trayMenu() {
  const a = agentHost ? agentHost.state() : {};
  const dsc = a.dsc || [];
  const office = [];
  if (a.running || a.external) {
    office.push({ label: a.connected ? `This computer: connected${a.user ? ` (${a.user})` : ''}` : 'This computer: connecting…', enabled: false });
    office.push({ label: dsc.length ? `DSCs plugged in: ${dsc.length}` : 'No DSC plugged in', enabled: false });
    for (const c of dsc.slice(0, 5)) office.push({ label: `   ${agentHostMod.certName(c)}`, enabled: false });
    office.push({ label: a.folder ? `Depot folder: ${a.folder}` : 'Depot folder: not shared', enabled: false });
    office.push({ type: 'separator' });
  }
  return Menu.buildFromTemplate([
    { label: 'Open OneNexa', click: () => reopen() },
    { label: 'Sync now', click: () => syncNow({ all: true }) },
    { type: 'separator' },
    ...office,
    { label: 'Quit', click: () => { app.isQuitting = true; app.quit(); } },
  ]);
}

function updateTray() {
  if (!tray) return;
  try { tray.setContextMenu(trayMenu()); } catch { /* ignore */ }
  const a = agentHost ? agentHost.state() : {};
  const waiting = session ? session.sync.status().waiting : 0;
  const dsc = (a.dsc || []).map((c) => c.holder_name).filter(Boolean);
  const lines = ['OneNexa'];
  if (waiting) lines.push(`${waiting} change(s) waiting to sync`);
  if (dsc.length) lines.push(`DSC plugged in: ${dsc.join(', ')}`);
  if (a.running || a.external) lines.push(a.connected ? 'Desktop agent: connected' : 'Desktop agent: connecting…');
  tray.setToolTip(lines.join('\n').slice(0, 127));
}

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', (_e, argv) => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  if (!openReturnLink((argv || []).find((a) => String(a).startsWith('onenexa://')))) reopen();
});
// The browser hands back here after connecting Google / Microsoft (Windows: a second start; Mac: open-url).
app.setAsDefaultProtocolClient('onenexa');
app.on('open-url', (e, url) => { e.preventDefault(); openReturnLink(url); });
function openReturnLink(url) {
  const next = linksMod.returnPath(url);
  if (!next || !win) return false;
  awaitingExternalSignIn = false;           // this load shows the result: no second reload on focus
  closedToTray = false;
  showingOffline = false;
  win.loadURL(`${WEB_URL}${next}`);
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  return true;
}

const keep = secret.create({ safeStorage, dir: () => app.getPath('userData') });

function online() { try { return net.isOnline(); } catch { return true; } }

async function whoIs(newToken) {
  const fromToken = apiMod.userFromToken(newToken);
  if (fromToken) return fromToken;
  try {
    const me = await apiMod.create({ getToken: () => newToken }).get('/auth/me');
    return me && me.id ? String(me.id) : null;
  } catch { return null; }
}

async function openSession(newToken, knownUserId) {
  const userId = knownUserId || await whoIs(newToken);
  if (!userId) return;
  token = newToken;
  keep.save('token', newToken);
  if (session && session.userId === userId) return;
  const store = storeMod.create(path.join(app.getPath('userData'), 'offline', userId.replace(/[^\w.-]/g, '_')));
  const api = apiMod.create({ getToken: () => token, onUnauthorized: () => { token = null; keep.remove('token'); } });
  const someoneElse = session && session.userId !== userId;
  session = { userId, store, api, sync: syncMod.create({ store, api }) };
  if (someoneElse && alerts) alerts.reset();
  keep.save('user', userId);
  syncSoon();
}

// The web app keeps its sign-in in sessionStorage or localStorage under "token".
async function readWebToken() {
  if (!win || showingOffline) return;
  try {
    const t = await win.webContents.executeJavaScript(
      "(function(){try{return sessionStorage.getItem('token')||localStorage.getItem('token')||''}catch(e){return ''}})()", true);
    // Signed in and past the sign-in page: the e-mail and password just typed were right.
    if (t && new URL(win.webContents.getURL()).pathname !== '/login') savedLogin().signedIn();
    // Signed in on the page (also a remembered sign-in when OneNexa starts): look for an update.
    if (t && !webSignedIn) { webSignedIn = true; if (updates) setTimeout(() => updates.onSignIn(), 4000); }
    if (!t && webSignedIn) { webSignedIn = false; if (updates) updates.onSignOut(); }
    if (t && t !== token) {
      await openSession(t);
      // "Remember me" keeps the sign-in in the page's storage: write it to disk now, not only when the app closes,
      // so it is still there after the computer is switched off.
      try { await electronSession.defaultSession.flushStorageData(); } catch { /* ignore */ }
    }
  } catch { /* page still loading */ }
}

let syncTimer = null;
function syncSoon(delay = 1500) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, delay);
}
async function syncNow(opts) {
  if (!session || !token || !online()) return report();
  try {
    lastStatus = { ...(await session.sync.syncNow(opts)), ok: true, at: new Date().toISOString() };
    if (lastStatus.sent) notify(`${lastStatus.sent} offline change${lastStatus.sent === 1 ? '' : 's'} sent to OneNexa.`);
  } catch (e) {
    lastStatus = { ok: false, error: e.message, at: new Date().toISOString(), ...session.sync.status() };
  }
  report();
}
function report() {
  const s = session ? { ...session.sync.status(), ...lastStatus } : { signedIn: false };
  if (win && showingOffline) win.webContents.send('offline:status', { ...s, online: online() });
  updateTray();
}
function notify(body) { try { if (Notification.isSupported()) new Notification({ title: 'OneNexa', body }).show(); } catch { /* ignore */ } }

function showOffline() {
  if (showingOffline || !win) return;
  showingOffline = true;
  win.loadFile(path.join(__dirname, '..', 'renderer', 'offline.html'));
}
// Closing the window keeps OneNexa running in the tray (sync, pop-ups, the desktop agent). Opening it again starts
// fresh at the Taskosphere dashboard, not on the page it was closed on: the sign-in page sends a signed-in person to
// their dashboard (Taskosphere for those who have it).
let closedToTray = false;
function reopen() {
  if (!win) return;
  if (closedToTray) {
    closedToTray = false;
    if (showingOffline) showOffline(); else showOnline();
  }
  win.show();
  win.focus();
}

function showOnline() {
  if (!win) return;
  showingOffline = false;
  // The sign-in page, not the website's home page. Someone already signed in ("Remember me") goes straight on to
  // their dashboard from there.
  win.loadURL(`${WEB_URL}/login`);
}


// Sign-in pages of Google and Microsoft (connecting Gmail or Outlook, signing in with Google) do not allow sign-in
// inside an app's window. They open in the person's normal browser instead, as Claude and other desktop apps do;
// when the person comes back to OneNexa, the page reloads to show the account as connected.
const EXTERNAL_SIGN_IN = /^https:\/\/(accounts\.google\.com|login\.microsoftonline\.com|login\.live\.com)\//i;
let awaitingExternalSignIn = false;
function openSignInOutside(url) {
  awaitingExternalSignIn = true;
  shell.openExternal(url);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 980, minHeight: 640, title: 'OneNexa', show: false, backgroundColor: '#ffffff',
    // The web app's own look, nothing added: the File / Edit / View menu stays hidden (Alt shows it; shortcuts work).
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'renderer', 'onenexa-icon.png'),
    webPreferences: { preload: path.join(__dirname, '..', 'preload', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // Started with Windows / at Mac login: stay in the tray (the agent and sync run); opened by hand: show the window.
  const hidden = process.argv.includes('--hidden') || (app.getLoginItemSettings().wasOpenedAtLogin === true);
  win.once('ready-to-show', () => { if (!hidden) win.show(); });
  // Links to other sites open in the normal browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (EXTERNAL_SIGN_IN.test(url)) { openSignInOutside(url); return { action: 'deny' }; }
    const where = linksMod.destination(url, isOneNexa);
    // plugins: the built-in PDF viewer, for documents the page opens to be read or printed.
    if (where === 'window') return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { plugins: true } } };
    if (where === 'outside') shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('did-create-window', (child) => {
    documentWindows.add(child);
    child.on('closed', () => documentWindows.delete(child));
  });
  win.webContents.on('did-fail-load', (_e, code, _desc, url, isMain) => {
    if (isMain && isOneNexa(String(url)) && code !== -3) showOffline();   // -3: a cancelled load
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (EXTERNAL_SIGN_IN.test(url)) { e.preventDefault(); openSignInOutside(url); }
  });
  win.on('focus', () => {
    if (awaitingExternalSignIn && !showingOffline) { awaitingExternalSignIn = false; win.webContents.reload(); }
  });
  win.webContents.on('did-finish-load', () => {
    if (!showingOffline) {
      readWebToken();
    } else report();
  });
  win.on('close', (e) => {                       // closing keeps it in the tray, so sync goes on
    if (!app.isQuitting && process.platform === 'win32') { e.preventDefault(); win.hide(); closedToTray = true; }
  });
  if (online()) showOnline(); else showOffline();
}

// ── Corner pop-ups: a new task for you, a reminder due (with OneNexa's own sound) ──
const POPUP_W = 380, POPUP_H = 118, POPUP_GAP = 10, POPUP_MAX = 3;
const popups = [];
let lastSoundAt = 0;
let alerts = null;

function placePopups() {
  const area = screen.getPrimaryDisplay().workArea;
  popups.forEach((p, i) => {
    if (p.isDestroyed()) return;
    p.setPosition(area.x + area.width - POPUP_W - 16, area.y + area.height - (POPUP_H + POPUP_GAP) * (i + 1) - 6);
  });
}

function closePopup(p) {
  const i = popups.indexOf(p);
  if (i >= 0) popups.splice(i, 1);
  if (!p.isDestroyed()) p.destroy();
  placePopups();
}

function showAlert(a) {
  while (popups.length >= POPUP_MAX) closePopup(popups[popups.length - 1]);
  const sound = Date.now() - lastSoundAt > 1500;          // several at once: one sound
  if (sound) lastSoundAt = Date.now();
  const p = new BrowserWindow({
    width: POPUP_W, height: POPUP_H, frame: false, resizable: false, movable: false, minimizable: false,
    maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, focusable: false, show: false,
    transparent: true, backgroundColor: '#00000000', hasShadow: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, autoplayPolicy: 'no-user-gesture-required' },
  });
  p.setAlwaysOnTop(true, 'screen-saver');
  popups.unshift(p);
  placePopups();
  const data = encodeURIComponent(JSON.stringify({ kind: a.kind, title: a.title, text: a.text, sound }));
  p.loadFile(path.join(__dirname, '..', 'renderer', 'alert.html'), { hash: data });
  p.once('ready-to-show', () => p.showInactive());
  p.webContents.on('will-navigate', (e, url) => {
    e.preventDefault();
    if (url === 'onenexa-alert://open') {
      closedToTray = false; win.show(); win.focus();
      if (!showingOffline && a.link) win.loadURL(`${WEB_URL}${a.link}`);
    }
    closePopup(p);
  });
  setTimeout(() => closePopup(p), a.kind === 'reminder' ? 30000 : 12000);
  if (win && !win.isFocused()) { try { win.flashFrame(true); } catch { /* ignore */ } }
}

// ── Updates: offered after sign-in, installed over the old version (updates.js) ──
const RELEASES_API = 'https://api.github.com/repos/infotaskosphere/onenexa_Offline-Software/releases/latest';
let updates = null;
let webSignedIn = false;

function askUpdate(info) {
  return new Promise((resolve) => {
    const p = new BrowserWindow({
      parent: win && win.isVisible() ? win : undefined, modal: !!(win && win.isVisible()),
      width: 480, height: info.stage === 'ready' ? 250 : 420, frame: false, resizable: false, minimizable: false,
      maximizable: false, fullscreenable: false, show: false, backgroundColor: '#ffffff',
      // Square corners like OneNexa's own pop-ups; the system draws the shadow.
      roundedCorners: false, hasShadow: true, alwaysOnTop: !(win && win.isVisible()), skipTaskbar: !!(win && win.isVisible()),
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    let done = false;
    const finish = (choice) => { if (done) return; done = true; if (!p.isDestroyed()) p.destroy(); resolve(choice); };
    p.loadFile(path.join(__dirname, '..', 'renderer', 'update.html'), { hash: encodeURIComponent(JSON.stringify(info)) });
    p.once('ready-to-show', () => p.show());
    p.webContents.on('will-navigate', (e, url) => {
      e.preventDefault();
      const m = /^onenexa-update:\/\/(\w+)/.exec(url);
      finish(m ? m[1] : 'later');
    });
    p.on('closed', () => finish('later'));
  });
}

function startUpdates() {
  let autoUpdater = null;
  if (process.platform === 'win32' && app.isPackaged) {
    try { ({ autoUpdater } = require('electron-updater')); } catch (e) { console.warn('[update] updater missing:', e.message); }
  }
  updates = updatesMod.create({
    current: app.getVersion(),
    platform: process.platform,
    updater: autoUpdater,
    latestRelease: async () => {
      if (!app.isPackaged) return null;
      const r = await net.fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } });
      return r.ok ? r.json() : null;
    },
    ask: askUpdate,
    progress: (f) => { try { if (win) win.setProgressBar(f); } catch { /* ignore */ } },
    openUrl: (u) => shell.openExternal(u),
    notify,
  });
}

function startAlerts() {
  alerts = alertsMod.create({
    api: () => (session && token ? session.api : null),
    show: showAlert,
    load: () => keep.load('alerts_since'),
    save: (v) => (v ? keep.save('alerts_since', v) : keep.remove('alerts_since')),
    resting: () => powerMonitor.getSystemIdleTime() > 5 * 60,
  });
  alerts.start();
}

function createTray() {
  try {
    // From src/renderer: the build/ folder is not packed into the installed app, which left the tray icon blank.
    const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'renderer', 'onenexa-icon.png')).resize({ width: 16, height: 16 });
    tray = new Tray(icon);
    tray.setContextMenu(trayMenu());
    tray.on('click', () => reopen());
  } catch { tray = null; }
}

// ── The offline page asks for its data through these ──
ipcMain.handle("offline:list", (_e, kind) => (session && storeMod.KINDS.includes(kind) ? session.store.list(kind).map((r) => ({ ...r.data, _dirty: !!r.dirty })) : []));
ipcMain.handle('offline:change', (_e, op) => {
  if (!session) throw new Error('Sign in to OneNexa once while online, so this computer has your copy.');
  const r = session.sync.change(op);
  syncSoon();
  return r ? r.data : null;
});
ipcMain.handle('offline:status', () => ({ ...(session ? { ...session.sync.status(), ...lastStatus, signedIn: true } : { signedIn: false }), online: online() }));
ipcMain.handle('offline:conflicts', () => (session ? session.store.conflicts() : []));
ipcMain.handle('offline:clearConflicts', () => { if (session) session.store.setConflicts([]); return true; });
// "Remember me": only OneNexa's own sign-in page may ask or tell (savedLogin.js).
let loginStore = null;
function savedLogin() {
  if (!loginStore) loginStore = savedLoginMod.create({ file: path.join(app.getPath('userData'), 'login.bin'), safeStorage });
  return loginStore;
}
function fromSignInPage(e) {
  const url = e.senderFrame ? e.senderFrame.url : '';
  return !!win && e.sender === win.webContents && isOneNexa(url) && new URL(url).pathname === '/login';
}
ipcMain.handle('login:saved', (e) => (fromSignInPage(e) ? savedLogin().read() : null));
ipcMain.on('login:typed', (e, login) => { if (fromSignInPage(e)) savedLogin().typed(login); });

// Print or download of a document the page opened in its own window (printing.js).
const documentWindows = new Set();
const printDocument = printingMod.create({
  dialog, folder: () => app.getPath('downloads'), write: (file, data) => fs.writeFileSync(file, data), notify: (text) => notify(text),
});
ipcMain.handle('desktop:print-document', async (e, title) => {
  if (!win || e.sender !== win.webContents || !isOneNexa(e.senderFrame ? e.senderFrame.url : '')) return null;
  const open = [...documentWindows].filter((w) => !w.isDestroyed()).reverse();     // newest first
  const target = open.find((w) => w.webContents.getTitle() === title) || open[0];
  return printDocument(target, String(title || '').slice(0, 200));
});

// The header buttons on OneNexa's pages inside this window (preload.js): refresh, zoom, sync now, offline copy.
ipcMain.handle('desktop:action', async (e, name) => {
  if (!win || e.sender !== win.webContents || !isOneNexa(e.senderFrame ? e.senderFrame.url : '')) return null;
  const wc = win.webContents;
  if (name === 'reload') { wc.reload(); return true; }
  if (name === 'zoomIn') { wc.setZoomLevel(Math.min(3, wc.getZoomLevel() + 0.5)); return wc.getZoomLevel(); }
  if (name === 'zoomOut') { wc.setZoomLevel(Math.max(-3, wc.getZoomLevel() - 0.5)); return wc.getZoomLevel(); }
  if (name === 'sync') {
    await syncNow();
    const st = session ? session.sync.status() : {};
    return { online: online(), waiting: st.waiting || 0, conflicts: st.conflicts || 0 };
  }
  if (name === 'offline') { showOffline(); return true; }
  if (name === 'update') return updates ? updates.checkNow() : 'none';      // "Update software" on the web page's notice
  return null;
});
ipcMain.handle('offline:goOnline', () => { if (online()) showOnline(); return online(); });

app.whenReady().then(() => {
  // Start with the computer, so the desktop agent can report when it was turned on and DSCs are read straight away.
  // The setup wizard's "Start OneNexa when Windows starts" box is respected.
  if (app.isPackaged) {
    startupMod.startWithComputer({ execFile: (file, args) => new Promise((resolve, reject) => execFile(file, args, { windowsHide: true }, (e, stdout) => (e ? reject(e) : resolve({ stdout })))) })
      .then((openAtLogin) => app.setLoginItemSettings({ openAtLogin, args: ['--hidden'] }))
      .catch(() => { /* not allowed here */ });
  }
  // Offline at start: open the last person's copy with the saved sign-in; OneNexa checks it at the next sync.
  const saved = keep.load('token');
  if (saved) openSession(saved, keep.load('user'));
  createWindow();
  createTray();
  startAgent();
  startAlerts();
  startUpdates();
  // a release published while the person stays signed in is offered too
  setInterval(() => { if (updates && webSignedIn) updates.onSignIn(); }, 60 * 60 * 1000);
  setInterval(readWebToken, TOKEN_CHECK_MS);
  setInterval(syncNow, SYNC_EVERY_MS);
  // Back online while the offline page is open: send the changes, then return to the full web app.
  let wasOnline = online();
  setInterval(async () => {
    const now = online();
    if (now && !wasOnline) { await syncNow(); if (showingOffline) showOnline(); }
    if (!now && wasOnline && !showingOffline) showOffline();
    wasOnline = now;
    if (showingOffline) report();
  }, 5000);
});

app.on('before-quit', () => {
  app.isQuitting = true;
  try { electronSession.defaultSession.flushStorageData(); } catch { /* ignore */ }
  if (agentHost) agentHost.stop();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (win) reopen(); else createWindow(); });
