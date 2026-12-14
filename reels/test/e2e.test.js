'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start } = require('./mock');
const { main } = require('../src/run');

const wrap = obj => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });
const gemini = { candidates: [{ content: { parts: [{ text: JSON.stringify({ confident: true, steps: ['Step one text', 'Step two text', 'Step three text'], tip: 'Remember this' }) }] } }] };

function routes(call, base) {
  const u = call.url.split('?')[0];
  if (u.includes(':generateContent')) {
    if (call.text.includes('Solve this')) return { json: wrap({ answer: 1 }) };
    if (call.text.includes('multiple-choice question for')) return { json: wrap({ confident: true, question: 'Which metal is liquid at room temperature?', options: ['Iron', 'Mercury', 'Zinc', 'Copper'], correct: 1, explanation: 'Mercury is a liquid metal.' }) };
    if (call.text.includes('strict')) return { json: wrap(call.rejectAll ? { correct: false, issue: 'bad' } : { correct: true, issue: '' }) };
    return { json: gemini };
  }
  if (u.endsWith('/sendMessage')) return { json: { ok: true } };
  if (u.endsWith('/sendPoll')) return { json: { ok: true, result: { message_id: 9 } } };
  if (u.endsWith('/sendVideo')) return { json: { ok: true, result: { message_id: 7 } } };
  if (u === '/token') return { json: { access_token: 'AT' } };
  if (u === '/upload/youtube/v3/videos') return { headers: { Location: base + '/yt-up/1' }, json: {} };
  if (u === '/yt-up/1') return { json: { id: 'YT123' } };
  if (u.endsWith('/video_reels') && call.text.includes('upload_phase=start')) return { json: { video_id: 'FB1', upload_url: base + '/fb-up/FB1' } };
  if (u === '/fb-up/FB1') return { json: { success: true } };
  if (u.endsWith('/video_reels')) return { json: { success: true } };
  if (u.endsWith('/IG1/media')) return { json: { id: 'C1', uri: base + '/ig-up/C1' } };
  if (u === '/ig-up/C1') return { json: { success: true } };
  if (u === '/C1') return { json: { status_code: 'FINISHED' } };
  if (u.endsWith('/IG1/media_publish')) return { json: { id: 'M1' } };
}

function env(base, tmp, extra = {}) {
  return {
    BANK_DIR: path.join(__dirname, 'fixtures'), CLASSES: '10', STATE_DIR: path.join(tmp, 'state'), OUT_DIR: path.join(tmp, 'out'),
    TTS_PROVIDER: 'none', POLL_MS: '5', GEMINI_RETRY_MS: '0', GEMINI_API_KEY: 'k', GEMINI_BASE: base, GEMINI_MODEL: 'gm',
    TELEGRAM_BASE: base, TELEGRAM_BOT_TOKEN: 'TOK', TELEGRAM_OWNER_CHAT_ID: '111', TELEGRAM_CHANNEL_ID: '@chan',
    YT_UPLOAD_BASE: base, YT_TOKEN_URL: base + '/token', YT_CLIENT_ID: 'id', YT_CLIENT_SECRET: 's', YT_REFRESH_TOKEN: 'r',
    GRAPH_BASE: base, META_ACCESS_TOKEN: 'MT', META_PAGE_ID: 'PG1', META_IG_USER_ID: 'IG1',
    APP_URL: 'https://app.test', CHANNEL_URL: 'https://t.me/orbit_test', EXAM_DATE: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), ...extra
  };
}
const history = tmp => JSON.parse(fs.readFileSync(path.join(tmp, 'state', 'history.json'), 'utf8'));

