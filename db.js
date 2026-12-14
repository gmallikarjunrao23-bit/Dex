const { Pool } = require('pg');
const { DATABASE_URL } = require('./config');
const pool = new Pool({ connectionString: DATABASE_URL, max: 5 });
pool.on('error', (e) => console.error('db:', e.message));

exports.init = () => pool.query(`
  CREATE TABLE IF NOT EXISTS shop (id int PRIMARY KEY, data jsonb, version int NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS shop_history (version int PRIMARY KEY, data jsonb NOT NULL, saved_at timestamptz NOT NULL DEFAULT now());
  INSERT INTO shop (id) VALUES (1) ON CONFLICT DO NOTHING;`);
exports.ping = () => pool.query('SELECT 1');
exports.read = async () => (await pool.query('SELECT data, version FROM shop WHERE id = 1')).rows[0];
// Saves only if nobody else saved in between. The previous copy is kept (last 50).
exports.write = async (data, version) => {
  const r = await pool.query(`
    WITH old AS (SELECT data, version FROM shop WHERE id = 1 AND version = $2),
    up AS (UPDATE shop SET data = $1, version = version + 1 WHERE id = 1 AND version = $2 RETURNING version),
    keep AS (INSERT INTO shop_history (version, data) SELECT old.version, old.data FROM old, up WHERE old.data IS NOT NULL ON CONFLICT DO NOTHING)
    SELECT version FROM up`, [JSON.stringify(data), version]);
  if (r.rows[0]) await pool.query('DELETE FROM shop_history WHERE version < $1', [r.rows[0].version - 50]);
  return r.rows[0];
};
exports.close = () => pool.end();
