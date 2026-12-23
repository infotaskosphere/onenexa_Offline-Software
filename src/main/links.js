'use strict';

/**
 * Where a window the web app asks for should open. Printing and downloading documents use a blank window that the
 * page writes into, or a file made in the page (blob:/data:): those must stay inside OneNexa. Handing them to Windows
 * gave "You'll need a new app to open this about link". Free of Electron, so it is tested with `npm test`.
 */
function destination(url, isOneNexa) {
  const u = String(url || '');
  if (u === '' || /^about:(blank|srcdoc)/i.test(u)) return 'window';
  if (/^blob:/i.test(u)) return isOneNexa(u.slice(5)) ? 'window' : 'block';
  if (/^data:(application\/pdf|image\/(png|jpe?g))[;,]/i.test(u)) return 'window';
  if (isOneNexa(u)) return 'window';
  if (/^(https?|mailto|tel|whatsapp):/i.test(u)) return 'outside';
  return 'block';
}

/**
 * onenexa://return?next=/settings/email?... : the browser handing back after a Google / Microsoft connection started
 * here. Gives the page to open (a path on OneNexa only), or null for anything else.
 */
function returnPath(url) {
  let u;
  try { u = new URL(String(url || '')); } catch { return null; }
  if (u.protocol !== 'onenexa:' || u.hostname !== 'return') return null;
  const next = u.searchParams.get('next') || '/';
  return /^\/(?![\/\\])[^\\\s]*$/.test(next) ? next : null;
}

module.exports = { destination, returnPath };
