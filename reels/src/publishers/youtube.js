'use strict';
const fs = require('fs');
const { ok } = require('./http');

async function accessToken(y) {
  const res = await ok(await fetch(y.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: y.clientId, client_secret: y.clientSecret, refresh_token: y.refreshToken, grant_type: 'refresh_token' })
  }), 'YouTube token refresh');
  return (await res.json()).access_token;
}

async function publish(cfg, post) {
  const y = cfg.youtube;
  const bytes = fs.readFileSync(post.videoPath);
  const token = await accessToken(y);
  const meta = {
    snippet: {
      title: `${post.title} #Shorts`.slice(0, 100),
      description: post.caption.slice(0, 4900),
      categoryId: '27',                                   // Education
      tags: ['Assam', 'SEBA', 'Shorts']
    },
    status: { privacyStatus: y.privacy, selfDeclaredMadeForKids: false }
  };
  const init = await ok(await fetch(`${y.uploadBase}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': String(bytes.length)
    },
    body: JSON.stringify(meta)
  }), 'YouTube upload init');
  const loc = init.headers.get('location');
  if (!loc) throw new Error('YouTube did not return an upload URL.');
  const up = await ok(await fetch(loc, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: bytes }), 'YouTube upload');
  const j = await up.json();
  return { videoId: j.id, url: `https://youtube.com/shorts/${j.id}` };
}
module.exports = {
  name: 'youtube',
  configured: cfg => !!(cfg.youtube.clientId && cfg.youtube.clientSecret && cfg.youtube.refreshToken),
  publish
};
