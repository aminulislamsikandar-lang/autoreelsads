'use strict';
// Turns one question into (a) a short video script or (b) a Telegram quiz.
// Uses Gemini (free tier). Answers are checked by a second, strict AI pass before anything is posted.

const LANG = {
  as: 'Assamese, written in Assamese script (use the Assamese letter ৰ and ৱ, not Bengali spellings)',
  en: 'simple, clear English'
};
const CTA = {
  as: { speak: 'সম্পূৰ্ণ উত্তৰ Orbit Tutorial এপত পাব', title: 'সম্পূৰ্ণ উত্তৰ', sub: 'Orbit Tutorial এপত পাব' },
  en: { speak: 'Get the full answer in the Orbit Tutorial app', title: 'Full answer', sub: 'in the Orbit Tutorial app' }
};

// ---------- Gemini plumbing ----------
function parseJson(raw) {
  const txt = String(raw || '').replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(txt); } catch { return null; }
}

async function gemini(prompt, cfg, parse, fetchImpl = fetch, opts = {}) {
  const { keys, base } = cfg.gemini;
  const models = opts.models || cfg.gemini.models;
  let lastErr;
  for (const model of models) {
    for (const key of keys) {
      try {
        const call = () => fetchImpl(`${base}/v1beta/models/${model}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: opts.temperature ?? 0.3 }
          })
        });
        let r = await call();
        if ((r.status === 429 || r.status >= 500) && cfg.gemini.retryMs >= 0) {      // free tier rate limit: wait once, try again
          await new Promise(res => setTimeout(res, cfg.gemini.retryMs));
          r = await call();
        }
        if (!r.ok) { lastErr = new Error(`Gemini ${model} HTTP ${r.status}`); continue; }
        const data = await r.json();
        const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
        const parsed = parse(text);
        if (parsed) return parsed;
        lastErr = new Error(`Gemini ${model}: unusable answer`);
      } catch (e) { lastErr = e; }
    }
  }
  throw lastErr || new Error('No Gemini key configured');
}

// ---------- answer script ----------
function buildPrompt(q) {
  return `You write a 30-second educational short video for Assam board (SEBA) school students.
Class ${q.classNo}, subject: ${q.subject}, chapter: ${q.chapterTitle}.
Question: ${q.text}
${q.context ? `Chapter notes (use only if relevant):\n${q.context}\n` : ''}
Write the answer in ${LANG[q.lang]}. Keep formulae, chemical equations and technical terms standard.
Return ONLY JSON: {"confident": true|false, "steps": [3 or 4 strings, each one idea, under 110 characters], "tip": "optional one-line exam tip under 90 characters or empty string"}
Set "confident" to false if the question needs a figure, table or data you do not have, or if you are not sure the answer is textbook-correct.`;
}

function parseAnswer(raw) {
  const j = parseJson(raw);
  if (!j || !Array.isArray(j.steps)) return null;
  const steps = j.steps.map(s => String(s || '').trim()).filter(Boolean);
  if (steps.length < 2 || steps.length > 5 || steps.some(s => s.length > 160)) return null;
  return { confident: j.confident !== false, steps: steps.slice(0, 4), tip: String(j.tip || '').trim().slice(0, 100) };
}

function buildVerifyPrompt(q, a) {
  return `You are a strict ${q.subject} teacher for Assam board (SEBA) Class ${q.classNo}. Check this proposed answer.
Question: ${q.text}
Proposed answer steps:
${a.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}
${a.tip ? `Tip: ${a.tip}` : ''}
Return ONLY JSON: {"correct": true|false, "issue": "short reason if false"}
Say correct=true only if every step is factually accurate and the answer is complete enough for a board exam.`;
}
function parseVerdict(raw) {
  const j = parseJson(raw);
  return j && typeof j.correct === 'boolean' ? { correct: j.correct, issue: String(j.issue || '') } : null;
}

// ---------- tracked links, hashtags, countdown ----------
const HASHTAGS = (q, cfg) => [
  '#Assam', '#SEBA', `#Class${q.classNo}`, `#${String(q.subject).replace(/\W+/g, '')}`,
  ...(String(q.classNo) === '10' ? ['#HSLC'] : []), ...(cfg.extraTags || []), '#Shorts'
].slice(0, 8);

function daysLeft(cfg, now = Date.now()) {
  if (!cfg.examDate) return null;
  const t = Date.parse(cfg.examDate + 'T00:00:00+05:30');
  if (isNaN(t)) return null;
  const d = Math.ceil((t - now) / 86400000);
  return d > 0 && d <= 365 ? d : null;
}

// Each platform gets its own tracked link so you can see which one brings students (UTM works with the GA already on your site).
function fillUrl(caption, cfg, platform) {
  const host = cfg.appUrl.replace(/^https?:\/\//, '');
  if (platform === 'instagram') return caption.replace('{URL}', `${host} (link in bio)`);
  const sep = cfg.appUrl.includes('?') ? '&' : '?';
  return caption.replace('{URL}', `${cfg.appUrl}${sep}utm_source=${platform}&utm_medium=reel&utm_campaign=orbit-reels`);
}

function toScenes(q, answer, cfg, now = Date.now()) {
  const d = daysLeft(cfg, now);
  const meta = {
    classLabel: `CLASS ${q.classNo} • ${String(q.subject).toUpperCase()}`, chapter: q.chapterTitle,
    countdown: d ? `${cfg.examName} • ${d} DAYS LEFT` : ''
  };
  const cta = CTA[q.lang];
  const scenes = [{ kind: 'hook', meta, body: q.text, speak: q.text }];
  (answer?.steps || []).forEach((s, i) => scenes.push({ kind: 'step', meta, n: i + 1, body: s, speak: s }));
  if (answer?.tip) scenes.push({ kind: 'tip', meta, body: answer.tip, speak: answer.tip });
  scenes.push({ kind: 'cta', meta, body: cta.title, sub: cta.sub, url: cfg.appUrl.replace(/^https?:\/\//, ''), channel: cfg.channelUrl.replace(/^https?:\/\//, ''), speak: cta.speak });
  return scenes;
}

async function makeScript(q, cfg, fetchImpl = fetch) {
  let answer = null, mode = 'teaser';
  if (cfg.gemini.keys.length) {
    answer = await gemini(buildPrompt(q), cfg, parseAnswer, fetchImpl);   // throws on failure -> item is retried later
    if (!answer.confident) return { skip: 'ai-not-confident' };
    if (cfg.verify) {
      const v = await gemini(buildVerifyPrompt(q, answer), cfg, parseVerdict, fetchImpl, { models: cfg.gemini.verifyModels, temperature: 0 });
      if (!v.correct) return { skip: 'verifier-rejected', issue: v.issue };
    }
    mode = 'ai';
  }
  const title = `${q.text.slice(0, 80)}${q.text.length > 80 ? '…' : ''}`;
  const caption = [
    q.text,
    answer ? '\n' + answer.steps.map((s, i) => `${i + 1}. ${s}`).join('\n') : '',
    `\n📲 Orbit Tutorial: {URL}`,
    cfg.channelUrl ? `📢 Daily questions: ${cfg.channelUrl}` : null,
    HASHTAGS(q, cfg).join(' ')
  ].filter(x => x !== null).join('\n').trim();
  return { mode, title, caption, scenes: toScenes(q, answer, cfg), lang: q.lang };
}

// ---------- quiz (Telegram quiz poll) ----------
function buildQuizPrompt(q) {
  return `Make ONE multiple-choice question for Assam board (SEBA) Class ${q.classNo} ${q.subject}, chapter "${q.chapterTitle}", based on this exam question:
${q.text}
${q.context ? `Chapter notes (use only if relevant):\n${q.context}\n` : ''}
Write in ${LANG[q.lang]}. Exactly 4 options, exactly one correct, plausible wrong options, each option under 80 characters. Question under 240 characters. Explanation under 150 characters.
Return ONLY JSON: {"confident": true|false, "question": "...", "options": ["...","...","...","..."], "correct": 0, "explanation": "..."} where correct is the index (0-3) of the right option.
Set "confident" to false if you are not sure of the correct answer.`;
}
function parseQuiz(raw) {
  const j = parseJson(raw);
  if (!j || typeof j.question !== 'string' || !Array.isArray(j.options)) return null;
  const options = j.options.map(o => String(o || '').trim());
  if (options.length !== 4 || options.some(o => !o || o.length > 100) || new Set(options).size !== 4) return null;
  if (!Number.isInteger(j.correct) || j.correct < 0 || j.correct > 3) return null;
  const question = j.question.trim(), explanation = String(j.explanation || '').trim();
  if (question.length < 8 || question.length > 290 || explanation.length > 190) return null;
  return { confident: j.confident !== false, question, options, correct: j.correct, explanation };
}
function buildSolvePrompt(z) {
  return `Solve this multiple-choice question as a strict teacher.
Question: ${z.question}
${z.options.map((o, i) => `${i}: ${o}`).join('\n')}
Return ONLY JSON: {"answer": <index 0-3 of the single correct option>}`;
}
function parseSolve(raw) {
  const j = parseJson(raw);
  return j && Number.isInteger(j.answer) && j.answer >= 0 && j.answer <= 3 ? { answer: j.answer } : null;
}

async function makeQuiz(q, cfg, fetchImpl = fetch, rng = Math.random) {
  if (!cfg.gemini.keys.length) throw new Error('Quiz needs GEMINI_API_KEY.');
  const z = await gemini(buildQuizPrompt(q), cfg, parseQuiz, fetchImpl);
  if (!z.confident) return { skip: 'ai-not-confident' };
  const s = await gemini(buildSolvePrompt(z), cfg, parseSolve, fetchImpl, { models: cfg.gemini.verifyModels, temperature: 0 });
  if (s.answer !== z.correct) return { skip: 'solver-disagrees' };          // independent solve must match
  const order = [0, 1, 2, 3];                                                // models like putting the answer first -> shuffle
  for (let i = 3; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const options = order.map(i => z.options[i]);
  return { quiz: { question: z.question, options, correct: order.indexOf(z.correct), explanation: z.explanation } };
}

module.exports = { makeScript, makeQuiz, parseAnswer, parseQuiz, buildPrompt, toScenes, fillUrl, daysLeft };
