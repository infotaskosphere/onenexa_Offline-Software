'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { removeSeparateAgent, uninstallerPath } = require('../src/main/separateAgent');

const REG = `
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{6C2E5C1B-3F7A-4D2E-9B6F-1A7E2D4C8B91}_is1
    UninstallString    REG_SZ    "C:\\Users\\Manthan\\AppData\\Local\\Programs\\Taskosphere Agent\\unins000.exe"
`;

test('the uninstaller is read from the registry entry', () => {
  assert.equal(uninstallerPath(REG), 'C:\\Users\\Manthan\\AppData\\Local\\Programs\\Taskosphere Agent\\unins000.exe');
  assert.equal(uninstallerPath(''), null);
});

test('the separate agent is removed quietly before the built-in one starts; nothing happens without it', async () => {
  const calls = [];
  let running = 2;
  const execFile = async (file, args) => { calls.push([file, args]); return { stdout: file === 'reg' ? REG : '' }; };
  const r = await removeSeparateAgent({ execFile, platform: 'win32', agentAnswers: async () => running-- > 0, wait: async () => {}, logger: { log() {}, warn() {} } });
  assert.equal(r, 'removed');
  assert.deepEqual(calls[1][1], ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART']);
  const none = await removeSeparateAgent({ execFile: async () => { throw new Error('not found'); }, platform: 'win32', agentAnswers: async () => false });
  assert.equal(none, 'none');
  assert.equal(await removeSeparateAgent({ execFile, platform: 'darwin', agentAnswers: async () => false }), 'none');
});
