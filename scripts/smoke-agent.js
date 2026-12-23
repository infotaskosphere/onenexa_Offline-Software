'use strict';
// Starts the desktop agent from the PACKAGED app, the way the installed software does, and waits for it to answer.
// Unit tests run from the source folder, where every library is found; only this catches one left out of the package.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const dist = path.resolve(process.argv[2] || 'dist');
const found = [
  ['win-unpacked/OneNexa.exe', 'win-unpacked/resources'],
  ['mac-universal/OneNexa.app/Contents/MacOS/OneNexa', 'mac-universal/OneNexa.app/Contents/Resources'],
  ['linux-unpacked/onenexa-offline-software', 'linux-unpacked/resources'],
].find(([exe]) => fs.existsSync(path.join(dist, exe)));
if (!found) { console.error(`No packaged app under ${dist}`); process.exit(1); }

const agent = path.join(dist, found[1], 'app.asar.unpacked', 'agent', 'agent.js');
const { libraryPath } = require('../src/main/agentHost');        // exactly what the software itself sets
const child = spawn(path.join(dist, found[0]), [agent], {
  stdio: 'inherit',
  env: { ...process.env, NODE_PATH: libraryPath(path.dirname(agent)), ELECTRON_RUN_AS_NODE: '1', TASKOSPHERE_AGENT_EMBEDDED: '1', TASKOSPHERE_AGENT_NO_BROWSER: '1',
         TASKOSPHERE_AGENT_DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'agent-smoke-')) },
});
const done = (code, msg) => { console.log(msg); child.removeAllListeners('exit'); child.kill(); process.exit(code); };
child.on('exit', (c) => done(1, `FAILED: the packaged agent stopped (exit ${c}).`));
const ask = () => http.get('http://127.0.0.1:7432/health', (r) => { r.resume(); if (r.statusCode === 200) done(0, 'OK: the packaged agent answers.'); else setTimeout(ask, 1000); })
  .on('error', () => setTimeout(ask, 1000));
setTimeout(ask, 1000);
setTimeout(() => done(1, 'FAILED: the packaged agent did not answer within 60 seconds.'), 60000);
