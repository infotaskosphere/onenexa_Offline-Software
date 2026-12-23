'use strict';

/**
 * The separate "Taskosphere Agent" (installed from the website before OneNexa had its own software) and the agent
 * built into OneNexa cannot both run: they use the same port. When OneNexa starts on a computer that still has the
 * separate one, it removes it quietly with its own uninstaller, so the built-in agent takes over.
 *
 * Nothing on OneNexa's side changes: the agent's ID comes from the computer itself, so the built-in agent is the same
 * "office computer" for Documents Depot and WhatsApp files, and it connects itself with the person's sign-in.
 *
 * Kept free of Electron (exec is passed in) so it is tested with `npm test`.
 */

const UNINSTALL_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{6C2E5C1B-3F7A-4D2E-9B6F-1A7E2D4C8B91}_is1';

/** The separate agent's uninstaller, from the registry entry its installer (Inno Setup) wrote, or null. */
function uninstallerPath(regOutput) {
  const m = /UninstallString\s+REG_SZ\s+(.+)/i.exec(String(regOutput || ''));
  if (!m) return null;
  return m[1].trim().replace(/^"(.*)"$/, '$1');
}

/**
 * @param {object} o
 * @param {(file: string, args: string[], opts?: object) => Promise<{stdout: string}>} o.execFile
 * @param {() => Promise<boolean>} o.agentAnswers   whether something answers on the agent's port
 * @param {string} [o.platform]
 * @returns {Promise<'none'|'removed'|'failed'>}
 */
async function removeSeparateAgent({ execFile, agentAnswers, platform = process.platform, logger = console, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  if (platform !== 'win32') return 'none';
  let out = '';
  try {
    out = (await execFile('reg', ['query', UNINSTALL_KEY, '/v', 'UninstallString'])).stdout;
  } catch {
    return 'none';                                          // not installed
  }
  const exe = uninstallerPath(out);
  if (!exe) return 'none';
  try {
    logger.log('[agent] Removing the separate Taskosphere Agent: OneNexa has the agent built in.');
    await execFile(exe, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], { timeout: 120000 });
  } catch (e) {
    logger.warn('[agent] The separate Taskosphere Agent could not be removed: ' + e.message);
    return 'failed';
  }
  for (let i = 0; i < 15 && (await agentAnswers()); i += 1) await wait(1000);   // its uninstaller stops it
  return 'removed';
}

module.exports = { removeSeparateAgent, uninstallerPath, UNINSTALL_KEY };
