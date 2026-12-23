'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const savedLogin = require('../src/main/savedLogin');

const safeStorage = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s).reverse(), decryptString: (b) => Buffer.from(b).reverse().toString() };
const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'on-')), 'login.bin');
const who = { email: 'a@b.in', password: 'not-a-real-one', remember: true };

test('kept only when Remember me is ticked and the sign-in worked, never as plain text', () => {
  const f = file(); const s = savedLogin.create({ file: f, safeStorage });
  s.typed(who);
  assert.strictEqual(s.read(), null);                     // not yet signed in
  s.signedIn();
  assert.deepStrictEqual(s.read(), { email: 'a@b.in', password: 'not-a-real-one' });
  assert.ok(!fs.readFileSync(f).toString().includes('not-a-real-one'));
  s.typed({ ...who, remember: false }); s.signedIn();     // unticked: forgotten
  assert.strictEqual(s.read(), null);
});

test('nothing is written when the system cannot encrypt', () => {
  const f = file(); const s = savedLogin.create({ file: f, safeStorage: { ...safeStorage, isEncryptionAvailable: () => false } });
  s.typed(who); s.signedIn();
  assert.ok(!fs.existsSync(f));
});
