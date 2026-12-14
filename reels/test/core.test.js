'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { loadConfig } = require('../src/config');
const { loadBank } = require('../src/bank');
const { pick } = require('../src/picker');
const { parseAnswer, parseQuiz, makeScript, makeQuiz, fillUrl, daysLeft, toScenes } = require('../src/script');

const cfg = (extra = {}) => loadConfig({ BANK_DIR: path.join(__dirname, 'fixtures'), CLASSES: '10', ...extra });

test('bank: class filter, language, figure/locked/excluded-subject filtering', () => {
  const bank = loadBank(cfg());
  const ids = bank.map(q => q.id).sort();
  assert.deepStrictEqual(ids, ['m1', 't1', 't2']);          // fig1 (figure), arabic, class 6, locked all dropped
  assert.strictEqual(bank.find(q => q.id === 't1').lang, 'as');
  assert.strictEqual(bank.find(q => q.id === 'm1').lang, 'en');
});

test('picker: rotates courses, skips used, ignores errors', () => {
  const bank = loadBank(cfg());
  let h = [];
  const a = pick(bank, h); assert.ok(a);
  h.push({ id: a.id, course: a.courseId, status: 'published' });
  const b = pick(bank, h); assert.notStrictEqual(b.courseId, a.courseId);     // other course goes next
  h.push({ id: b.id, course: b.courseId, status: 'previewed' });
  const c = pick(bank, h); assert.strictEqual(c.courseId, a.courseId);        // back to the first, next question
  assert.notStrictEqual(c.id, a.id);
  h.push({ id: c.id, course: c.courseId, status: 'error' });
  assert.strictEqual(pick(bank, h).id, c.id);                                  // errors are retried
  assert.strictEqual(pick(bank, [...h, { id: c.id, status: 'skipped' }].filter(x => x.status !== 'error'), new Set(['t1', 't2', 'm1'])), null);
});

test('script: parseAnswer handles fences, rejects bad shapes', () => {
  assert.deepStrictEqual(parseAnswer('```json\n{"confident":true,"steps":["a","b","c"],"tip":""}\n```').steps, ['a', 'b', 'c']);
  assert.strictEqual(parseAnswer('not json'), null);
  assert.strictEqual(parseAnswer('{"steps":["only one"]}'), null);
  assert.strictEqual(parseAnswer(JSON.stringify({ steps: ['a', 'x'.repeat(200)] })), null);
});

const reply = obj => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }) });
const route = ({ answer, verdict = { correct: true, issue: '' }, quiz, solve }) => async (url, opts) => {
  const b = String(opts.body);
  if (b.includes('Solve this')) return reply(solve);
  if (b.includes('multiple-choice question for')) return reply(quiz);
  if (b.includes('strict')) return reply(verdict);
  return reply(answer);
};
const ANSWER = { confident: true, steps: ['s1', 's2', 's3'], tip: 'tip' };