test('preview mode (AUTO_PUBLISH off): only owner gets the video', async () => {
  const m = await start(routes), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-'));
  try {
    const r = await main(['--count', '1'], env(m.base, tmp, { PLATFORMS: 'telegram,youtube,instagram,facebook' }));
    assert.strictEqual(r.made, 1);
    const sends = m.calls.filter(c => c.url.endsWith('/sendVideo'));
    assert.strictEqual(sends.length, 1);
    assert.match(sends[0].text, /name="chat_id"\r\n\r\n111/);
    assert.ok(!m.calls.some(c => c.url.includes('youtube') || c.url.includes('video_reels') || c.url.includes('/media')));
    assert.strictEqual(history(tmp)[0].status, 'previewed');
  } finally { await m.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('auto-publish: all four platforms, real mp4 bytes uploaded, history recorded', async () => {
  const m = await start(routes), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-'));
  try {
    const r = await main(['--count', '1'], env(m.base, tmp, { AUTO_PUBLISH: 'true', PLATFORMS: 'telegram,youtube,instagram,facebook' }));
    assert.strictEqual(r.made, 1);
    const h = history(tmp)[0];
    assert.strictEqual(h.status, 'published');
    assert.strictEqual(h.results.youtube.videoId, 'YT123');
    assert.strictEqual(h.results.instagram.mediaId, 'M1');
    assert.strictEqual(h.results.facebook.videoId, 'FB1');
    for (const p of ['/yt-up/1', '/ig-up/C1', '/fb-up/FB1']) assert.ok(m.calls.find(c => c.url === p).size > 10000, p + ' got video bytes');
    assert.strictEqual(m.calls.find(c => c.url === '/ig-up/C1').headers.authorization, 'OAuth MT');
    const ytInit = m.calls.find(c => c.url.startsWith('/upload/youtube'));
    assert.match(ytInit.text, /#Shorts/); assert.strictEqual(ytInit.headers.authorization, 'Bearer AT');
    assert.match(ytInit.text, /utm_source=youtube/);
    assert.match(m.calls.find(c => c.url.endsWith('/sendVideo') && c.text.includes('@chan')).text, /utm_source=telegram/);
    assert.match(m.calls.find(c => c.url.endsWith('/IG1/media')).text, /link\+in\+bio/);
  } finally { await m.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('platform failure: partial status; total failure leaves question retryable; second run moves on', async () => {
  const m = await start((c, b) => c.url.includes('video_reels') ? { status: 400, json: { error: { message: 'Permissions error' } } } : routes(c, b));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-'));
  try {
    let r = await main(['--count', '1'], env(m.base, tmp, { AUTO_PUBLISH: 'true', PLATFORMS: 'telegram,facebook' }));
    assert.strictEqual(r.made, 1);
    const h1 = history(tmp)[0];
    assert.strictEqual(h1.status, 'partial'); assert.match(h1.errors.facebook, /Permissions error/);
    const alert = m.calls.find(c => c.url.endsWith('/sendMessage'));              // owner is told about the failure
    assert.ok(alert, 'owner alert sent'); assert.match(alert.text, /"chat_id":"111"/); assert.match(alert.text, /Permissions error/);
    r = await main(['--count', '1'], env(m.base, tmp, { AUTO_PUBLISH: 'true', PLATFORMS: 'facebook' }));
    assert.strictEqual(r.made, 0); assert.strictEqual(r.errors > 0, true);
    const h = history(tmp);
    assert.strictEqual(h[h.length - 1].status, 'error');                       // not marked used
    r = await main(['--count', '1'], env(m.base, tmp, { AUTO_PUBLISH: 'true', PLATFORMS: 'telegram' }));
    assert.notStrictEqual(history(tmp).at(-1).id, h1.id);                      // no duplicate of the first question
  } finally { await m.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('unconfigured platform is reported, not crashed', async () => {
  const m = await start(routes), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-'));
  try {
    const e = env(m.base, tmp, { AUTO_PUBLISH: 'true', PLATFORMS: 'telegram,youtube' }); delete e.YT_REFRESH_TOKEN;
    await main(['--count', '1'], e);
    const h = history(tmp)[0];
    assert.strictEqual(h.status, 'partial'); assert.strictEqual(h.errors.youtube, 'not configured');
  } finally { await m.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('verifier rejects everything: nothing is rendered or posted, run is flagged as failed', async () => {
  const m = await start((c, b) => { if (c.url.includes(':generateContent') && c.text.includes('strict') && !c.text.includes('Solve this')) return { json: wrap({ correct: false, issue: 'bad' }) }; return routes(c, b); });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-'));
  try {
    const r = await main(['--count', '1'], env(m.base, tmp, { AUTO_PUBLISH: 'true', PLATFORMS: 'telegram' }));
    assert.strictEqual(r.made, 0); assert.ok(r.errors > 0);
    assert.ok(!m.calls.some(c => c.url.endsWith('/sendVideo')));
    assert.ok(history(tmp).every(h => h.status === 'skipped' && h.reason === 'verifier-rejected'));
  } finally { await m.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('quiz mode: preview goes to owner, auto-publish goes to the channel as a quiz poll; reels and quizzes do not share ids', async () => {
  const m = await start(routes), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reels-'));
  try {
    await main(['--quiz', '--count', '1'], env(m.base, tmp));
    let poll = m.calls.find(c => c.url.endsWith('/sendPoll')); let body = JSON.parse(poll.text);
    assert.strictEqual(body.chat_id, '111'); assert.strictEqual(body.type, 'quiz');
    assert.strictEqual(body.options[body.correct_option_id], 'Mercury');
    await main(['--quiz', '--count', '1'], env(m.base, tmp, { AUTO_PUBLISH: 'true' }));
    body = JSON.parse(m.calls.filter(c => c.url.endsWith('/sendPoll')).at(-1).text);
    assert.strictEqual(body.chat_id, '@chan');
    const h = history(tmp);
    assert.deepStrictEqual(h.map(x => x.status), ['previewed', 'published']);
    assert.notStrictEqual(h[0].id, h[1].id);                                    // second quiz is a different question
    await main(['--count', '1'], env(m.base, tmp));                              // a reel can still use a question that had a quiz
    assert.ok(history(tmp).some(x => !x.id.startsWith('quiz:')));
  } finally { await m.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
});
