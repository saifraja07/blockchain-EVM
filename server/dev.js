// Local API server (npm run dev:server). Vite proxies /api to this port.
import 'dotenv/config'; // must stay the first import
import app from './app.js';
import { closeDb, getDb } from './db.js';

const PORT = Number(process.env.PORT) || 5000;

for (const name of ['MONGODB_URI', 'ADMIN_PASSWORD', 'JWT_SECRET']) {
  if (!process.env[name]) console.warn(`[warn] ${name} is not set (see .env.example)`);
}

const server = app.listen(PORT, () => {
  console.log(`API listening on http://localhost:${PORT}`);
});

// Connect now so a bad MONGODB_URI shows up at startup, not on the first request.
getDb()
  .then(() => console.log('MongoDB connected, indexes ready'))
  .catch((err) => console.error(`[error] MongoDB connection failed: ${err.message}`));

function shutdown() {
  server.close();
  closeDb().finally(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
