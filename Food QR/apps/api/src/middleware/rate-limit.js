import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';

function limiter({ windowMs, limit, code, message }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => env.isTest,
    handler: (req, res) => {
      res.status(429).json({ error: { code, message } });
    },
  });
}

// IP-based fixed-window limiters. On serverless these are per-instance; staff/owner
// account lockouts are persisted in MongoDB and work across instances.
export const loginLimiter = limiter({
  windowMs: 15 * 60 * 1000,
  limit: 25,
  code: 'RATE_LIMITED',
  message: 'Too many sign-in attempts from this network. Please wait a few minutes and try again.',
});

export const publicMenuLimiter = limiter({
  windowMs: 60 * 1000,
  limit: 180,
  code: 'RATE_LIMITED',
  message: 'Too many menu requests. Please wait a moment and try again.',
});

export const publicOrderLimiter = limiter({
  windowMs: 60 * 1000,
  limit: 25,
  code: 'RATE_LIMITED',
  message: 'Too many order attempts. Please wait a moment and try again.',
});

export const apiLimiter = limiter({
  windowMs: 15 * 60 * 1000,
  limit: 1500,
  code: 'RATE_LIMITED',
  message: 'Too many requests. Please slow down and try again shortly.',
});
