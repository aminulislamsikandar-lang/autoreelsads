'use strict';
// Small helper: throws a readable error (Meta / Google / Telegram error bodies) on non-2xx.
async function ok(res, what) {
  if (res.ok) return res;
  let body = '';
  try { body = await res.text(); } catch {}
  let msg = body.slice(0, 300);
  try { const j = JSON.parse(body); msg = j.error?.message || j.error_description || j.description || msg; } catch {}
  throw new Error(`${what} failed (HTTP ${res.status}): ${msg}`);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
module.exports = { ok, sleep };
