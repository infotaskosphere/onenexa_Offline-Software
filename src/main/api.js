'use strict';

/**
 * OneNexa's API, called from this computer with the person's own sign-in (the same as the web app). The firm's data
 * stays in MongoDB behind OneNexa's server: the software never holds database passwords.
 */

const https = require('https');
const http = require('http');
const zlib = require('zlib');
const { Offline } = require('./sync');

const DEFAULT_BASE = process.env.ONENEXA_API_URL || 'https://tasko-commercial-backend-production.up.railway.app/api';

function create({ getToken, base = DEFAULT_BASE, timeoutMs = 30000, onUnauthorized = () => {} }) {
  function request(method, path, body) {
    const token = getToken();
    if (!token) return Promise.reject(new Offline('Not signed in.'));
    const url = new URL(base.replace(/\/$/, '') + path);
    const lib = url.protocol === 'https:' ? https : http;
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    return new Promise((resolve, reject) => {
      const req = lib.request(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`, Accept: 'application/json', 'Accept-Encoding': 'gzip', 'X-Client': 'onenexa-desktop',
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}),
        },
      }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          let raw = Buffer.concat(chunks);
          if (res.headers['content-encoding'] === 'gzip') {
            try { raw = zlib.gunzipSync(raw); } catch { return reject(new Offline('OneNexa\'s answer arrived damaged.')); }
          }
          const text = raw.toString('utf8');
          let data = null;
          try { data = text ? JSON.parse(text) : null; } catch { data = text; }
          if (res.statusCode === 401) { onUnauthorized(); return reject(new Offline('Signed out: sign in again to sync.')); }
          if (res.statusCode >= 500 || res.statusCode === 429) return reject(new Offline(`OneNexa is busy (${res.statusCode}).`));
          if (res.statusCode >= 400) {
            const d = data && (data.detail || data.message);
            // a structured answer ({ message, kind }) or a list of field errors still reads as a sentence
            const text = typeof d === 'string' ? d : d && d.message ? d.message
              : Array.isArray(d) ? d.map((x) => x && (x.msg || x.message)).filter(Boolean).join('; ') : '';
            const e = new Error(text || `Refused (${res.statusCode})`);
            e.status = res.statusCode;
            e.detail = data && data.detail;
            return reject(e);
          }
          resolve(data);
        });
      });
      req.on('error', (e) => reject(new Offline(e.message)));
      req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout')));
      if (payload) req.write(payload);
      req.end();
    });
  }
  return { request, get: (p) => request('GET', p), post: (p, b) => request('POST', p, b) };
}

/** The person signed in, from the sign-in token (to keep each person's copy apart). */
function userFromToken(token) {
  try {
    const p = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
    return String(p.sub || p.user_id || p.id || '') || null;
  } catch { return null; }
}

module.exports = { create, userFromToken, DEFAULT_BASE };
