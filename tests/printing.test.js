'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const printing = require('../src/main/printing');

function setup(response, saveTo = '/d/x.pdf') {
  const seen = { written: null, printed: 0, save: null };
  const win = { isDestroyed: () => false, webContents: { print: () => { seen.printed += 1; }, printToPDF: async () => 'PDF' } };
  const dialog = {
    showMessageBox: async () => ({ response }),
    showSaveDialog: async (_w, o) => { seen.save = o; return saveTo ? { filePath: saveTo } : { canceled: true }; },
  };
  const run = printing.create({ dialog, folder: () => '/downloads', write: (f, d) => { seen.written = [f, d]; } });
  return { seen, run: (title) => run(win, title) };
}

test('Save as PDF is named after the document', async () => {
  const s = setup(0);
  assert.strictEqual(await s.run('CANVAS_INTERNATIONAL_INV_26-27_098'), 'saved');
  assert.strictEqual(s.seen.save.defaultPath, path.join('/downloads', 'CANVAS_INTERNATIONAL_INV_26-27_098.pdf'));
  assert.deepStrictEqual(s.seen.written, ['/d/x.pdf', 'PDF']);
});

test('Print opens the print box; Cancel and a closed save box write nothing', async () => {
  const p = setup(1); assert.strictEqual(await p.run('a'), 'print'); assert.strictEqual(p.seen.printed, 1);
  const c = setup(2); assert.strictEqual(await c.run('a'), 'cancel'); assert.strictEqual(c.seen.written, null);
  const n = setup(0, null); assert.strictEqual(await n.run('a'), 'cancel'); assert.strictEqual(n.seen.written, null);
});

test('titles become names Windows accepts', () => {
  assert.strictEqual(printing.fileName('Invoice INV/26-27: "A"?'), 'Invoice INV_26-27_ _A_.pdf');
  assert.strictEqual(printing.fileName('  '), 'OneNexa document.pdf');
});
