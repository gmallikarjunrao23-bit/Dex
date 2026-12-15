// Settings come from Railway Variables.
const { DATABASE_URL, SECRET, OWNER_PASS, SHOP_USER, SHOP_PASS, PORT = 3000 } = process.env;
const problems = [];
if (!DATABASE_URL) problems.push('DATABASE_URL is missing');
if (!SECRET || SECRET.length < 32) problems.push('SECRET needs 32+ characters');
if (!OWNER_PASS || OWNER_PASS.length < 12) problems.push('OWNER_PASS needs 12+ characters');
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
module.exports = { DATABASE_URL, SECRET, OWNER_PASS, SHOP_USER, SHOP_PASS, PORT };
