const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const auth = require('./auth'), db = require('./db');
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const makeIcon = require('./icon'), icons = {};
const cache = new Map(); // file -> { mtime, raw, br, etag }
// sends a file compressed (brotli/gzip) with an ETag, so a 530 KB app costs a few KB on mobile data
const serve = (req, res, file, type, headers = {}) => {
  const full = path.join(__dirname, file), mtime = fs.statSync(full).mtimeMs;
  let c = cache.get(file);
  if (!c || c.mtime !== mtime) {
    const raw = fs.readFileSync(full);
    c = { mtime, raw, br: zlib.brotliCompressSync(raw), etag: '"' + crypto.createHash('sha1').update(raw).digest('hex').slice(0, 20) + '"' }; cache.set(file, c);
  }
  const h = { 'Content-Type': type, ETag: c.etag, Vary: 'Accept-Encoding', ...headers };
  if (type.startsWith('text/html')) h['Content-Security-Policy'] = CSP;
  if (req.headers['if-none-match'] === c.etag) { res.writeHead(304, h); return res.end(); }
  const br = /\bbr\b/.test(req.headers['accept-encoding'] || '');
  if (br) h['Content-Encoding'] = 'br';
  h['Content-Length'] = (br ? c.br : c.raw).length;
  res.writeHead(200, h); res.end(req.method === 'HEAD' ? undefined : br ? c.br : c.raw);
};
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
      return serve(req, res, ok ? 'index.html' : 'login.html', 'text/html; charset=utf-8', { 'Cache-Control': 'no-cache', ...(ok ? { 'X-App': '1' } : {}) });
    }
    if (req.method === 'GET' && (url === '/qrgen.js' || url === '/qrscan.js')) {
      return serve(req, res, url.slice(1), 'text/javascript; charset=utf-8', { 'Cache-Control': 'public, max-age=86400' });
    }
    const files = { '/sw.js': ['text/javascript', 'no-cache'], '/manifest.webmanifest': ['application/manifest+json', 'public, max-age=86400'] };
    if (req.method === 'GET' && (url === '/icon-192.png' || url === '/icon-512.png')) {
      const n = url === '/icon-192.png' ? 192 : 512, png = icons[n] ||= makeIcon(n);
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length, 'Cache-Control': 'public, max-age=604800' });
      return res.end(png);
    }
    if (req.method === 'GET' && files[url]) return serve(req, res, url.slice(1), files[url][0], { 'Cache-Control': files[url][1] });
    if (is('GET', '/health')) { await db.ping(); return send(res, 200, { ok: true }); }
    const ip = req.headers['x-real-ip'] || req.socket.remoteAddress;
    if (is('GET', '/owner')) {
      return serve(req, res, 'owner.html', 'text/html; charset=utf-8', { 'Cache-Control': 'no-store' });
    }
    if (is('POST', '/api/login')) {
      const { user, pass, key } = await body(req, 2000);
      const { code, ...out } = auth.login(ip, await db.byName(String(user || '').trim().toLowerCase()), pass, key);
      if (code === 200) res.setHeader('Set-Cookie', `sb=${out.token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`);
      return send(res, code, out);
    }
    if (is('POST', '/api/resume')) { // cookie lost but the phone still holds a valid login: restore it
      const tok = auth.fromRequest(req), t = auth.read(tok), shop = t && await db.byId(t.id);
      if (!shop || shop.gen !== t.gen || !shop.active || auth.expired(shop)) return send(res, 401, { error: 'Login again' });
      res.setHeader('Set-Cookie', `sb=${tok}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`);
      return send(res, 200, { ok: true });
    }
    if (is('POST', '/api/logout')) {
      res.setHeader('Set-Cookie', 'sb=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');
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
      } else if (action === 'export') {
        const shop = await db.byName(name);
        if (!shop) return send(res, 404, { error: 'No such shop' });
        return send(res, 200, { shops: await db.list(), backup: shop.data || {} });
      } else if (action === 'delete') {
        const shop = await db.byName(name);
        if (!shop) return send(res, 404, { error: 'No such shop' });
        if (shop.active) return send(res, 400, { error: 'Block the shop first, then delete' });
        await db.remove(name);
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
