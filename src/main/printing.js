'use strict';

/**
 * Printing and downloading documents (invoices, quotations, ledgers).
 *
 * In a browser, the print box offers "Save as PDF" with the document's name filled in. Inside OneNexa, window.print()
 * opened the Windows print box, and "Microsoft Print to PDF" leaves the file name blank. So a document window asks
 * here instead: Save as PDF (named after the document) or Print (the Windows print box, as before).
 *
 * Electron's parts are passed in, so this is tested with `npm test`.
 */
const path = require('path');

/** A document's title as a file name Windows accepts. */
function fileName(title) {
  const clean = String(title || '').replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '');
  return `${clean.slice(0, 120) || 'OneNexa document'}.pdf`;
}

function create({ dialog, folder, write, notify = () => {} }) {
  let busy = false;
  return async function printDocument(win, title) {
    if (!win || win.isDestroyed() || busy) return 'skip';
    busy = true;
    try {
      const { response } = await dialog.showMessageBox(win, {
        type: 'question', title: 'OneNexa', message: fileName(title).replace(/\.pdf$/, ''),
        buttons: ['Save as PDF', 'Print…', 'Cancel'], defaultId: 0, cancelId: 2, noLink: true,
      });
      if (response === 1) { win.webContents.print({ printBackground: true }); return 'print'; }
      if (response !== 0) return 'cancel';
      const to = await dialog.showSaveDialog(win, {
        defaultPath: path.join(folder(), fileName(title)), filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
      });
      if (to.canceled || !to.filePath) return 'cancel';
      try {
        write(to.filePath, await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, pageSize: 'A4' }));
      } catch (e) {
        await dialog.showMessageBox(win, { type: 'error', title: 'OneNexa', message: 'The PDF could not be saved.',
          detail: 'If a file with this name is open, close it and try again.' });
        return 'error';
      }
      notify(`Saved ${path.basename(to.filePath)}`);
      return 'saved';
    } finally { busy = false; }
  };
}

module.exports = { create, fileName };
