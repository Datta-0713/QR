// Seeds realistic demo data into the MongoDB database named by MONGODB_URI.
// Usage:  MONGODB_URI="mongodb+srv://..." npm run seed:demo
// Local development without MONGODB_URI auto-seeds its ephemeral memory database on API start.
import { env } from '../apps/api/src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../apps/api/src/config/db.js';
import { printSeedSummary, seedDemoData } from '../apps/api/src/demo/seed-demo.js';

async function main() {
  if (!env.mongodbUri) {
    console.error(
      [
        'MONGODB_URI is not set.',
        'For local development just run `npm run dev:api` (or `npm run dev`): the API uses an embedded MongoDB',
        'replica set and seeds the demo automatically on start. To seed a persistent database (for example Atlas),',
        'copy .env.example to .env, set MONGODB_URI, then run `npm run seed:demo` again.',
      ].join('\n'),
    );
    process.exitCode = 1;
    return;
  }
  await connectDatabase();
  try {
    const result = await seedDemoData();
    printSeedSummary(result);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((error) => {
  console.error('[food-qr] Seed failed:', error?.message || error);
  process.exitCode = 1;
});
