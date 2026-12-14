'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { start } = require('./mock');
const { loadConfig } = require('../src/config');
const { doctor, printDoctor } = require('../src/doctor');
const { getRefreshToken } = require('../src/oauth');
const { discover } = require('../src/metasetup');

const genOk = { candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] };
function routes(over = {}) {
  return c => {
    const u = c.url.split('?')[0];
    const k = Object.keys(over).find(x => u.endsWith(x));
    if (k) return over[k];
    if (u.includes(':generateContent')) return { json: genOk };
    if (u.endsWith('/getMe')) return { json: { ok: true, result: { username: 'orbit_bot' } } };
    if (u.endsWith('/getChat')) return { json: { ok: true, result: { title: 'Orbit Channel' } } };
    if (u === '/token') return { json: { access_token: 'AT' } };
    if (['/me', '/PG1', '/IG1'].includes(u)) return { json: { id: '1', name: 'Orbit', username: 'orbit' } };
  };
}
const env = (base, extra = {}) => ({
  BANK_DIR: path.join(__dirname, 'fixtures'), CLASSES: '10', TTS_PROVIDER: 'none',
  GEMINI_API_KEY: 'k', GEMINI_BASE: base, TELEGRAM_BASE: base, TELEGRAM_BOT_TOKEN: 'TOK', TELEGRAM_OWNER_CHAT_ID: '111', TELEGRAM_CHANNEL_ID: '@chan',
  YT_TOKEN_URL: base + '/token', YT_CLIENT_ID: 'i', YT_CLIENT_SECRET: 's', YT_REFRESH_TOKEN: 'r', GRAPH_BASE: base,
  META_ACCESS_TOKEN: 'MT', META_PAGE_ID: 'PG1', META_IG_USER_ID: 'IG1', ...extra
});

test('doctor: everything configured -> all required checks pass', async () => {
  const m = await start(routes());
  try {
    const res = await doctor(loadConfig(env(m.base, { AUTO_PUBLISH: 'true', PLATFORMS: 'telegram,youtube,instagram,facebook' })));
    const bad = res.filter(r => !r.ok && r.level === 'required');
    assert.deepStrictEqual(bad, [], JSON.stringify(bad));
    assert.ok(res.find(r => r.name === 'Telegram bot').detail.includes('orbit_bot'));
    assert.ok(res.find(r => r.name === 'Instagram account').detail.includes('@orbit'));
    const lines = []; printDoctor(res, l => lines.push(l)); assert.match(lines.at(-1), /All required checks passed/);
  } finally { await m.close(); }
});

test('doctor: tells you what is wrong (bad channel, dead YouTube token, bad Gemini key, empty config)', async () => {
  const m = await start(routes({
    '/getChat': { status: 400, json: { ok: false, description: 'Bad Request: chat not found' } },
    '/token': { status: 400, json: { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' } }
  }));
  try {
    const res = await doctor(loadConfig(env(m.base, { AUTO_PUBLISH: 'true', PLATFORMS: 'telegram,youtube' })));
    const by = n => res.find(r => r.name === n);
    assert.strictEqual(by('Telegram channel').ok, false); assert.match(by('Telegram channel').detail, /admin/);
    assert.strictEqual(by('Telegram channel').level, 'required');
    assert.strictEqual(by('Telegram owner chat (preview)').level, 'optional');
    assert.strictEqual(by('YouTube login').ok, false); assert.match(by('YouTube login').detail, /expired or revoked/);
  } finally { await m.close(); }
  const empty = await doctor(loadConfig({ BANK_DIR: path.join(__dirname, 'fixtures'), CLASSES: '10', TTS_PROVIDER: 'none' }));
  assert.ok(empty.filter(r => !r.ok && r.level === 'required').length === 0);       // preview mode needs nothing but ffmpeg + bank
  assert.ok(empty.find(r => r.name === 'Gemini').detail.includes('teaser'));
  const live = await doctor(loadConfig({ BANK_DIR: path.join(__dirname, 'fixtures'), CLASSES: '10', TTS_PROVIDER: 'none', AUTO_PUBLISH: 'true', PLATFORMS: 'youtube' }));
  assert.ok(live.some(r => r.name === 'YouTube login' && !r.ok && r.level === 'required'));   // going live without credentials is flagged
});

test('youtube oauth helper: loopback code -> refresh token; handles denied login and missing refresh token', async () => {
  const m = await start(c => c.url === '/token' ? { json: { refresh_token: 'RT123', access_token: 'x' } } : undefined);
  try {
    const browser = suffix => u => { const ru = new URL(u).searchParams.get('redirect_uri'); fetch(`${ru}/${suffix}`).catch(() => {}); };
    const tok = await getRefreshToken({ clientId: 'cid', clientSecret: 'sec', tokenUrl: m.base + '/token', onUrl: browser('?code=ABC') });
    assert.strictEqual(tok, 'RT123');
    const body = new URLSearchParams(m.calls[0].text);
    assert.strictEqual(body.get('code'), 'ABC'); assert.strictEqual(body.get('grant_type'), 'authorization_code');
    assert.match(body.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+$/);
    await assert.rejects(getRefreshToken({ clientId: 'c', clientSecret: 's', tokenUrl: m.base + '/token', onUrl: browser('?error=access_denied') }), /access_denied/);
  } finally { await m.close(); }
  const m2 = await start(c => c.url === '/token' ? { json: { access_token: 'x' } } : undefined);
  try {
    await assert.rejects(getRefreshToken({ clientId: 'c', clientSecret: 's', tokenUrl: m2.base + '/token', onUrl: u => { const ru = new URL(u).searchParams.get('redirect_uri'); fetch(ru + '/?code=Z').catch(() => {}); } }), /no refresh token/);
  } finally { await m2.close(); }
});

test('meta setup helper: exchanges token and lists Pages with Instagram ids', async () => {
  const m = await start(c => {
    if (c.url.startsWith('/oauth/access_token')) return { json: { access_token: 'LONG' } };
    if (c.url.startsWith('/me/accounts')) return { json: { data: [{ id: 'P1', name: 'Orbit', access_token: 'PT', instagram_business_account: { id: 'I1', username: 'orbit' } }, { id: 'P2', name: 'Other', access_token: 'PT2' }] } };
  });
  try {
    const pages = await discover({ appId: 'A', appSecret: 'S', shortToken: 'SHORT', base: m.base });
    assert.deepStrictEqual(pages, [{ pageId: 'P1', name: 'Orbit', pageToken: 'PT', igUserId: 'I1', igUsername: 'orbit' }, { pageId: 'P2', name: 'Other', pageToken: 'PT2', igUserId: null, igUsername: null }]);
    assert.match(m.calls[0].url, /fb_exchange_token=SHORT/); assert.match(m.calls[1].url, /access_token=LONG/);
  } finally { await m.close(); }
  const bad = await start(() => ({ status: 400, json: { error: { message: 'Invalid OAuth access token.' } } }));
  try { await assert.rejects(discover({ appId: 'A', appSecret: 'S', shortToken: 'x', base: bad.base }), /Invalid OAuth/); } finally { await bad.close(); }
});
