'use strict';
// One-time Google login on your own computer to get a YouTube refresh token (Desktop-app OAuth client, loopback redirect).
const http = require('http');

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const SCOPE = 'https://www.googleapis.com/auth/youtube.upload';

function authUrl({ clientId, redirectUri, authBase = AUTH }) {
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent' });
  return `${authBase}?${q}`;
}

async function getRefreshToken({ clientId, clientSecret, tokenUrl = 'https://oauth2.googleapis.com/token', authBase, port = 0, timeoutMs = 300000, onUrl }, fetchImpl = fetch) {
  let resolveCode, rejectCode;
  const codeP = new Promise((res, rej) => { resolveCode = res; rejectCode = rej; });
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.searchParams.get('code')) { res.end('Done. You can close this tab and go back to the terminal.'); resolveCode(u.searchParams.get('code')); }
    else if (u.searchParams.get('error')) { res.end('Login failed: ' + u.searchParams.get('error')); rejectCode(new Error('Google login failed: ' + u.searchParams.get('error'))); }
    else res.end('Waiting for Google login...');
  });
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  const redirectUri = `http://127.0.0.1:${server.address().port}`;
  const timer = setTimeout(() => rejectCode(new Error('Timed out waiting for the Google login.')), timeoutMs);
  try {
    onUrl(authUrl({ clientId, redirectUri, authBase }));
    const code = await codeP;
    const r = await fetchImpl(tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }) });
    const j = await r.json();
    if (!r.ok) throw new Error(`Token exchange failed: ${j.error_description || j.error || r.status}`);
    if (!j.refresh_token) throw new Error('Google returned no refresh token. Remove this app at myaccount.google.com/permissions and run again.');
    return j.refresh_token;
  } finally { clearTimeout(timer); server.close(); }
}
module.exports = { getRefreshToken, authUrl };
