'use strict';
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
const { speak } = require('./tts');
const run = promisify(execFile);

const W = 1080, H = 1920;
const FONT = 'NL, NB, NM';
let fontsReady = false;
function fonts() {
  if (fontsReady) return;
  const f = (pkg, file, name) => {
    const p = path.join(__dirname, '..', 'node_modules', '@fontsource', pkg, 'files', file);
    if (fs.existsSync(p)) GlobalFonts.registerFromPath(p, name);
    else console.warn('font missing:', p);
  };
  f('noto-sans', 'noto-sans-latin-700-normal.woff', 'NL');
  f('noto-sans', 'noto-sans-latin-ext-700-normal.woff', 'NL');
  f('noto-sans', 'noto-sans-greek-700-normal.woff', 'NL');
  f('noto-sans-bengali', 'noto-sans-bengali-bengali-700-normal.woff', 'NB');
  f('noto-sans-math', 'noto-sans-math-latin-400-normal.woff', 'NM');
  fontsReady = true;
}

function wrap(ctx, text, maxW) {
  const words = text.split(/\s+/), lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}
function fit(ctx, text, maxW, maxH, max, min) {
  for (let size = max; size >= min; size -= 2) {
    ctx.font = `700 ${size}px ${FONT}`;
    const lines = wrap(ctx, text, maxW);
    if (lines.length * size * 1.4 <= maxH) return { size, lines };
  }
  ctx.font = `700 ${min}px ${FONT}`;
  return { size: min, lines: wrap(ctx, text, maxW) };
}
function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

