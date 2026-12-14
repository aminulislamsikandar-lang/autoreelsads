'use strict';
const fs = require('fs');
const path = require('path');

const file = dir => path.join(dir, 'history.json');
function loadHistory(dir) {
  try { return JSON.parse(fs.readFileSync(file(dir), 'utf8')); } catch { return []; }
}
function saveHistory(dir, history) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file(dir), JSON.stringify(history.slice(-3000), null, 1) + '\n');
}
// A question counts as "used" once it was rendered/published/skipped. Errors are retried later.
const usedIds = history => new Set(history.filter(h => h.status !== 'error').map(h => h.id));
module.exports = { loadHistory, saveHistory, usedIds };
