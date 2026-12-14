'use strict';
// Chooses the next question.
//  - Until ~10 videos have measured views: rotate courses (least-recently-used first), book order inside a course.
//  - After that: Thompson sampling over courses using log(1+views), so subjects that students actually watch get more videos;
//    20% of picks are a uniformly random course so no course is ever starved.
function normal(rng) {
  const u1 = Math.max(rng(), 1e-9), u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function courseStats(history) {
  const m = new Map();
  for (const h of history) {
    const v = h.metrics && h.metrics.views;
    if (typeof v !== 'number') continue;
    const a = m.get(h.course) || { n: 0, sum: 0 };
    a.n++; a.sum += Math.log1p(v); m.set(h.course, a);
  }
  return m;
}

function pick(bank, history, skip = new Set(), opts = {}) {
  const rng = opts.rng || Math.random;
  const used = new Set(history.filter(h => h.status !== 'error').map(h => h.id));
  const byCourse = new Map();
  for (const q of bank) {
    if (used.has(q.id) || skip.has(q.id)) continue;
    if (!byCourse.has(q.courseId)) byCourse.set(q.courseId, q);
  }
  if (!byCourse.size) return null;

  const stats = courseStats(history);
  const measured = [...stats.values()].reduce((s, a) => s + a.n, 0);
  if (opts.bandit !== false && measured >= (opts.minMeasured ?? 10)) {
    const courses = [...byCourse.keys()];
    if (rng() < (opts.explore ?? 0.2)) return byCourse.get(courses[Math.floor(rng() * courses.length)]);   // explore: any course
    const gm = [...stats.values()].reduce((s, a) => s + a.sum, 0) / measured, K = 3;   // prior: global mean, worth 3 observations
    let best = null;
    for (const [course, q] of byCourse) {
      const a = stats.get(course) || { n: 0, sum: 0 };
      const sample = (a.sum + K * gm) / (a.n + K) + normal(rng) / Math.sqrt(a.n + K);
      if (!best || sample > best.sample) best = { sample, q };
    }
    return best.q;
  }
  const last = new Map();
  history.forEach((h, i) => last.set(h.course, i));
  let best = null;
  for (const [course, q] of byCourse) {
    const l = last.has(course) ? last.get(course) : -1;
    if (!best || l < best.l) best = { l, q };
  }
  return best.q;
}
module.exports = { pick, courseStats };
