#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('./config');
const { loadBank } = require('./bank');
const { pick } = require('./picker');
const { makeScript, makeQuiz, fillUrl } = require('./script');
const { renderVideo } = require('./render');
const { loadHistory, saveHistory } = require('./state');
const { collect, refreshStats, report } = require('./metrics');
const { doctor, printDoctor } = require('./doctor');
const publishers = require('./publishers');

const log = (...a) => console.log(...a);
const arg = (argv, name, d) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };

async function publishAll(cfg, post, problems = []) {
  const results = {}, errors = {};
  for (const name of cfg.platforms) {
    const pub = publishers[name];
    if (!pub) { errors[name] = 'unknown platform'; continue; }
    if (!pub.configured(cfg)) { errors[name] = 'not configured'; continue; }
    try { results[name] = await pub.publish(cfg, { ...post, caption: fillUrl(post.caption, cfg, name) }); log(`  ✔ ${name}`); }
    catch (e) { errors[name] = e.message; problems.push(`${post.id} → ${name}: ${e.message}`); console.error(`  ✘ ${name}: ${e.message}`); }
  }
  return { results, errors };
}

function stats(cfg, bank, history) {
  const used = new Set(history.filter(h => h.status !== 'error').map(h => h.id));
  const by = {};
  bank.forEach(q => { const k = `${q.courseId} (${q.lang})`; by[k] = by[k] || { total: 0, left: 0 }; by[k].total++; if (!used.has(q.id)) by[k].left++; });
  Object.entries(by).forEach(([k, v]) => log(`${k.padEnd(28)} total ${String(v.total).padStart(4)}  left ${String(v.left).padStart(4)}`));
  log(`TOTAL eligible ${bank.length}, left ${Object.values(by).reduce((s, v) => s + v.left, 0)}`);
}

async function runReels({ cfg, bank, history, count, dry, problems }) {
  log(`Mode: ${dry ? 'DRY-RUN' : cfg.autoPublish ? 'AUTO-PUBLISH → ' + cfg.platforms.join(',') : 'PREVIEW only (AUTO_PUBLISH=false)'}`);
  log(`AI: ${cfg.gemini.keys.length ? 'Gemini' + (cfg.verify ? ' + verifier' : '') : 'none (teaser videos)'} | voice: ${cfg.ttsProviders.join('>')} | animation: ${cfg.animate}`);
  const skip = new Set();
  let made = 0, errors = 0, guard = 0, skipped = 0;
  while (made < count && guard++ < count * 6) {
    const q = pick(bank, history, skip, { bandit: cfg.bandit });
    if (!q) { log('No unused questions left for this filter.'); break; }
    log(`\n[${made + 1}/${count}] ${q.id} · class ${q.classNo} ${q.subject} · ${q.lang}`);
    try {
      const script = await makeScript(q, cfg);
      if (script.skip) {
        log(`  skipped (${script.skip}${script.issue ? ': ' + script.issue : ''})`);
        if (!dry) history.push({ id: q.id, course: q.courseId, at: new Date().toISOString(), status: 'skipped', reason: script.skip });
        skip.add(q.id); skipped++; continue;
      }
      const videoPath = path.join(cfg.outDir, `${q.id}.mp4`);
      const v = await renderVideo({ scenes: script.scenes, lang: script.lang, outFile: videoPath }, cfg);
      log(`  video ${v.seconds.toFixed(1)}s${v.silent ? ' (captions only, no voice)' : ''} → ${videoPath}`);
      const post = { id: q.id, title: script.title, caption: script.caption, videoPath };
      if (dry) { made++; skip.add(q.id); continue; }

      const entry = { id: q.id, course: q.courseId, at: new Date().toISOString(), mode: script.mode, seconds: Math.round(v.seconds), silent: v.silent, results: {}, errors: {} };
      if (publishers.telegram.previewConfigured(cfg)) {
        try { entry.results.preview = await publishers.telegram.preview(cfg, { ...post, caption: fillUrl(post.caption, cfg, 'preview') }); log('  ✔ preview sent to owner'); }
        catch (e) { entry.errors.preview = e.message; console.error('  ✘ preview:', e.message); }
      }
      if (cfg.autoPublish) {
        const r = await publishAll(cfg, post, problems);
        Object.assign(entry.results, r.results); Object.assign(entry.errors, r.errors);
        const okN = Object.keys(r.results).length, badN = Object.keys(r.errors).filter(k => k !== 'preview').length;
        entry.status = okN && !badN ? 'published' : okN ? 'partial' : 'error';   // 'error' => question is retried later
      } else entry.status = 'previewed';
      history.push(entry); saveHistory(cfg.stateDir, history);
      if (entry.status === 'error') { errors++; skip.add(q.id); } else made++;
    } catch (e) {
      errors++; skip.add(q.id); problems.push(`${q.id}: ${e.message}`); console.error(`  ✘ ${e.message}`);
    }
  }
  if (!dry) saveHistory(cfg.stateDir, history);
  if (!made && !errors && skipped) { console.error(`All ${skipped} candidate questions were skipped (AI unsure or verifier rejected). Check the AI key/model.`); errors = 1; problems.push(`all ${skipped} candidates skipped (AI unsure / verifier rejected)`); }
  return { made, errors };
}

