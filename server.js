const http = require('http');
const { PORT } = require('./config');
const db = require('./db'), routes = require('./routes');
const server = http.createServer(routes);
server.requestTimeout = 30000; server.headersTimeout = 15000; server.keepAliveTimeout = 65000;
process.on('unhandledRejection', (e) => console.error('unhandled:', e && e.message));
process.on('uncaughtException', (e) => console.error('uncaught:', e.message));
(async () => {
  for (let i = 1; ; i++) {
    try { await db.init(); break; } catch (e) { console.error(`Database not ready (${i}/10):`, e.message); if (i >= 10) process.exit(1); await new Promise((ok) => setTimeout(ok, 3000)); }
  }
  server.listen(PORT, '0.0.0.0', () => console.log('Running on ' + PORT));
})();
process.on('SIGTERM', () => server.close(() => db.close().then(() => process.exit(0))));