test('script: teaser mode without key; ai mode builds hook/steps/cta; not-confident skips; failure throws', async () => {
  const q = loadBank(cfg()).find(x => x.id === 't1');
  const t = await makeScript(q, cfg());
  assert.strictEqual(t.mode, 'teaser');
  assert.deepStrictEqual(t.scenes.map(s => s.kind), ['hook', 'cta']);

  const ai = await makeScript(q, cfg({ GEMINI_API_KEY: 'k' }), route({ answer: ANSWER }));
  assert.deepStrictEqual(ai.scenes.map(s => s.kind), ['hook', 'step', 'step', 'step', 'tip', 'cta']);
  assert.match(ai.caption, /#Class10/);

  const unsure = route({ answer: { confident: false, steps: ['a', 'b'] } });
  assert.strictEqual((await makeScript(q, cfg({ GEMINI_API_KEY: 'k' }), unsure)).skip, 'ai-not-confident');

  const down = async () => ({ ok: false, status: 429 });
  await assert.rejects(makeScript(q, cfg({ GEMINI_API_KEY: 'k', GEMINI_RETRY_MS: '0' }), down), /Gemini/);
});

test('verifier: wrong answers are never posted; VERIFY=false bypasses; verifier outage retries later', async () => {
  const q = loadBank(cfg()).find(x => x.id === 't1');
  const k = cfg({ GEMINI_API_KEY: 'k', GEMINI_RETRY_MS: '0' });
  const bad = await makeScript(q, k, route({ answer: ANSWER, verdict: { correct: false, issue: 'step 2 is wrong' } }));
  assert.strictEqual(bad.skip, 'verifier-rejected'); assert.strictEqual(bad.issue, 'step 2 is wrong');
  const off = await makeScript(q, cfg({ GEMINI_API_KEY: 'k', VERIFY: 'false' }), route({ answer: ANSWER, verdict: { correct: false } }));
  assert.strictEqual(off.mode, 'ai');
  const flaky = async (u, o) => String(o.body).includes('strict') ? { ok: false, status: 503 } : reply(ANSWER);
  await assert.rejects(makeScript(q, k, flaky), /Gemini/);
});

test('quiz: independent solve must agree, options are shuffled with the right answer tracked', async () => {
  const q = loadBank(cfg()).find(x => x.id === 't1');
  const k = cfg({ GEMINI_API_KEY: 'k' });
  const quiz = { confident: true, question: 'Which gas burns with a pop sound?', options: ['Hydrogen', 'Oxygen', 'Nitrogen', 'Helium'], correct: 0, explanation: 'Hydrogen is explosive.' };
  const r = await makeQuiz(q, k, route({ quiz, solve: { answer: 0 } }), () => 0.9);
  assert.deepStrictEqual([...r.quiz.options].sort(), [...quiz.options].sort());
  assert.strictEqual(r.quiz.options[r.quiz.correct], 'Hydrogen');
  assert.strictEqual((await makeQuiz(q, k, route({ quiz, solve: { answer: 2 } }))).skip, 'solver-disagrees');
  assert.strictEqual(parseQuiz(JSON.stringify({ ...quiz, options: ['a', 'a', 'b', 'c'] })), null);   // duplicate options rejected
  assert.strictEqual(parseQuiz(JSON.stringify({ ...quiz, correct: 4 })), null);
  await assert.rejects(makeQuiz(q, cfg(), route({})), /GEMINI_API_KEY/);
});

test('growth: per-platform tracked links, exam countdown, channel CTA, HSLC tag', async () => {
  const c = cfg({ APP_URL: 'https://x.web.app', CHANNEL_URL: 'https://t.me/orbit', EXAM_DATE: '2027-02-10', EXAM_NAME: 'HSLC' });
  assert.strictEqual(fillUrl('go {URL}', c, 'youtube'), 'go https://x.web.app?utm_source=youtube&utm_medium=reel&utm_campaign=orbit-reels');
  assert.strictEqual(fillUrl('go {URL}', c, 'instagram'), 'go x.web.app (link in bio)');
  const now = Date.parse('2026-12-13T10:00:00+05:30');
  assert.strictEqual(daysLeft(c, now), 59);
  assert.strictEqual(daysLeft(cfg({ EXAM_DATE: '2020-01-01' }), now), null);   // past date -> no badge
  assert.strictEqual(daysLeft(cfg(), now), null);
  const q = loadBank(cfg()).find(x => x.id === 't1');
  const scenes = toScenes(q, null, c, now);
  assert.strictEqual(scenes[0].meta.countdown, 'HSLC • 59 DAYS LEFT');
  assert.strictEqual(scenes.at(-1).channel, 't.me/orbit');
  const s = await makeScript(q, c);
  assert.match(s.caption, /#HSLC/); assert.match(s.caption, /t\.me\/orbit/); assert.match(s.caption, /\{URL\}/);
});

test('gemini: one retry after a 429/503, then success; gives up cleanly if it keeps failing', async () => {
  const q = loadBank(cfg()).find(x => x.id === 't1');
  let n = 0;
  const flaky = async (u, o) => (++n === 1 ? { ok: false, status: 429 } : route({ answer: ANSWER })(u, o));
  const r = await makeScript(q, cfg({ GEMINI_API_KEY: 'k', GEMINI_RETRY_MS: '0' }), flaky);
  assert.strictEqual(r.mode, 'ai'); assert.ok(n >= 3);                         // 429, retry ok, then verifier
  let calls = 0;
  const dead = async () => { calls++; return { ok: false, status: 503 }; };
  await assert.rejects(makeScript(q, cfg({ GEMINI_API_KEY: 'k', GEMINI_RETRY_MS: '0' }), dead), /503/);
  assert.strictEqual(calls, 2);                                                  // exactly one retry
});
