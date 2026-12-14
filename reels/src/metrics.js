'use strict';
const { ok } = require('./publishers/http');
const { courseStats } = require('./picker');

// Fetch public YouTube view counts for videos older than METRICS_AGE_HOURS and store them in history.
async function collect(cfg, history, fetchImpl = fetch, now = Date.now()) {
  const y = cfg.youtube;
  if (!y.apiKey) return { updated: 0, note: 'YT_API_KEY not set, skipping metrics' };
  const due = history.filter(h => h.results?.youtube?.videoId && !h.metrics && now - Date.parse(h.at) >= cfg.metricsAgeHours * 3600e3);
  let updated = 0;
  for (let i = 0; i < due.length; i += 50) {
    const batch = due.slice(i, i + 50);
    const ids = batch.map(h => h.results.youtube.videoId).join(',');
    const res = await ok(await fetchImpl(`${y.dataBase}/youtube/v3/videos?part=statistics&id=${ids}`, { headers: { 'x-goog-api-key': y.apiKey } }), 'YouTube stats');
    const items = new Map(((await res.json()).items || []).map(it => [it.id, it.statistics || {}]));
    for (const h of batch) {
      const st = items.get(h.results.youtube.videoId);
      if (!st) continue;
      h.metrics = { views: Number(st.viewCount || 0), likes: Number(st.likeCount || 0), at: new Date(now).toISOString() };
      updated++;
    }
  }
  return { updated };
}

// Views and likes per platform for posted videos (last 90 days), shown on the dashboard in h.stats.
async function refreshStats(cfg, history, fetchImpl = fetch, now = Date.now()) {
  const y = cfg.youtube, mt = cfg.meta, errors = [];
  const get = async (url, headers) => (await ok(await fetchImpl(url, { headers }), 'stats')).json();
  const graph = path => get(`${mt.base}/${path}`, { Authorization: `Bearer ${mt.token}` });
  const insight = async path => (await graph(path)).data?.[0]?.values?.[0]?.value;
  const readers = {
    youtube: y.apiKey && (async r => {
      const s = (await get(`${y.dataBase}/youtube/v3/videos?part=statistics&id=${r.videoId}`, { 'x-goog-api-key': y.apiKey })).items?.[0]?.statistics;
      return s && { views: s.viewCount, likes: s.likeCount };
    }),
    instagram: mt.token && (async r => ({ views: await insight(`${r.mediaId}/insights?metric=views`), likes: (await graph(`${r.mediaId}?fields=like_count`)).like_count })),
    facebook: mt.token && (async r => ({ views: await insight(`${r.videoId}/video_insights?metric=blue_reels_play_count`), likes: (await graph(`${r.videoId}?fields=likes.summary(true).limit(0)`)).likes?.summary?.total_count }))
  };
  let updated = 0;
  for (const h of history) {
    if (now - Date.parse(h.at) > 90 * 864e5) continue;
    for (const [name, read] of Object.entries(readers)) {
      const r = h.results?.[name];
      if (!read || !(r?.videoId || r?.mediaId)) continue;
      try {
        const s = await read(r);
        if (!s) continue;
        h.stats = { ...h.stats, [name]: { views: Number(s.views || 0), likes: Number(s.likes || 0), at: new Date(now).toISOString() } };
        updated++;
      } catch (e) { errors.push(`${name} ${h.id}: ${e.message.slice(0, 160)}`); }
    }
  }
  return { updated, errors };
}

function report(history) {
  const rows = [];
  for (const [course, a] of courseStats(history)) rows.push({ course, videos: a.n, avgViews: Math.round(Math.expm1(a.sum / a.n)) });
  return rows.sort((a, b) => b.avgViews - a.avgViews);
}
module.exports = { collect, refreshStats, report };
