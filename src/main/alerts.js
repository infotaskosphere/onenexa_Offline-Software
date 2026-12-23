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

const EVERY_MS = 20000;

function create({ api, show, load = () => null, save = () => {}, logger = console, everyMs = EVERY_MS }) {
  let since = load();
  const shown = new Set();
  let busy = false;
  let timer = null;

  async function tick() {
    const client = api();
    if (!client || busy) return 0;
    busy = true;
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

  function start() { if (!timer) { timer = setInterval(tick, everyMs); setTimeout(tick, 3000); } }
  function stop() { clearInterval(timer); timer = null; }
  /** Someone else signed in on this computer: start again from now. */
  function reset() { since = null; save(null); shown.clear(); }

  return { start, stop, tick, reset };
}

module.exports = { create };
