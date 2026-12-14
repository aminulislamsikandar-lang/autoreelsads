'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadConfig } = require('../src/config');
const { pick } = require('../src/picker');
const { collect, report } = require('../src/metrics');
const { start } = require('./mock');
const { speak } = require('../src/tts');
const { renderVideo } = require('../src/render');

// small seeded RNG so the bandit tests are deterministic
const seeded = s => () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
const bank = ['a', 'b', 'c'].flatMap(c => Array.from({ length: 300 }, (_, i) => ({ id: `${c}${i}`, courseId: `course-${c}` })));

test('bandit: before enough data it rotates courses; after data it favours the course students watch, but still explores', () => {
  const h = [];
  const rng = seeded(7);
  const first = [0, 1, 2].map(() => { const q = pick(bank, h, new Set(), { rng }); h.push({ id: q.id, course: q.courseId, status: 'published' }); return q.courseId; });
  assert.strictEqual(new Set(first).size, 3);                                  // LRU rotation cold start

  const views = { 'course-a': 20, 'course-b': 4000, 'course-c': 150 };
  const hist = [];
  for (let i = 0; i < 30; i++) { const c = ['course-a', 'course-b', 'course-c'][i % 3]; hist.push({ id: `old${i}`, course: c, status: 'published', metrics: { views: views[c] + (i % 5) } }); }
  const counts = { 'course-a': 0, 'course-b': 0, 'course-c': 0 };
  for (let i = 0; i < 400; i++) { const q = pick(bank, hist, new Set(), { rng }); counts[q.courseId]++; }
  assert.ok(counts['course-b'] > 250, JSON.stringify(counts));                 // winner gets most
  assert.ok(counts['course-a'] > 5 && counts['course-c'] > 5, JSON.stringify(counts));   // nobody starved
  const off = new Set(Array.from({ length: 60 }, () => pick(bank, hist, new Set(), { rng, bandit: false }).courseId));
  assert.ok(off.size >= 1);                                                    // BANDIT=false path still works
});

test('metrics: fetches view counts for videos older than 48h only, in batches, and reports per course', async () => {
  const m = await start((c) => {
    if (!c.url.startsWith('/youtube/v3/videos')) return;
    return { json: { items: [{ id: 'Y1', statistics: { viewCount: '1200', likeCount: '30' } }, { id: 'Y2', statistics: { viewCount: '80' } }] } };
  });
  try {
    const cfg = loadConfig({ YT_API_KEY: 'KEY', YT_DATA_BASE: m.base });
    const now = Date.parse('2026-12-13T12:00:00Z');
    const h = [
      { id: 'q1', course: 'c1', at: '2026-12-10T00:00:00Z', results: { youtube: { videoId: 'Y1' } } },
      { id: 'q2', course: 'c2', at: '2026-12-10T00:00:00Z', results: { youtube: { videoId: 'Y2' } } },
      { id: 'q3', course: 'c1', at: '2026-12-13T06:00:00Z', results: { youtube: { videoId: 'Y3' } } },   // too fresh
      { id: 'q4', course: 'c1', at: '2026-12-01T00:00:00Z', results: {} }                                  // not on YouTube
    ];
    const r = await collect(cfg, h, fetch, now);
    assert.strictEqual(r.updated, 2);
    assert.strictEqual(h[0].metrics.views, 1200); assert.strictEqual(h[2].metrics, undefined);
    assert.strictEqual(m.calls.length, 1); assert.strictEqual(m.calls[0].headers['x-goog-api-key'], 'KEY');
    assert.match(m.calls[0].url, /id=Y1,Y2/);
    assert.deepStrictEqual(report(h).map(x => x.course), ['c1', 'c2']);
    assert.strictEqual((await collect(loadConfig({}), h)).updated, 0);        // no key -> skipped quietly
  } finally { await m.close(); }
});

test('tts: command provider runs a local open-source TTS, text goes via file; failures fall back to silence', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tts-'));
  try {
    const ok = loadConfig({ TTS_PROVIDER: 'command', TTS_COMMAND: 'test -s {text_file} && ffmpeg -y -loglevel error -f lavfi -i sine=frequency=440:duration=1.5 {out}' });
    const a = await speak('hello $(rm -rf /) "quoted"', 'en', path.join(tmp, 'a.wav'), ok);
    assert.strictEqual(a.silent, false); assert.strictEqual(a.provider, 'command'); assert.ok(Math.abs(a.seconds - 1.5) < 0.2);
    assert.strictEqual(fs.readFileSync(path.join(tmp, 'a.wav.txt'), 'utf8'), 'hello $(rm -rf /) "quoted"');   // never interpolated into the shell
    const bad = loadConfig({ TTS_PROVIDER: 'command,edge', TTS_COMMAND: 'false' });
    const b = await speak('some text to read', 'en', path.join(tmp, 'b.mp3'), bad);
    assert.strictEqual(b.silent, true); assert.ok(b.seconds >= 2.5);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('render: animated and static versions have the same length, and the video really contains motion', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rend-'));
  const meta = { classLabel: 'CLASS 10 • SCIENCE', chapter: 'Chapter', countdown: 'HSLC • 40 DAYS LEFT' };
  const scenes = [{ kind: 'hook', meta, body: 'What is a covalent bond?', speak: 'What is a covalent bond?' },
    { kind: 'cta', meta, body: 'Full answer', sub: 'in the app', url: 'x.web.app', channel: 't.me/orbit', speak: 'Open the app' }];
  const dur = f => parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());
  try {
    const mk = animate => renderVideo({ scenes, lang: 'en', outFile: path.join(tmp, `${animate}.mp4`) }, loadConfig({ TTS_PROVIDER: 'none', ANIMATE: String(animate) }));
    const a = await mk(true), s = await mk(false);
    assert.ok(Math.abs(dur(a.file) - dur(s.file)) < 0.3, `${dur(a.file)} vs ${dur(s.file)}`);
    // mean absolute pixel difference between two moments of a video (tiny grayscale thumbnails)
    const thumb = (f, t) => execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', f, '-frames:v', '1', '-vf', 'scale=54:96,format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 20 });
    const diff = (f, t1, t2) => { const x = thumb(f, t1), y = thumb(f, t2); let d = 0; for (let i = 0; i < x.length; i++) d += Math.abs(x[i] - y[i]); return d / x.length; };
    assert.ok(diff(a.file, 0.05, 1.5) > 3, 'animated video must change during the intro');
    assert.ok(diff(s.file, 0.05, 1.5) < 1, 'static video must not change');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
