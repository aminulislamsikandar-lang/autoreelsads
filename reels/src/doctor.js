'use strict';
// `npm run doctor`: checks everything the pipeline needs and says exactly what is missing.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const run = promisify(execFile);
const { loadBank } = require('./bank');

async function tool(cmd, args) {
  try { const { stdout, stderr } = await run(cmd, args, { timeout: 15000 }); return { ok: true, detail: String(stdout || stderr).split('\n')[0].slice(0, 70) }; }
  catch (e) { return { ok: false, detail: e.code === 'ENOENT' ? 'not installed' : String(e.message).split('\n')[0].slice(0, 80) }; }
}
const getJson = async (fetchImpl, url, init) => {
  const r = await fetchImpl(url, init);
  let j = {}; try { j = await r.json(); } catch {}
  return { ok: r.ok, status: r.status, j };
};
const errText = x => x.j?.error?.message || x.j?.description || `HTTP ${x.status}`;

async function doctor(cfg, fetchImpl = fetch) {
  const out = [];
  const add = (name, ok, detail, level = 'required') => out.push({ name, ok, detail, level });
  const wants = p => cfg.platforms.includes(p);
  const lvl = p => (cfg.autoPublish && wants(p) ? 'required' : 'optional');

  for (const [n, a] of [['ffmpeg', ['-version']], ['ffprobe', ['-version']]]) { const t = await tool(n, a); add(n, t.ok, t.ok ? t.detail : `${t.detail} (install ffmpeg)`); }
  const fontDir = path.join(cfg.root, 'node_modules', '@fontsource');
  const fonts = ['noto-sans/files/noto-sans-latin-700-normal.woff', 'noto-sans-bengali/files/noto-sans-bengali-bengali-700-normal.woff'];
  const fontsOk = fonts.every(f => fs.existsSync(path.join(fontDir, f)));
  add('fonts (Latin + Assamese)', fontsOk, fontsOk ? 'found' : 'missing: run `npm ci` inside reels/');
  try { const n = require('./bank').loadBank(cfg).length; add('question bank', n > 0, `${n} eligible questions (classes ${cfg.classes.join(',')})`); }
  catch (e) { add('question bank', false, `cannot load questions.js from ${cfg.bankDir}: ${e.message.split('\n')[0]}`); }

  if (cfg.ttsProviders.includes('command')) add('TTS_COMMAND', !!cfg.ttsCommand, cfg.ttsCommand ? 'set' : 'TTS_PROVIDER has "command" but TTS_COMMAND is empty');
  if (cfg.ttsProviders.includes('edge')) { const t = await tool('edge-tts', ['--version']); add('edge-tts voice', t.ok, t.ok ? t.detail : 'not installed: videos will be captions-only (pipx install edge-tts)', 'optional'); }

  if (cfg.gemini.keys.length) {
    try {
      const x = await getJson(fetchImpl, `${cfg.gemini.base}/v1beta/models/${cfg.gemini.models[0]}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.gemini.keys[0] },
        body: JSON.stringify({ contents: [{ parts: [{ text: 'Reply with JSON {"ok":true}' }] }], generationConfig: { responseMimeType: 'application/json' } })
      });
      add(`Gemini (${cfg.gemini.models[0]})`, x.ok, x.ok ? 'key works' : `${errText(x)} (check GEMINI_API_KEY / GEMINI_MODELS)`);
    } catch (e) { add('Gemini', false, e.message); }
  } else add('Gemini', false, 'no GEMINI_API_KEY: only question-only teaser videos, no quizzes', 'optional');

  const t = cfg.telegram;
  if (t.token) {
    const me = await getJson(fetchImpl, `${t.base}/bot${t.token}/getMe`);
    add('Telegram bot', me.ok, me.ok ? `@${me.j.result?.username}` : `${errText(me)} (check TELEGRAM_BOT_TOKEN)`, 'required');
    if (me.ok) {
      for (const [label, id, level] of [['owner chat (preview)', t.ownerChatId, 'optional'], ['channel', t.channelId, lvl('telegram')]]) {
        if (!id) { add(`Telegram ${label}`, false, 'not set', level); continue; }
        const c = await getJson(fetchImpl, `${t.base}/bot${t.token}/getChat?chat_id=${encodeURIComponent(id)}`);
        add(`Telegram ${label}`, c.ok, c.ok ? (c.j.result?.title || c.j.result?.first_name || 'reachable') : `${errText(c)} (${label === 'channel' ? 'add the bot as channel admin' : 'send /start to the bot first'})`, level);
      }
    }
  } else add('Telegram bot', false, 'TELEGRAM_BOT_TOKEN not set (optional: only for Telegram previews, channel and quizzes)', lvl('telegram') === 'required' ? 'required' : 'optional');

  const y = cfg.youtube;
  if (y.clientId && y.clientSecret && y.refreshToken) {
    const x = await getJson(fetchImpl, y.tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: y.clientId, client_secret: y.clientSecret, refresh_token: y.refreshToken, grant_type: 'refresh_token' }) });
    add('YouTube login', x.ok, x.ok ? 'refresh token works (keep the Google OAuth app "In production", else it expires in 7 days)' : `${x.j.error_description || x.j.error || 'HTTP ' + x.status} (run npm run setup:youtube)`, lvl('youtube'));
  } else add('YouTube login', false, 'YT_CLIENT_ID / YT_CLIENT_SECRET / YT_REFRESH_TOKEN not set', lvl('youtube'));
  add('YouTube views (learning loop)', !!y.apiKey, y.apiKey ? 'YT_API_KEY set' : 'YT_API_KEY not set: no view tracking, courses rotate evenly', 'optional');

  const m = cfg.meta;
  if (m.token) {
    const q = id => `${m.base}/${id}?fields=${id === 'me' ? 'id,name' : 'id,name,username'}&access_token=${encodeURIComponent(m.token)}`;
    const me = await getJson(fetchImpl, q('me'));
    add('Meta token', me.ok, me.ok ? me.j.name || me.j.id : `${errText(me)} (run npm run setup:meta)`, lvl('facebook') === 'required' || lvl('instagram') === 'required' ? 'required' : 'optional');
    if (me.ok) {
      if (m.pageId) { const p = await getJson(fetchImpl, q(m.pageId)); add('Facebook Page', p.ok, p.ok ? p.j.name : errText(p), lvl('facebook')); }
      else add('Facebook Page', false, 'META_PAGE_ID not set', lvl('facebook'));
      if (m.igUserId) { const i = await getJson(fetchImpl, q(m.igUserId)); add('Instagram account', i.ok, i.ok ? '@' + (i.j.username || i.j.name) : errText(i), lvl('instagram')); }
      else add('Instagram account', false, 'META_IG_USER_ID not set', lvl('instagram'));
    }
  } else add('Meta token', false, 'META_ACCESS_TOKEN not set (Instagram / Facebook Reels)', lvl('facebook') === 'required' || lvl('instagram') === 'required' ? 'required' : 'optional');

  add('AUTO_PUBLISH', true, cfg.autoPublish ? `ON → ${cfg.platforms.join(', ')}` : cfg.telegram.token ? 'OFF (previews go only to your private Telegram chat)' : 'OFF (download videos from the Actions run artifacts)', 'info');
  return out;
}

function printDoctor(results, log = console.log) {
  for (const r of results) {
    const icon = r.ok ? '✔' : r.level === 'required' ? '✘' : '⚠';
    log(`${icon} ${r.name.padEnd(30)} ${r.detail}`);
  }
  const bad = results.filter(r => !r.ok && r.level === 'required').length;
  log(bad ? `\n${bad} required problem(s) above. Fix those first.` : '\nAll required checks passed.');
}
module.exports = { doctor, printDoctor };
