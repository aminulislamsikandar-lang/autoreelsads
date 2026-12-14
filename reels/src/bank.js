'use strict';
const path = require('path');

const FIGURE = /\b(figure|fig\.|diagram|table|activity|graph|shown (below|above)|given below|as shown)\b|চিত্ৰ|ছবি/i;

function flatten(courses, cfg) {
  const out = [];
  for (const c of courses) {
    if (cfg.classes.length && !cfg.classes.includes(String(c.class))) continue;
    if (cfg.courses.length && !cfg.courses.includes(c.id)) continue;
    if (cfg.excludeSubjects.some(s => String(c.subject).toLowerCase().includes(s))) continue;
    const lang = String(c.medium || '').toLowerCase() === 'assamese' ? 'as' : 'en';
    for (const ch of c.chapters || []) {
      if (ch.locked) continue;
      for (const s of ch.sections || []) {
        for (const q of s.questions || []) {
          if (q.table || q.options) continue;
          const parts = q.parts || [];
          if (parts.length > 3) continue;
          const text = [q.text, ...parts].join(' ').replace(/\s+/g, ' ').trim();
          if (text.length < 12 || text.length > 260 || FIGURE.test(text)) continue;
          out.push({
            id: q.id, courseId: c.id, subject: c.subject, classNo: c.class, lang,
            chapterNo: ch.no, chapterTitle: ch.title, text,
            context: String(ch.context || '').slice(0, 1800)
          });
        }
      }
    }
  }
  return out;
}

function loadBank(cfg) {
  const mod = require(path.join(cfg.bankDir, 'questions.js'));
  return flatten(mod.courses || [], cfg);
}
module.exports = { loadBank, flatten };
