'use strict';

/**
 * Runs the OneNexa desktop agent (agent/, copied from the main repository) inside this software, in the background:
 * DSC reading, the Documents Depot folder, WhatsApp media kept on the office computer, power-on alerts.
 *
 * - It runs as its own process (Electron's Node), so a problem in it never freezes the window, and it is restarted if
 *   it stops.
 * - If the separate desktop agent is already installed and running on this computer, that one is used instead of
 *   starting a second copy (both would want the same local port).
 * - It is connected to the person signed in, with their own sign-in: the software asks the agent for its pairing code
 *   and approves it through OneNexa, so there is no pop-up and nothing to click.
 */

const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const PORT = 7432;
const AGENT_URL = `http://127.0.0.1:${PORT}`;
const ORIGIN = 'https://onenexa.in';       // the agent answers its web-app routes only for OneNexa's own origin

function getJson(p, timeoutMs = 4000) {
  return new Promise((resolve) => {
    const req = http.get(AGENT_URL + p, { headers: { Origin: ORIGIN }, timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { try { resolve({ status: res.statusCode, data: JSON.parse(Buffer.concat(chunks).toString('utf8')) }); } catch { resolve({ status: res.statusCode, data: null }); } });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

/**
 * The agent runs from app.asar.unpacked, but its libraries stay inside app.asar (unpacking them all breaks the Mac
 * build: "pattern is too long"). NODE_PATH tells it where they are; from the source folder it changes nothing.
 */
const libraryPath = (agentDir) => path.join(agentDir, '..', '..', 'app.asar', 'node_modules');

const certName = (c) => (c && (c.holder_name || c.subject_cn || c.name || c.cn)) || 'A DSC';

/**
 * What changed on this computer between two looks, as short notices for the person (shown as the software's own
 * notifications): a DSC plugged in or taken out, the shared folder set or gone, the agent connected or cut off.
 * The first look after starting only sets the baseline, so nothing is announced at start-up.
 */
function notices(prev, next) {
  if (!prev) return [];
  const out = [];
  const names = (s) => new Set((s.dsc || []).map(certName));
  const a = names(prev), b = names(next);
  for (const n of b) if (!a.has(n)) out.push({ kind: 'dsc_in', text: `DSC plugged in: ${n}` });
  for (const n of a) if (!b.has(n)) out.push({ kind: 'dsc_out', text: `DSC taken out: ${n}` });
  if (prev.folder !== next.folder) {
    out.push(next.folder
      ? { kind: 'folder', text: `Documents Depot folder shared: ${next.folder}` }
      : { kind: 'folder_off', text: 'The Documents Depot folder is no longer shared from this computer.' });
  }
  if (prev.connected && !next.connected) out.push({ kind: 'cut_off', text: 'This computer is no longer connected to OneNexa. Sign in again to reconnect it.' });
  if (!prev.connected && next.connected) out.push({ kind: 'connected', text: `This computer is connected to OneNexa${next.user ? ` for ${next.user}` : ''}.` });
  return out;
}

/**
 * @param {object} o
 * @param {string} o.agentDir     folder holding agent.js
 * @param {string} o.dataDir      where the agent keeps its own files (credential, state)
 * @param {string} o.execPath     the program that runs Node code (Electron's executable)
 * @param {() => object|null} o.api   OneNexa API with the person's sign-in (null when nobody is signed in)
 */
function create({ agentDir, dataDir, execPath, api, logger = console, env = {} }) {
  let child = null;
  let external = false;
  let stopping = false;
  let restarts = 0;
  let lastCode = null;
  const state = { running: false, external: false, connected: false, user: null, dsc: null, folder: null, seen: false };

  async function alreadyRunning() {
    const r = await getJson('/health');
    return !!(r && r.status === 200);
  }

  function startChild() {
    if (stopping) return;
    child = spawn(execPath, [path.join(agentDir, 'agent.js')], {
      cwd: agentDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env, ...env, NODE_PATH: libraryPath(agentDir), ELECTRON_RUN_AS_NODE: '1', TASKOSPHERE_AGENT_EMBEDDED: '1',
        TASKOSPHERE_AGENT_DATA_DIR: dataDir, TASKOSPHERE_AGENT_NO_BROWSER: '1',
      },
    });
    state.running = true;
    const log = (b) => String(b).split(/\r?\n/).filter(Boolean).forEach((l) => logger.log(`[agent] ${l}`));
    child.stdout.on('data', log);
    child.stderr.on('data', log);
    child.on('exit', (code) => {
      state.running = false;
      child = null;
      if (stopping) return;
      restarts += 1;
      const wait = Math.min(60000, 2000 * restarts);           // stopped: start it again, waiting longer each time
      logger.log(`[agent] stopped (${code}); starting again in ${wait / 1000}s`);
      setTimeout(startChild, wait);
    });
  }

  async function start() {
    if (await alreadyRunning()) {
      external = true;
      state.external = true;
      logger.log('[agent] The separate OneNexa desktop agent is already running here: using it.');
      return;
    }
    startChild();
  }

  /** Connect the agent to the person signed in (no pop-up): approve its pairing code with their sign-in. */
  async function connect() {
    const client = api();
    if (!client) return state;
    const r = await getJson('/web/setup');
    if (r && r.data) {
      state.connected = !!r.data.connected;
      state.user = r.data.user_name || null;
      state.folder = r.data.folder || null;
    }
    if (state.connected) return state;
    const p = await getJson('/pair/pending');
    const code = p && p.data && p.data.code;
    if (!code || code === lastCode) return state;
    try {
      await client.post(`/desktop/pair/${encodeURIComponent(code)}/approve`, {});
      lastCode = code;
      logger.log('[agent] Connected to the person signed in.');
    } catch (e) {
      logger.log(`[agent] Could not connect yet: ${e.message}`);
    }
    return state;
  }

  let last = null;
  async function refresh() {
    const s = await getJson('/dsc-status');
    if (!s) return state;                        // agent not answering (starting or restarting): keep what we had
    state.dsc = s.data && s.data.plugged ? (s.data.certs && s.data.certs.length ? s.data.certs : [s.data.cert]).filter(Boolean) : [];
    state.seen = true;
    return state;
  }

  /** Notices since the last call (empty the first time). */
  function changes() {
    if (!state.seen) return [];
    const now = { dsc: state.dsc || [], folder: state.folder, connected: state.connected, user: state.user };
    const out = notices(last, now);
    last = now;
    return out;
  }

  function stop() {
    stopping = true;
    if (child) { try { child.kill(); } catch { /* gone */ } }
  }

  return { start, stop, connect, refresh, changes, state: () => ({ ...state }), _external: () => external };
}

module.exports = { create, notices, certName, libraryPath, PORT, AGENT_URL };
