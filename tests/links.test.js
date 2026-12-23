'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { destination } = require('../src/main/links');

const own = (u) => /^https:\/\/(www\.)?onenexa\.in(\/|$)/.test(u);

test('print and download windows stay inside OneNexa; other sites open in the browser', () => {
  for (const u of ['', 'about:blank', 'about:blank#blocked', 'blob:https://www.onenexa.in/1234', 'data:application/pdf;base64,AA', 'https://onenexa.in/client-portal']) {
    assert.strictEqual(destination(u, own), 'window', u);
  }
  for (const u of ['https://web.whatsapp.com/send?phone=1', 'mailto:a@b.co', 'http://example.com']) assert.strictEqual(destination(u, own), 'outside', u);
  for (const u of ['file:///c:/x.exe', 'ms-settings:x', 'blob:https://evil.example/1', 'data:text/html,hi']) assert.strictEqual(destination(u, own), 'block', u);
});