let sharedCanvas;                                           // one canvas for every frame: native memory is not freed by the JS GC fast enough
function drawScene(scene, idx, total, lang, progress = 1) {
  fonts();
  const c = sharedCanvas || (sharedCanvas = createCanvas(W, H)), x = c.getContext('2d');
  x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.textAlign = 'left'; x.textBaseline = 'alphabetic';
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0b1437'); g.addColorStop(1, '#1f2f7a');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(45,212,191,0.10)'; x.beginPath(); x.arc(W - 80, 380, 330, 0, Math.PI * 2); x.fill();

  // progress segments
  const gap = 10, segW = (W - 180 - gap * (total - 1)) / total;
  for (let i = 0; i < total; i++) { x.fillStyle = i <= idx ? '#2dd4bf' : 'rgba(255,255,255,0.22)'; rrect(x, 90 + i * (segW + gap), 90, segW, 10, 5); x.fill(); }

  // class/subject chip + chapter
  x.font = `700 36px ${FONT}`;
  const chipW = x.measureText(scene.meta.classLabel).width + 64;
  x.fillStyle = '#2dd4bf'; rrect(x, 90, 170, chipW, 74, 37); x.fill();
  x.fillStyle = '#062a2a'; x.textBaseline = 'middle'; x.fillText(scene.meta.classLabel, 122, 208);
  if (scene.meta.countdown) {                                   // urgency badge next to the class chip
    x.font = `700 32px ${FONT}`;
    const cw = x.measureText(scene.meta.countdown).width + 56;
    x.fillStyle = '#fb923c'; rrect(x, 90 + chipW + 18, 170, cw, 74, 37); x.fill();
    x.fillStyle = '#2b1100'; x.fillText(scene.meta.countdown, 90 + chipW + 18 + 28, 208);
  }
  x.font = `700 34px ${FONT}`; x.fillStyle = 'rgba(255,255,255,0.7)';
  const chap = fit(x, scene.meta.chapter || '', 900, 50, 34, 26);
  x.fillText(chap.lines[0] || '', 90, 290);

  const boxY = 360, boxH = 1040, boxW = 900;
  const ease = 1 - Math.pow(1 - progress, 3);              // content slides up + fades in
  x.save(); x.globalAlpha = ease; x.translate(0, (1 - ease) * 70);
  x.textBaseline = 'alphabetic';
  const labelOf = { hook: lang === 'as' ? 'প্ৰশ্ন' : 'QUESTION', tip: 'EXAM TIP' };
  if (scene.kind === 'cta') {
    x.fillStyle = '#fff'; x.textAlign = 'center';
    const t = fit(x, scene.body, boxW, 260, 110, 60); x.font = `700 ${t.size}px ${FONT}`;
    t.lines.forEach((l, i) => x.fillText(l, W / 2, 700 + i * t.size * 1.35));
    x.fillStyle = '#2dd4bf'; const s = fit(x, scene.sub, boxW, 200, 64, 40); x.font = `700 ${s.size}px ${FONT}`;
    s.lines.forEach((l, i) => x.fillText(l, W / 2, 900 + i * s.size * 1.35));
    x.font = `700 44px ${FONT}`; const uw = x.measureText(scene.url).width + 80;
    x.fillStyle = '#fff'; rrect(x, W / 2 - uw / 2, 1100, uw, 100, 50); x.fill();
    x.fillStyle = '#0b1437'; x.textBaseline = 'middle'; x.fillText(scene.url, W / 2, 1152);
    if (scene.channel) {                                           // second CTA: channel for daily questions
      const label = `${/wa\.me|whatsapp/i.test(scene.channel) ? 'WhatsApp' : 'Telegram'}: ${scene.channel}`;
      x.font = `700 40px ${FONT}`; const cw2 = x.measureText(label).width + 80;
      x.fillStyle = '#2dd4bf'; rrect(x, W / 2 - cw2 / 2, 1240, cw2, 90, 45); x.fill();
      x.fillStyle = '#062a2a'; x.fillText(label, W / 2, 1286);
    }
    x.textAlign = 'left';
  } else {
    let top = boxY;
    if (scene.kind === 'step') {
      x.fillStyle = '#2dd4bf'; x.beginPath(); x.arc(90 + 60, top + 60, 60, 0, Math.PI * 2); x.fill();
      x.fillStyle = '#062a2a'; x.font = `700 70px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(String(scene.n), 150, top + 64); x.textAlign = 'left'; x.textBaseline = 'alphabetic';
      top += 170;
    } else {
      x.fillStyle = '#2dd4bf'; x.font = `700 40px ${FONT}`; x.fillText(labelOf[scene.kind] || '', 90, top + 40); top += 110;
    }
    const avail = boxY + boxH - top;
    const f = fit(x, scene.body, boxW, avail, scene.kind === 'hook' ? 84 : 78, 40);
    const used = f.lines.length * f.size * 1.4;
    const start = top + Math.max(0, (avail - used) / 2) - 40;      // centre the text block in the free area
    x.fillStyle = '#ffffff'; x.font = `700 ${f.size}px ${FONT}`;
    f.lines.forEach((l, i) => x.fillText(l, 90, start + f.size + i * f.size * 1.4));
  }
  x.restore();
  x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  x.fillStyle = 'rgba(255,255,255,0.85)'; x.font = `700 44px ${FONT}`; x.fillText('Orbit Tutorial', W / 2, 1560);
  return c.toBuffer('image/png');
}

async function renderVideo({ scenes, lang, outFile }, cfg) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const tmp = fs.mkdtempSync(path.join(path.dirname(outFile), '.tmp-'));
  try {
    const voiced = [];
    for (let i = 0; i < scenes.length; i++) voiced.push({ scene: scenes[i], audio: await speak(scenes[i].speak, lang, path.join(tmp, `a${i}.mp3`), cfg) });
    const dur = v => v.audio.seconds + 0.6;
    let total = voiced.reduce((s, v) => s + dur(v), 0);
    while (total > cfg.maxSeconds && voiced.length > 3) {            // drop trailing content, keep hook + CTA
      const k = voiced.length - 2; total -= dur(voiced[k]); voiced.splice(k, 1);
    }
    const clips = [];
    for (let i = 0; i < voiced.length; i++) {
      const png = path.join(tmp, `s${i}.png`), clip = path.join(tmp, `c${i}.mp4`);
      const d = dur(voiced[i]);
      fs.writeFileSync(png, drawScene(voiced[i].scene, i, voiced.length, lang));
      const audioArgs = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-r', '30', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-ar', '44100', '-ac', '2', '-b:a', '128k', clip];
      if (cfg.animate) {
        const N = 15;                                                   // 0.5 s slide-in, then hold the final frame
        for (let f = 0; f < N; f++) fs.writeFileSync(path.join(tmp, `f${i}_${String(f).padStart(2, '0')}.png`), drawScene(voiced[i].scene, i, voiced.length, lang, (f + 1) / N));
        await run('ffmpeg', ['-y', '-framerate', '30', '-i', path.join(tmp, `f${i}_%02d.png`),
          '-loop', '1', '-framerate', '30', '-t', (d - N / 30).toFixed(3), '-i', png, '-i', voiced[i].audio.file,
          '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0,format=yuv420p[v];[2:a]aresample=44100,apad[a]',
          '-map', '[v]', '-map', '[a]', '-t', d.toFixed(2), ...audioArgs]);
      } else {
        await run('ffmpeg', ['-y', '-loop', '1', '-framerate', '30', '-i', png, '-i', voiced[i].audio.file,
          '-filter_complex', '[1:a]aresample=44100,apad[a]', '-map', '0:v', '-map', '[a]', '-t', d.toFixed(2), '-tune', 'stillimage', ...audioArgs]);
      }
      clips.push(clip);
    }
    const list = path.join(tmp, 'list.txt');
    fs.writeFileSync(list, clips.map(c => `file '${c}'`).join('\n'));
    await run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', outFile]);
    return { file: outFile, seconds: total, silent: voiced.every(v => v.audio.silent) };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
module.exports = { renderVideo, drawScene };
