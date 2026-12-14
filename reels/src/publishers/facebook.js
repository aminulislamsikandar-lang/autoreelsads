'use strict';
const fs = require('fs');
const { ok } = require('./http');

// Facebook Page Reel: start -> upload bytes -> finish (published).
async function publish(cfg, post) {
  const m = cfg.meta, form = o => new URLSearchParams({ ...o, access_token: m.token });
  const start = await (await ok(await fetch(`${m.base}/${m.pageId}/video_reels`, { method: 'POST', body: form({ upload_phase: 'start' }) }), 'Facebook reel start')).json();
  if (!start.video_id || !start.upload_url) throw new Error('Facebook did not return an upload URL (check Page permissions).');
  const bytes = fs.readFileSync(post.videoPath);
  await ok(await fetch(start.upload_url, {
    method: 'POST', body: bytes,
    headers: { Authorization: `OAuth ${m.token}`, offset: '0', file_size: String(bytes.length) }
  }), 'Facebook reel upload');
  const fin = await (await ok(await fetch(`${m.base}/${m.pageId}/video_reels`, {
    method: 'POST', body: form({ upload_phase: 'finish', video_id: start.video_id, video_state: 'PUBLISHED', description: post.caption.slice(0, 2000) })
  }), 'Facebook reel finish')).json();
  return { videoId: start.video_id, result: fin };
}
module.exports = { name: 'facebook', configured: cfg => !!(cfg.meta.token && cfg.meta.pageId), publish };