// Daily quiz polls for the Telegram channel (history ids are prefixed "quiz:" so they never collide with reels).
async function runQuiz({ cfg, bank, history, count, dry, problems }) {
  log(`Quiz mode: ${dry ? 'DRY-RUN' : cfg.autoPublish ? 'AUTO-PUBLISH → telegram channel' : 'PREVIEW only (owner chat)'}`);
  const quizHist = () => history.filter(h => h.id.startsWith('quiz:')).map(h => ({ ...h, id: h.id.slice(5) }));
  const skip = new Set();
  let made = 0, errors = 0, guard = 0;
  while (made < count && guard++ < count * 6) {
    const q = pick(bank, quizHist(), skip, { bandit: false });
    if (!q) { log('No unused questions left for quizzes.'); break; }
    log(`\n[quiz ${made + 1}/${count}] ${q.id} · ${q.subject} · ${q.lang}`);
    try {
      const r = await makeQuiz(q, cfg);
      if (r.skip) {
        log(`  skipped (${r.skip})`);
        if (!dry) history.push({ id: 'quiz:' + q.id, course: q.courseId, at: new Date().toISOString(), status: 'skipped', reason: r.skip });
        skip.add(q.id); continue;
      }
      if (dry) { log('  ' + JSON.stringify(r.quiz)); made++; skip.add(q.id); continue; }
      const entry = { id: 'quiz:' + q.id, course: q.courseId, at: new Date().toISOString(), results: {}, errors: {} };
      try {
        if (cfg.autoPublish) { entry.results.telegram = await publishers.telegram.quizPublish(cfg, r.quiz); entry.status = 'published'; }
        else { entry.results.preview = await publishers.telegram.quizPreview(cfg, r.quiz); entry.status = 'previewed'; }
        log('  ✔ sent');
      } catch (e) { entry.errors.telegram = e.message; entry.status = 'error'; problems.push(`quiz ${q.id} → telegram: ${e.message}`); console.error('  ✘', e.message); }
      history.push(entry); saveHistory(cfg.stateDir, history);
      if (entry.status === 'error') { errors++; skip.add(q.id); } else made++;
    } catch (e) { errors++; skip.add(q.id); problems.push(`quiz ${q.id}: ${e.message}`); console.error(`  ✘ ${e.message}`); }
  }
  if (!dry) saveHistory(cfg.stateDir, history);
  return { made, errors };
}

async function main(argv = process.argv.slice(2), env = process.env) {
  const cfg = loadConfig(env);
  const count = Number(arg(argv, '--count', 1)) || 1;
  const dry = argv.includes('--dry-run');
  if (argv.includes('--doctor')) { const out = await doctor(cfg); printDoctor(out, log); return { made: 0, errors: out.some(x => !x.ok && x.level === 'required') ? 1 : 0 }; }
  const bank = loadBank(cfg);
  const history = loadHistory(cfg.stateDir);
  const problems = [];
  let res;

  if (argv.includes('--stats')) { stats(cfg, bank, history); return { made: 0, errors: 0 }; }
  if (argv.includes('--metrics')) {
    const r = await collect(cfg, history);
    log(r.note || `metrics updated for ${r.updated} videos`);
    const st = await refreshStats(cfg, history);
    log(`dashboard views/likes refreshed: ${st.updated}`);
    st.errors.slice(0, 5).forEach(e => console.error('  ✘', e));
    if (!dry) saveHistory(cfg.stateDir, history);
    report(history).forEach(x => log(`${x.course.padEnd(22)} videos ${String(x.videos).padStart(3)}  avg views ~${x.avgViews}`));
    return { made: 0, errors: 0 };
  }
  res = argv.includes('--quiz') ? await runQuiz({ cfg, bank, history, count, dry, problems }) : await runReels({ cfg, bank, history, count, dry, problems });
  if (problems.length && !dry && await publishers.telegram.notify(cfg, `⚠️ Orbit Reels: ${problems.length} problem(s)\n` + problems.slice(0, 4).join('\n'))) log('  (alert sent to owner)');
  const summary = `${argv.includes('--quiz') ? 'Quiz' : 'Reels'} run: ${res.made} made, ${res.errors} errors`;
  log(`\n${summary}`);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `### ${summary}\n`);
  return res;
}

if (require.main === module) main().then(r => process.exit(r.made === 0 && r.errors > 0 ? 1 : 0)).catch(e => { console.error(e); process.exit(1); });
module.exports = { main };
