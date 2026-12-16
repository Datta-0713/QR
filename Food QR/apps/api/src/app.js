import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env, validateProductionSecrets } from './config/env.js';
import { databaseStatus, ensureDatabase } from './config/db.js';
import { authRouter } from './routes/auth.routes.js';
import { employeeRouter } from './routes/employee.routes.js';
import { ownerRouter } from './routes/owner.routes.js';
import { publicRouter } from './routes/public.routes.js';
import { realtimeRouter } from './routes/realtime.routes.js';
import { apiLimiter } from './middleware/rate-limit.js';
import { apiNotFound, errorHandler } from './middleware/error.js';

export function createApp() {
  validateProductionSecrets();
  const app = express();
  app.disable('x-powered-by');
  // Vercel terminates TLS one proxy hop in front of the function; local dev has no proxy.
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com'],
          connectSrc: ["'self'", env.webOrigin],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );
  app.use(express.json({ limit: '128kb' }));
  app.use(cookieParser());

  if (env.logLevel === 'info') {
    app.use((req, res, next) => {
      const startedAt = Date.now();
      res.on('finish', () => {
        // Paths only — never query strings, bodies, cookies, tokens or PINs.
        console.info(`[api] ${req.method} ${req.path} ${res.statusCode} ${Date.now() - startedAt}ms`);
      });
      next();
    });
  }

  // Health is public and reports database reachability without leaking credentials.
  app.get('/api/v1/health', async (req, res) => {
    try {
      await ensureDatabase();
      res.json({ status: 'ok', service: 'food-qr-api', database: databaseStatus(), timestamp: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'degraded', service: 'food-qr-api', database: databaseStatus(), timestamp: new Date().toISOString() });
    }
  });

  // Vercel Functions are stateless; connect lazily before any data route runs.
  app.use('/api', async (req, res, next) => {
    try {
      await ensureDatabase();
      next();
    } catch (error) {
      next(error);
    }
  });
  app.use('/api', apiLimiter);

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1', realtimeRouter);
  app.use('/api/v1/public', publicRouter);
  app.use('/api/v1/owner', ownerRouter);
  app.use('/api/v1/employee', employeeRouter);

  app.use('/api', apiNotFound);
  app.use(errorHandler);
  return app;
}

const app = createApp();

export default app;
