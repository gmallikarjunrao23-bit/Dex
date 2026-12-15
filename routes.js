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
      const t = auth.read(auth.fromRequest(req)), shop = t && await db.byId(t.id);
      const ok = shop && shop.gen === t.gen && shop.active && !auth.expired(shop);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return fs.createReadStream(path.join(__dirname, ok ? 'index.html' : 'login.html')).pipe(res);
    }
    if (req.method === 'GET' && (url === '/qrgen.js' || url === '/qrscan.js')) {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
      return fs.createReadStream(path.join(__dirname, url.slice(1))).pipe(res);
    }
    if (is('GET', '/health')) { await db.ping(); return send(res, 200, { ok: true }); }
    const ip = req.headers['x-real-ip'] || req.socket.remoteAddress;
    if (is('GET', '/owner')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return fs.createReadStream(path.join(__dirname, 'owner.html')).pipe(res);
    }
    if (is('POST', '/api/login')) {
      const { user, pass, key } = await body(req, 2000);
      const { code, ...out } = auth.login(ip, await db.byName(String(user || '').trim().toLowerCase()), pass, key);
      if (code === 200) res.setHeader('Set-Cookie', `sb=${out.token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000`);
      return send(res, code, out);
    }
    if (is('POST', '/api/logout')) {
      res.setHeader('Set-Cookie', 'sb=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0');
      return send(res, 200, { ok: true });
    }
    if (is('POST', '/api/owner')) {
      const { owner, action, user, pass, days } = await body(req, 2000), d = Math.max(0, Math.min(3650, parseInt(days) || 0));
      if (!auth.owner(ip, owner)) return send(res, 401, { error: 'Wrong owner password, or wait 1 minute' });
      const name = String(user || '').trim().toLowerCase(); let key = '';
      if (action === 'add' || action === 'reset') {
        if (!/^[a-z0-9_]{3,30}$/.test(name) || String(pass || '').length < 10) return send(res, 400, { error: 'User: 3-30 letters, numbers or _. Password: 10+ characters' });
        key = action === 'add' ? auth.makeKey() : '';
        const done = action === 'add' ? await db.add(name, auth.hash(pass), auth.keyHash(key), d) : await db.reset(name, auth.hash(pass));
        if (!done) return send(res, 409, { error: action === 'add' ? 'User already exists' : 'No such shop' });
      } else if (action === 'newkey') {
        key = auth.makeKey();
        if (!await db.setKey(name, auth.keyHash(key), d)) return send(res, 404, { error: 'No such shop' });
      } else if (action === 'block' || action === 'unblock') {
        if (!await db.setActive(name, action === 'unblock')) return send(res, 404, { error: 'No such shop' });
      }
      return send(res, 200, { shops: await db.list(), key });
    }
    if (url === '/api/data') {
      const t = auth.read(auth.fromRequest(req)), shop = t && await db.byId(t.id);
      if (!shop || shop.gen !== t.gen) return send(res, 401, { error: 'Login again' });
      if (!shop.active) return send(res, 403, { error: 'This shop is blocked' });
      if (auth.expired(shop)) return send(res, 403, { error: 'Plan ended' });
      if (req.method === 'GET') return send(res, 200, { data: shop.data, version: shop.version });
      if (req.method === 'PUT') {
        const { data, version } = await body(req, 8e6);
        if (!data || typeof data.items !== 'object' || !Array.isArray(data.loose) || !Number.isInteger(version)) return send(res, 400, { error: 'Bad data' });
        const saved = await db.write(shop.id, data, version);
        return saved ? send(res, 200, saved) : send(res, 409, { error: 'Changed on another phone' });
      }
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(req.method, url, e.message);
    if (!res.headersSent) send(res, e.code === 400 || e.code === 413 ? e.code : 500, { error: e.code === 400 || e.code === 413 ? e.message : 'Server error' });
  }
};
