import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// apps/api/src/config -> Food QR
const rootDir = path.resolve(__dirname, '../../../..');
dotenv.config({ path: path.join(rootDir, '.env') });
dotenv.config();

const nodeEnv = process.env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';
const isTest = nodeEnv === 'test';

// Local-only fallbacks keep the portfolio demo runnable without credentials.
// Production startup refuses these (see validateProductionSecrets).
const DEV_JWT_SECRET = 'food-qr-local-development-only-jwt-secret-not-for-production';
const DEV_COOKIE_SECRET = 'food-qr-local-development-only-cookie-secret-not-for-production';

const int = (value, fallback) => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const env = {
  nodeEnv,
  isProd,
  isTest,
  rootDir,
  port: int(process.env.PORT, 4000),
  mongodbUri: (process.env.MONGODB_URI || '').trim(),
  webOrigin: (process.env.WEB_ORIGIN || 'http://localhost:5173').trim().replace(/\/+$/, ''),
  appBaseUrl: (process.env.APP_BASE_URL || process.env.WEB_ORIGIN || 'http://localhost:5173').trim().replace(/\/+$/, ''),
  jwtSecret: (process.env.JWT_ACCESS_SECRET || (isProd ? '' : DEV_JWT_SECRET)).trim(),
  cookieSecret: (process.env.COOKIE_SECRET || (isProd ? '' : DEV_COOKIE_SECRET)).trim(),
  ownerBootstrapSecret: (process.env.OWNER_BOOTSTRAP_SECRET || '').trim(),
  ablyApiKey: (process.env.ABLY_API_KEY || '').trim(),
  cloudinary: {
    cloudName: (process.env.CLOUDINARY_CLOUD_NAME || '').trim(),
    apiKey: (process.env.CLOUDINARY_API_KEY || '').trim(),
    apiSecret: (process.env.CLOUDINARY_API_SECRET || '').trim(),
  },
  logLevel: (process.env.LOG_LEVEL || (isTest ? 'silent' : 'info')).trim(),
};

export function validateProductionSecrets() {
  if (!env.isProd) return;
  const missing = [];
  if (env.jwtSecret.length < 32) missing.push('JWT_ACCESS_SECRET (at least 32 characters)');
  if (env.cookieSecret.length < 32) missing.push('COOKIE_SECRET (at least 32 characters)');
  if (!env.mongodbUri) missing.push('MONGODB_URI');
  if (missing.length) {
    throw new Error(`Refusing to start in production. Missing or weak configuration: ${missing.join(', ')}`);
  }
}

export const features = {
  ably: Boolean(env.ablyApiKey),
  cloudinary: Boolean(env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret),
};
