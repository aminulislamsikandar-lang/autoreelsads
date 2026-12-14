'use strict';
const http = require('http');
// Tiny recording HTTP server. routes: (req, body) => {status?, json?, headers?} | undefined
function start(routes) {
  const calls = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const call = { method: req.method, url: req.url, headers: req.headers, size: body.length, text: body.subarray(0, 4000).toString('latin1') };
      calls.push(call);
      const r = routes(call, base) || { status: 404, json: { error: { message: 'no route ' + req.url } } };
      res.writeHead(r.status || 200, { 'Content-Type': 'application/json', ...(r.headers || {}) });
      res.end(JSON.stringify(r.json || {}));
    });
  });
  let base;
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    base = `http://127.0.0.1:${server.address().port}`;
    resolve({ base, calls, close: () => new Promise(r => server.close(r)) });
  }));
}
module.exports = { start };
