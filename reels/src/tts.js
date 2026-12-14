'use strict';
const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const run = promisify(execFile);

async function duration(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file]);
  return parseFloat(stdout);
}

async function silence(text, out) {
  const secs = Math.max(2.5, Math.min(9, text.length / 12 + 0.8));
  await run('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', String(secs), '-q:a', '9', out]);
  return { file: out, seconds: secs, silent: true };
}

const providers = {
  // Any local open-source TTS (Piper, Indic Parler-TTS, Coqui...). The text goes through a file, never into the shell string.
  async command(text, lang, out, cfg) {
    if (!cfg.ttsCommand) throw new Error('TTS_COMMAND not set');
    const tf = out + '.txt';
    fs.writeFileSync(tf, text);
    const cmd = cfg.ttsCommand.split('{text_file}').join(JSON.stringify(tf)).split('{out}').join(JSON.stringify(out)).split('{lang}').join(lang);
    await run('sh', ['-c', cmd], { timeout: cfg.ttsTimeoutMs });
  },
  async edge(text, lang, out, cfg) {
    await run('edge-tts', ['--voice', cfg.voices[lang] || cfg.voices.en, '--text', text, '--write-media', out], { timeout: 60000 });
  }
};

// Tries each provider in order; falls back to silence (captions-only video) if all fail.
async function speak(text, lang, out, cfg) {
  for (const name of cfg.ttsProviders) {
    if (name === 'none') break;
    if (!providers[name]) continue;
    try {
      await providers[name](text, lang, out, cfg);
      if (fs.existsSync(out) && fs.statSync(out).size > 500) return { file: out, seconds: await duration(out), silent: false, provider: name };
    } catch (e) {
      if (!speak.warned) speak.warned = new Set();
      if (!speak.warned.has(name)) { console.warn(`TTS "${name}" unavailable (${String(e.message).split('\n')[0]}).`); speak.warned.add(name); }
    }
  }
  return silence(text, out);
}
module.exports = { speak, duration };
