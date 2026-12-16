const { Pool } = require('pg');
const { DATABASE_URL, SHOP_USER, SHOP_PASS } = require('./config');
const { hash } = require('./auth');
const pool = new Pool({ connectionString: DATABASE_URL, max: 10 });
pool.on('error', (e) => console.error('db:', e.message));
const q = async (sql, args) => (await pool.query(sql, args)).rows;

exports.init = async () => {
  await q(`CREATE TABLE IF NOT EXISTS shops (id serial PRIMARY KEY, username text UNIQUE NOT NULL, pass_hash text NOT NULL, salt text NOT NULL,
      active boolean NOT NULL DEFAULT true, gen int NOT NULL DEFAULT 1, data jsonb, version int NOT NULL DEFAULT 0);
    ALTER TABLE shops ADD COLUMN IF NOT EXISTS key_hash text, ADD COLUMN IF NOT EXISTS expires_at timestamptz;
    CREATE TABLE IF NOT EXISTS shops_history (shop_id int REFERENCES shops(id), version int, data jsonb NOT NULL, saved_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (shop_id, version));`);
  // move the old single shop across, once
  const [{ old }] = await q("SELECT to_regclass('shop') IS NOT NULL AS old");
  const [{ n }] = await q('SELECT count(*)::int AS n FROM shops');
  if (old && !n && SHOP_USER && SHOP_PASS) {
    const p = hash(SHOP_PASS);
    await q('INSERT INTO shops (username, pass_hash, salt, data, version) SELECT $1, $2, $3, data, version FROM shop WHERE id = 1', [SHOP_USER.toLowerCase(), p.hash, p.salt]);
  }
};
exports.ping = () => q('SELECT 1');
exports.byName = async (name) => (await q('SELECT * FROM shops WHERE username = $1', [name]))[0];
exports.byId = async (id) => (await q('SELECT id, gen, active, expires_at, data, version FROM shops WHERE id = $1', [id]))[0];
exports.list = () => q("SELECT username, active, version, expires_at, key_hash IS NOT NULL AS has_key FROM shops ORDER BY id");
exports.add = async (name, p, key, days) => (await q("INSERT INTO shops (username, pass_hash, salt, key_hash, expires_at) VALUES ($1, $2, $3, $4, CASE WHEN $5::int > 0 THEN now() + $5::int * interval '1 day' END) ON CONFLICT DO NOTHING RETURNING id", [name, p.hash, p.salt, key, days]))[0];
exports.setKey = async (name, key, days) => (await q("UPDATE shops SET key_hash = $2, gen = gen + 1, expires_at = CASE WHEN $3::int > 0 THEN now() + $3::int * interval '1 day' END WHERE username = $1 RETURNING id", [name, key, days]))[0];
exports.setActive = async (name, on) => (await q('UPDATE shops SET active = $2 WHERE username = $1 RETURNING id', [name, on]))[0];
exports.reset = async (name, p) => (await q('UPDATE shops SET pass_hash = $2, salt = $3, gen = gen + 1 WHERE username = $1 RETURNING id', [name, p.hash, p.salt]))[0];
exports.remove = async (name) => {
  const [shop] = await q('SELECT id FROM shops WHERE username = $1 AND active = false', [name]);
  if (!shop) return null;
  await q('DELETE FROM shops_history WHERE shop_id = $1', [shop.id]);
  await q('DELETE FROM shops WHERE id = $1', [shop.id]);
  return shop;
};
exports.write = async (id, data, version) => {
  const [saved] = await q(`
    WITH old AS (SELECT data, version FROM shops WHERE id = $1 AND version = $3),
    up AS (UPDATE shops SET data = $2, version = version + 1 WHERE id = $1 AND version = $3 RETURNING version),
    keep AS (INSERT INTO shops_history (shop_id, version, data) SELECT $1, old.version, old.data FROM old, up WHERE old.data IS NOT NULL ON CONFLICT DO NOTHING)
    SELECT version FROM up`, [id, JSON.stringify(data), version]);
  if (saved) await q('DELETE FROM shops_history WHERE shop_id = $1 AND version < $2', [id, saved.version - 50]);
  return saved;
};
exports.close = () => pool.end();
