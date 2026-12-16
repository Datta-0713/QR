import app from './app.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { autoSeedIfEmpty, printSeedSummary } from './demo/seed-demo.js';

async function start() {
  await connectDatabase();
  // The embedded development database is ephemeral, so make `npm run dev` useful
  // immediately by seeding it once. A real MONGODB_URI is never auto-seeded.
  if (!env.mongodbUri && !env.isProd && !env.isTest && process.env.DISABLE_DEMO_SEED !== '1') {
    try {
      printSeedSummary(await autoSeedIfEmpty());
    } catch (error) {
      console.error('[food-qr] Demo seed failed:', error?.message || error);
    }
  }
  const server = app.listen(env.port, () => {
    console.info(`[food-qr] API listening on http://localhost:${env.port}`);
  });

  const shutdown = async (signal) => {
    console.info(`[food-qr] ${signal} received, closing API.`);
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 8000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((error) => {
  console.error('[food-qr] Failed to start API:', error?.message || error);
  process.exit(1);
});
