'use strict';

/**
 * Updating OneNexa without uninstalling it.
 *
 * After the person signs in, OneNexa looks for a newer release. If there is one it asks, in its own pop-up:
 * "A new OneNexa software update is released" with the version and what's new, and two buttons:
 *   - Download and Install: downloads in the background (progress on the taskbar), then asks to restart. The new
 *     version installs over the old one; settings, sign-in and the offline copy stay.
 *   - Later: nothing now; the pop-up comes back after four hours, or at the next sign-in.
 *
 * It also looks every few hours while the person stays signed in, so a new release is offered without signing out.
 *
 * Windows updates itself (electron-updater with the release's latest.yml). A Mac app can only replace itself when it
 * is signed by Apple, which OneNexa is not yet: there the button downloads the new version to open by hand.
 *
 * Kept free of Electron (the updater, pop-ups and helpers are passed in) so it is tested with `npm test`.
 */

/** "1.5.10" > "1.5.9"; a leading "v" is ignored. */
function newer(a, b) {
  const p = (v) => String(v || '').replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map((x) => parseInt(x, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i += 1) { if (x[i] !== y[i]) return x[i] > y[i]; }
  return false;
}

/**
 * The app version a release carries. A release may be named by date (tag V1.5.08_2026), so its notes then say
 * "Version 1.5.12"; otherwise the tag is the version.
 */
function releaseVersion(rel) {
  const said = /^\W*version:?\s+(\d+\.\d+\.\d+)\b/im.exec(String(rel.body || ''));
  return said ? said[1] : String(rel.tag_name || '').replace(/^v/i, '');
}

/** What's new, as short plain lines, from GitHub's release notes (HTML or Markdown). */
function notesText(notes, maxLines = 8) {
  let s = Array.isArray(notes) ? notes.map((n) => (n && n.note) || '').join('\n') : String(notes || '');
  s = s.replace(/<\/(p|li|h\d|div)>|<br\s*\/?>/gi, '\n').replace(/<li[^>]*>/gi, '• ').replace(/<[^>]+>/g, '');
  s = s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');
  s = s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/^\s*[-*]\s+/gm, '• ').replace(/^#+\s*/gm, '');
  const lines = s.split('\n').map((l) => l.trim()).filter(Boolean);
  // the "New in …" section's points, up to the next heading; else the first points of the notes
  const start = lines.findIndex((l) => /^new in /i.test(l));
  const from = start >= 0 ? lines.slice(start + 1) : lines.slice(lines.findIndex((l) => l.startsWith('•')));
  const pick = [];
  for (const l of from) {
    if (!l.startsWith('•')) { if (pick.length) break; continue; }
    pick.push(l);
  }
  return (pick.length ? pick : lines).slice(0, maxLines);
}

/**
 * @param {object} o
 * @param {string} o.current              this app's version
 * @param {string} o.platform             process.platform
 * @param {object} [o.updater]            electron-updater's autoUpdater (Windows)
 * @param {() => Promise<object|null>} o.latestRelease   GitHub's latest release ({tag_name, body, assets}) (Mac)
 * @param {(info: object) => Promise<string>} o.ask      shows the pop-up; resolves to the button chosen
 * @param {(fraction: number) => void} [o.progress]     taskbar progress, -1 to clear
 * @param {(url: string) => void} [o.openUrl]
 * @param {(text: string) => void} [o.notify]
 */
const LATER_MS = 4 * 60 * 60 * 1000;

function create({ now = Date.now, current, platform, updater, latestRelease, ask, progress = () => {}, openUrl = () => {}, notify = () => {}, logger = console }) {
  let laterFor = null;          // version put off with Later
  let laterUntil = 0;
  let busy = false;
  let downloading = false;
  let readyVersion = null;

  async function offer(version, notes, kind) {
    if (busy || downloading || (version === laterFor && now() < laterUntil) || version === readyVersion) return 'skip';
    busy = true;
    try {
      const choice = await ask({ stage: kind, version, current, notes: notesText(notes) });
      if (choice !== 'install' && choice !== 'download') { laterFor = version; laterUntil = now() + LATER_MS; return 'later'; }
      return choice;
    } finally { busy = false; }
  }

  async function checkWindows() {
    const res = await updater.checkForUpdates();
    const info = res && res.updateInfo;
    if (!info || !newer(info.version, current)) return 'none';
    const choice = await offer(info.version, info.releaseNotes, 'available');
    if (choice !== 'install') return choice;
    downloading = true;
    notify(`Downloading OneNexa ${info.version} in the background…`);
    try {
      await updater.downloadUpdate();
    } catch (e) {
      downloading = false;
      progress(-1);
      notify('The OneNexa software update could not be downloaded. It will be offered again at the next sign-in.');
      throw e;
    }
    downloading = false;
    progress(-1);
    readyVersion = info.version;
    const again = await ask({ stage: 'ready', version: info.version, current, notes: [] });
    if (again === 'restart') updater.quitAndInstall(true, true);
    else notify(`OneNexa ${info.version} will be installed when you close OneNexa.`);
    return 'installed';
  }

  async function checkMac() {
    const rel = await latestRelease();
    const version = rel ? releaseVersion(rel) : '';
    if (!rel || !newer(version, current)) return 'none';
    const choice = await offer(version, rel.body, 'mac');
    if (choice !== 'download') return choice;
    const dmg = (rel.assets || []).find((a) => /\.dmg$/i.test(a.name || ''));
    openUrl(dmg ? dmg.browser_download_url : rel.html_url);
    return 'download';
  }

  /** The person signed in, or a few hours have passed: look for an update. */
  async function onSignIn() {
    try {
      if (platform === 'win32' && updater) return await checkWindows();
      if (platform === 'darwin') return await checkMac();
      return 'none';
    } catch (e) {
      logger.warn('[update] ' + (e && e.message));
      return 'error';
    }
  }

  /** The person asked to update (the web page's button): check now, even if they said "Later" before. */
  function checkNow() { laterFor = null; return onSignIn(); }

  /** Signed out: "Later" lasts until the next sign-in. */
  function onSignOut() { laterFor = null; }

  if (updater) {
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = true;
    if (typeof updater.on === 'function') {
      updater.on('download-progress', (p) => progress(Math.max(0, Math.min(1, (p && p.percent ? p.percent : 0) / 100))));
    }
  }

  return { onSignIn, onSignOut, checkNow };
}

module.exports = { releaseVersion, create, newer, notesText };
