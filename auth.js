const crypto = require('crypto');
const { SHOP_USER, SHOP_PASS, SECRET } = require('./config');
const sign = (s) => crypto.createHmac('sha256', SECRET + SHOP_PASS).update(s).digest('base64url');
const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();
const same = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));
const tries = new Map(); // ip -> { n, until }

exports.login = (ip, user, pass) => {
  const t = tries.get(ip) || { n: 0, until: 0 };
  if (Date.now() < t.until) return { code: 429, error: 'Too many tries. Wait 5 minutes.' };
  const okUser = same(user, SHOP_USER), okPass = same(pass, SHOP_PASS);
  if (!okUser || !okPass) {
    if (++t.n >= 5) { t.n = 0; t.until = Date.now() + 3e5; }
    if (tries.size > 1000) tries.clear();
    tries.set(ip, t);
    return { code: 401, error: 'Wrong user or password' };
  }
  tries.delete(ip);
  const exp = String(Date.now() + 30 * 864e5);
  return { code: 200, token: exp + '.' + sign(exp) };
};
exports.check = (header = '') => {
  const [exp, sig] = header.replace('Bearer ', '').split('.');
  return Number(exp) > Date.now() && same(sig, sign(exp));
};
