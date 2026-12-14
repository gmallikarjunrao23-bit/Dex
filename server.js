const http = require('http');
const { PORT } = require('./config');
const db = require('./db'), routes = require('./routes');
const server = http.createServer(routes);
db.init()
  .then(() => server.listen(PORT, '0.0.0.0', () => console.log('Running on ' + PORT)))
  .catch((e) => { console.error('Database not ready:', e.message); process.exit(1); });
process.on('SIGTERM', () => server.close(() => db.close().then(() => process.exit(0))));
