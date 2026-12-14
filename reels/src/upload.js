'use strict';
// Publish a video the owner uploaded from the dashboard to the platforms they ticked.
const fs = require('fs');
const { loadConfig } = require('./config');
const publishers = require('./publishers');
const { loadHistory, saveHistory } = require('./state');

async function upload(env = process.env, pubs = publishers) {
  const cfg = loadConfig(env);
  const videoPath = env.UPLOAD_FILE;
  if (!videoPath || !fs.existsSync(videoPath)) throw new Error('Uploaded video not found.');
  const title = (env.UPLOAD_TITLE || 'Orbit Tutorial').trim();
  const post = { id: env.UPLOAD_ID, title, caption: (env.UPLOAD_CAPTION || title).trim(), videoPath };
  const entry = { id: post.id, course: 'upload', at: new Date().toISOString(), mode: 'upload', results: {}, errors: {} };
  for (const name of cfg.platforms) {
    const p = pubs[name];
    try {
      if (!p) throw new Error('unknown platform');
      if (!p.configured(cfg)) throw new Error('keys not set in GitHub Secrets');
      entry.results[name] = await p.publish(cfg, post);
      console.log(`✔ ${name}`);
    } catch (e) { entry.errors[name] = e.message; console.error(`✘ ${name}: ${e.message}`); }
  }
  const okN = Object.keys(entry.results).length, badN = Object.keys(entry.errors).length;
  entry.status = okN && !badN ? 'published' : okN ? 'partial' : 'error';
  const history = loadHistory(cfg.stateDir);
  history.push(entry); saveHistory(cfg.stateDir, history);
  return entry;
}

if (require.main === module) upload().then(e => process.exit(e.status === 'published' ? 0 : 1)).catch(e => { console.error(e.message); process.exit(1); });
module.exports = { upload };
