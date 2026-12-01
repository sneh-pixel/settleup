import { createApp } from './app.js';
import { openDatabase } from './db.js';

const port = Number(process.env.PORT ?? 3000);
const dbPath = process.env.DB_PATH ?? 'settleup.db';

const repo = openDatabase(dbPath);
const server = createApp(repo).listen(port, '127.0.0.1', () => {
  console.log(`settleup running at http://localhost:${port} (db: ${dbPath})`);
});

function shutdown() {
  server.close(() => {
    repo.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
