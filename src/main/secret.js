'use strict';

/**
 * Small secrets kept on this computer (the sign-in token), encrypted with the operating system's own protection
 * (Windows DPAPI / macOS Keychain, through Electron's safeStorage). Without that protection nothing is written to disk.
 */

const fs = require('fs');
const path = require('path');

function create({ safeStorage, dir }) {
  const file = (name) => path.join(dir(), `${name}.secret`);
  const usable = () => { try { return safeStorage && safeStorage.isEncryptionAvailable(); } catch { return false; } };
  return {
    save(name, value) {
      if (!usable()) return false;
      try { fs.mkdirSync(dir(), { recursive: true }); fs.writeFileSync(file(name), safeStorage.encryptString(String(value))); return true; } catch { return false; }
    },
    load(name) {
      if (!usable()) return null;
      try { return safeStorage.decryptString(fs.readFileSync(file(name))); } catch { return null; }
    },
    remove(name) { try { fs.unlinkSync(file(name)); } catch { /* not there */ } },
  };
}

module.exports = { create };
