'use strict';
// The installed app holds only what package.json lists under build.files: a picture or page loaded from anywhere
// else works from the source folder and is silently missing after installation (the tray icon was blank that way).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const main = path.join(__dirname, '..', 'src', 'main');

test('files the app loads from disk are packed into the installed app', () => {
  for (const f of fs.readdirSync(main).filter((n) => n.endsWith('.js'))) {
    const code = fs.readFileSync(path.join(main, f), 'utf8');
    assert.ok(!/path\.join\(__dirname,[^)]*'build'/.test(code), `${f} loads from build/, which is not packed`);
    for (const m of code.matchAll(/path\.join\(__dirname, '\.\.', '(renderer|preload)', '([^']+)'\)/g)) {
      assert.ok(fs.existsSync(path.join(main, '..', m[1], m[2])), `${f}: ${m[1]}/${m[2]} does not exist`);
    }
  }
});
