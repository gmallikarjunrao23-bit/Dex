const crypto = require('crypto');
const { SECRET, OWNER_PASS } = require('./config');
const sign = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();
const same = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));
const hash = (pass, salt = crypto.randomBytes(16).toString('hex')) => ({ salt, hash: crypto.scryptSync(String(pass), salt, 32).toString('hex') });
const tries = new Map(); // key -> { n, until }
const locked = (key) => (tries.get(key)?.until || 0) > Date.now();
const failed = (key) => {
  if (tries.size > 5000) tries.clear();
  const t = tries.get(key) || { n: 0, until: 0 };
  if (++t.n >= 5) { t.n = 0; t.until = Date.now() + 6e4; }
  tries.set(key, t);
};
const keyHash = (k) => crypto.createHmac('sha256', SECRET + 'key').update(String(k).toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');
exports.hash = hash;
exports.keyHash = keyHash;
exports.makeKey = () => { const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const b = crypto.randomBytes(16); return [0, 4, 8, 12].map((i) => [...b.subarray(i, i + 4)].map((x) => c[x % 32]).join('')).join('-'); };
exports.fromRequest = (req) => (req.headers.authorization || '').replace('Bearer ', '') || (/(?:^|; )sb=([^;]+)/.exec(req.headers.cookie || '') || [])[1] || '';
exports.expired = (shop) => !!shop.expires_at && new Date(shop.expires_at) < new Date();
exports.owner = (ip, pass) => {
  if (locked('o' + ip)) return false;
  if (same(pass, OWNER_PASS)) return true;
  failed('o' + ip); return false;
};
exports.login = (ip, shop, pass, key) => {
  if (locked(ip)) return { code: 429, error: 'Too many tries. Wait 1 minute.' };
  const ok = same(hash(pass, shop?.salt || 'none').hash, shop?.pass_hash || ''), keyOk = same(keyHash(key || ''), shop?.key_hash || 'none');
  if (!shop || !ok || !keyOk) { failed(ip); return { code: 401, error: 'Wrong access key, user name or password' }; }
  if (!shop.active) return { code: 403, error: 'This shop is blocked' };
  if (exports.expired(shop)) return { code: 403, error: 'Your plan has ended. Contact your provider.' };
  tries.delete(ip);
  const p = `${shop.id}.${shop.gen}.${Date.now() + 30 * 864e5}`;
  return { code: 200, token: p + '.' + sign(p), shop: shop.id };
};
exports.read = (token = '') => {
  const [id, gen, exp, sig] = token.split('.');
  return Number(exp) > Date.now() && same(sig, sign(`${id}.${gen}.${exp}`)) ? { id: Number(id), gen: Number(gen) } : null;
};
