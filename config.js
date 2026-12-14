// All settings come from Railway Variables. The app refuses to start if one is weak or missing.
const { DATABASE_URL, SHOP_USER, SHOP_PASS, SECRET, PORT = 3000 } = process.env;
const problems = [];
if (!DATABASE_URL) problems.push('DATABASE_URL is missing');
if (!SHOP_USER) problems.push('SHOP_USER is missing');
if (!SHOP_PASS || SHOP_PASS.length < 10) problems.push('SHOP_PASS needs 10+ characters');
if (!SECRET || SECRET.length < 32) problems.push('SECRET needs 32+ characters');
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
module.exports = { DATABASE_URL, SHOP_USER, SHOP_PASS, SECRET, PORT };
