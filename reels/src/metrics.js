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

function report(history) {
  const rows = [];
  for (const [course, a] of courseStats(history)) rows.push({ course, videos: a.n, avgViews: Math.round(Math.expm1(a.sum / a.n)) });
  return rows.sort((a, b) => b.avgViews - a.avgViews);
}
module.exports = { collect, report };
