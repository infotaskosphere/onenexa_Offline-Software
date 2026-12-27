'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { create, newer, notesText } = require('../src/main/updates');

const NOTES = '<h2>OneNexa 1.5.3</h2><h3>New in 1.5.3</h3><ul><li><strong>Updates itself:</strong> no uninstalling.</li><li>Faster sync.</li></ul><h3>Installing</h3><ul><li>Windows: ...</li></ul>';

test('versions compare as numbers and the notes read as short lines', () => {
  assert.equal(newer('1.5.10', '1.5.9'), true);
  assert.equal(newer('v1.5.2', '1.5.2'), false);
  assert.equal(newer('1.4.9', '1.5.0'), false);
  assert.deepEqual(notesText(NOTES), ['• Updates itself: no uninstalling.', '• Faster sync.']);
});

function fakeUpdater(version) {
  const u = { calls: [], on() {}, checkForUpdates: async () => ({ updateInfo: { version, releaseNotes: NOTES } }),
    downloadUpdate: async () => { u.calls.push('download'); }, quitAndInstall: (...a) => { u.calls.push(['install', ...a]); } };
  return u;
}

test('Windows: Download and Install downloads in the background, then restarts on yes', async () => {
  const u = fakeUpdater('1.5.3');
  const asked = [];
  const answers = ['install', 'restart'];
  const up = create({ current: '1.5.2', platform: 'win32', updater: u, ask: async (i) => { asked.push(i.stage); return answers.shift(); }, logger: { warn() {} } });
  assert.equal(await up.onSignIn(), 'installed');
  assert.deepEqual(asked, ['available', 'ready']);
  assert.deepEqual(u.calls, ['download', ['install', true, true]]);
  assert.equal(u.autoDownload, false);
});

test('Later: not asked again until the next sign-in; nothing asked when up to date', async () => {
  const u = fakeUpdater('1.5.3');
  let asks = 0;
  const up = create({ current: '1.5.2', platform: 'win32', updater: u, ask: async () => { asks += 1; return 'later'; }, logger: { warn() {} } });
  assert.equal(await up.onSignIn(), 'later');
  assert.equal(await up.onSignIn(), 'skip');
  up.onSignOut();
  assert.equal(await up.onSignIn(), 'later');
  assert.equal(asks, 2);
  assert.deepEqual(u.calls, []);
  const same = create({ current: '1.5.3', platform: 'win32', updater: fakeUpdater('1.5.3'), ask: async () => { throw new Error('asked'); } });
  assert.equal(await same.onSignIn(), 'none');
});

test('Later lasts four hours: someone who stays signed in is asked again', async () => {
  let clock = 0;
  let asks = 0;
  const up = create({ current: '1.5.2', platform: 'win32', updater: fakeUpdater('1.5.3'), now: () => clock, ask: async () => { asks += 1; return 'later'; }, logger: { warn() {} } });
  await up.onSignIn();
  clock = 3 * 60 * 60 * 1000;
  assert.equal(await up.onSignIn(), 'skip');
  clock = 4 * 60 * 60 * 1000 + 1;
  assert.equal(await up.onSignIn(), 'later');
  assert.equal(asks, 2);
});

test('Mac: the button downloads the new version from the release', async () => {
  const opened = [];
  const up = create({ current: '1.5.2', platform: 'darwin', ask: async (i) => (i.stage === 'mac' ? 'download' : 'later'), openUrl: (x) => opened.push(x),
    latestRelease: async () => ({ tag_name: 'v1.5.3', body: NOTES, assets: [{ name: 'OneNexa-mac.dmg', browser_download_url: 'https://example.test/OneNexa-mac.dmg' }] }) });
  assert.equal(await up.onSignIn(), 'download');
  assert.deepEqual(opened, ['https://example.test/OneNexa-mac.dmg']);
});

test('a release named by date takes the app version from its notes', () => {
  const { releaseVersion } = require('../src/main/updates');
  assert.equal(releaseVersion({ tag_name: 'V1.5.08_2026', body: 'Version 1.5.12\n\n- Faster lists' }), '1.5.12');
  assert.equal(releaseVersion({ tag_name: 'v1.5.3', body: 'New in this version\n- x' }), '1.5.3');
});

test('the web page can start the update, even after Later', async () => {
  let asks = 0;
  const up = create({ current: '1.5.2', platform: 'win32', updater: fakeUpdater('1.5.3'), ask: async () => { asks += 1; return 'later'; }, logger: { warn() {} } });
  await up.onSignIn();
  assert.equal(await up.onSignIn(), 'skip');
  assert.equal(await up.checkNow(), 'later');
  assert.equal(asks, 2);
});
