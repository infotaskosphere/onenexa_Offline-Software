'use strict';

/** "Start OneNexa when Windows starts": the box ticked in the setup wizard, kept in the registry. Free of Electron. */
const KEY = 'HKCU\\Software\\OneNexa';

/** True unless the person unticked the box (nothing recorded, another system or an unreadable entry: start). */
async function startWithComputer({ execFile, platform = process.platform }) {
  if (platform !== 'win32') return true;
  try {
    const { stdout } = await execFile('reg', ['query', KEY, '/v', 'StartWithWindows']);
    return !/StartWithWindows\s+REG_DWORD\s+0x0\b/i.test(stdout);
  } catch {
    return true;
  }
}

module.exports = { startWithComputer, KEY };
