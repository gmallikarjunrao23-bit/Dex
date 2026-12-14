const fs = require('fs'), path = require('path');
const auth = require('./auth'), db = require('./db');
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const body = (req, limit) => new Promise((ok, no) => {
  const parts = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size > limit) { no(Object.assign(new Error('Too large'), { code: 413 })); req.pause(); } else parts.push(c); });
  req.on('end', () => { try { ok(JSON.parse(Buffer.concat(parts).toString() || '{}') || {}); } catch (e) { no(Object.assign(new Error('Bad JSON'), { code: 400 })); } });
});

module.exports = async (req, res) => {
  const url = req.url.split('?')[0], is = (m, u) => req.method === m && url === u;
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  try {
    if (is('GET', '/') || is('GET', '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      return fs.createReadStream(path.join(__dirname, 'index.html')).pipe(res);
    }
    if (is('GET', '/health')) { await db.ping(); return send(res, 200, { ok: true }); }
    if (is('POST', '/api/login')) {
      const { user, pass } = await body(req, 2000);
      const { code, ...out } = auth.login(req.headers['x-real-ip'] || req.socket.remoteAddress, user, pass);
      return send(res, code, out);
    }
    if (url === '/api/data') {
      if (!auth.check(req.headers.authorization)) return send(res, 401, { error: 'Login again' });
      if (req.method === 'GET') return send(res, 200, await db.read());
      if (req.method === 'PUT') {
        const { data, version } = await body(req, 8e6);
        if (!data || typeof data.items !== 'object' || !Array.isArray(data.loose) || !Number.isInteger(version)) return send(res, 400, { error: 'Bad data' });
        const saved = await db.write(data, version);
        return saved ? send(res, 200, saved) : send(res, 409, { error: 'Changed on another phone' });
      }
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(req.method, url, e.message);
    if (!res.headersSent) send(res, e.code === 400 || e.code === 413 ? e.code : 500, { error: e.code === 400 || e.code === 413 ? e.message : 'Server error' });
  }
};
