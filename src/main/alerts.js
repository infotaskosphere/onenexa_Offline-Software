'use strict';

/**
 * Corner pop-ups for new tasks and reminders (the server side is backend/desktop_alerts.py in tasko-commecial).
 *
 * Every few seconds it asks OneNexa what is new since the last question and hands each item to `show` (the main
 * process draws the pop-up and plays the sound). The first question only sets the starting point, so nothing old
 * pops up when the computer starts. Each item is shown once, even if asked about again.
 *
 * Kept free of Electron so it is tested with `npm test` and can be reused by the mobile app.
 */

const { Offline } = require('./sync');

const EVERY_MS = 30000;     // a new task or reminder pops up within half a minute
const REST_EVERY_MS = 60000;   // nobody at the computer: ask less often

function create({ api, show, load = () => null, save = () => {}, logger = console, everyMs = EVERY_MS,
  resting = () => false, restEveryMs = REST_EVERY_MS, now = Date.now }) {
  let since = load();
  const shown = new Set();
  let busy = false;
  let timer = null;
  let askedAt = 0;

  async function tick() {
    const client = api();
    if (!client || busy) return 0;
    busy = true;
    askedAt = now();
    try {
      const res = await client.get(`/desktop/alerts${since ? `?since=${encodeURIComponent(since)}` : ''}`);
      let n = 0;
      for (const a of (res && res.alerts) || []) {
        const key = `${a.kind}:${a.id}`;
        if (shown.has(key)) continue;
        shown.add(key);
        show(a);
        n += 1;
      }
      if (res && res.now) { since = res.now; save(since); }
      return n;
    } catch (e) {
      if (e instanceof Offline) return 0;         // no internet: ask again later, from the same point
      logger.warn('[alerts] ' + (e && e.message));
      return 0;
    } finally { busy = false; }
  }

  /** The timer's turn: skipped while the computer is left alone and it asked a moment ago. */
  function due() { return resting() && now() - askedAt < restEveryMs ? Promise.resolve(0) : tick(); }

  function start() { if (!timer) { timer = setInterval(due, everyMs); setTimeout(tick, 3000); } }
  function stop() { clearInterval(timer); timer = null; }
  /** Someone else signed in on this computer: start again from now. */
  function reset() { since = null; save(null); shown.clear(); }

  return { start, stop, tick, due, reset };
}

module.exports = { create };
