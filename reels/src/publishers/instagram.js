'use strict';
const fs = require('fs');
const { ok, sleep } = require('./http');

// Instagram Reel via resumable upload (no public URL needed): create container -> upload bytes -> wait -> publish.
async function publish(cfg, post) {
  const m = cfg.meta, form = o => new URLSearchParams({ ...o, access_token: m.token });
  const c = await (await ok(await fetch(`${m.base}/${m.igUserId}/media`, {
    method: 'POST',
    body: form({ media_type: 'REELS', upload_type: 'resumable', caption: post.caption.slice(0, 2200), share_to_feed: 'true' })
  }), 'Instagram container')).json();
  if (!c.id) throw new Error('Instagram did not return a container id.');
  const uploadUrl = c.uri || `https://rupload.facebook.com/ig-api-upload/${c.id}`;
  const bytes = fs.readFileSync(post.videoPath);
  await ok(await fetch(uploadUrl, {
    method: 'POST', body: bytes,
    headers: { Authorization: `OAuth ${m.token}`, offset: '0', file_size: String(bytes.length) }
  }), 'Instagram upload');
  let state = 'IN_PROGRESS';
  for (let n = 0; n < 40 && state !== 'FINISHED'; n++) {
    await sleep(cfg.pollMs);
    const s = await (await ok(await fetch(`${m.base}/${c.id}?fields=status_code&access_token=${encodeURIComponent(m.token)}`), 'Instagram status')).json();
    state = s.status_code;
    if (state === 'ERROR' || state === 'EXPIRED') throw new Error(`Instagram processing: ${state}`);
  }
  if (state !== 'FINISHED') throw new Error('Instagram processing timed out.');
  const p = await (await ok(await fetch(`${m.base}/${m.igUserId}/media_publish`, { method: 'POST', body: form({ creation_id: c.id }) }), 'Instagram publish')).json();
  return { mediaId: p.id };
}
module.exports = { name: 'instagram', configured: cfg => !!(cfg.meta.token && cfg.meta.igUserId), publish };
