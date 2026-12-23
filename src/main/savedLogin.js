'use strict';

/**
 * "Remember me" inside OneNexa: the e-mail and password are kept on this computer and filled into the sign-in page,
 * as a browser does. The server's sign-in ends after a day (or when the account signs in elsewhere), so without this
 * they had to be typed again each time.
 *
 * Kept only when "Remember me" is ticked and the sign-in worked, encrypted by the system (Windows/Mac), never sent
 * anywhere else. Signing in with "Remember me" unticked forgets it. Electron's parts are passed in (`npm test`).
 */
const fs = require('fs');

function create({ file, safeStorage }) {
  let pending = null;     // typed on the sign-in page, kept only once that sign-in works

  const forget = () => { try { fs.rmSync(file, { force: true }); } catch { /* ignore */ } };

  return {
    typed(login) {
      const email = String((login && login.email) || '').trim().slice(0, 200);
      const password = String((login && login.password) || '').slice(0, 500);
      pending = email && password ? { email, password, remember: !!login.remember } : null;
    },
    /** That sign-in worked. */
    signedIn() {
      const p = pending;
      pending = null;
      if (!p) return;
      if (!p.remember) { forget(); return; }
      if (!safeStorage.isEncryptionAvailable()) return;      // never written unencrypted
      fs.writeFileSync(file, safeStorage.encryptString(JSON.stringify({ email: p.email, password: p.password })));
    },
    read() {
      try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(file))); } catch { return null; }
    },
  };
}

module.exports = { create };
