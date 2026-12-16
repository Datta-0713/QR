// Creates the single owner account on a persistent database (Atlas or self-hosted).
// Usage (PowerShell):
//   $env:MONGODB_URI="mongodb+srv://..."; $env:OWNER_NAME="Your Name"; $env:OWNER_EMAIL="you@example.com";
//   $env:OWNER_PASSWORD="a-long-password"; $env:RESTAURANT_NAME="Your Restaurant"; npm run create:owner
// The password is read from the environment and is never printed.
import { env } from '../apps/api/src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../apps/api/src/config/db.js';
import { bootstrapOwner } from '../apps/api/src/services/auth.service.js';

async function main() {
  if (!env.mongodbUri) {
    console.error(
      [
        'MONGODB_URI is required for create:owner (it is meant for a persistent database).',
        'Local embedded development seeds its own demo owner automatically; for a fresh empty database open',
        'the web app and use the one-time owner setup screen at /owner/login.',
      ].join('\n'),
    );
    process.exitCode = 1;
    return;
  }
  const name = (process.env.OWNER_NAME || '').trim();
  const email = (process.env.OWNER_EMAIL || '').trim().toLowerCase();
  const password = process.env.OWNER_PASSWORD || '';
  const restaurantName = (process.env.RESTAURANT_NAME || env.appBaseUrl || 'My Restaurant').trim();
  const bootstrapSecret = process.env.OWNER_BOOTSTRAP_SECRET || process.env.OWNER_SETUP_SECRET || '';

  const missing = [];
  if (name.length < 2) missing.push('OWNER_NAME (2+ characters)');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) missing.push('OWNER_EMAIL (valid email)');
  if (password.length < 10) missing.push('OWNER_PASSWORD (10+ characters)');
  if (missing.length) {
    console.error(`Missing or invalid environment values: ${missing.join(', ')}`);
    process.exitCode = 1;
    return;
  }

  await connectDatabase();
  try {
    const owner = await bootstrapOwner({ name, email, password, restaurantName, bootstrapSecret });
    console.info(`Owner created: ${owner.email}. Sign in at ${env.appBaseUrl}/owner/login`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((error) => {
  console.error('[food-qr] create:owner failed:', error?.message || error);
  process.exitCode = 1;
});
