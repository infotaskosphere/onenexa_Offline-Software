'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startWithComputer } = require('../src/main/startup');

const reg = (value) => async () => ({ stdout: `\r\nHKEY_CURRENT_USER\\Software\\OneNexa\r\n    StartWithWindows    REG_DWORD    ${value}\r\n` });

test('starts with Windows unless the box was unticked in setup', async () => {
  assert.strictEqual(await startWithComputer({ execFile: reg('0x0'), platform: 'win32' }), false);
  assert.strictEqual(await startWithComputer({ execFile: reg('0x1'), platform: 'win32' }), true);
  assert.strictEqual(await startWithComputer({ execFile: async () => { throw new Error('no key'); }, platform: 'win32' }), true);
  assert.strictEqual(await startWithComputer({ execFile: reg('0x0'), platform: 'darwin' }), true);
});
