import { env } from '../config/env.js';
import { HttpError } from '../utils/http-error.js';

export function apiNotFound(req, res) {
  res.status(404).json({ error: { code: 'ROUTE_NOT_FOUND', message: 'The requested API route does not exist.' } });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof HttpError) {
    return res.status(error.status).json({
      error: { code: error.code, message: error.message, ...(error.details !== undefined ? { details: error.details } : {}) },
    });
  }
  if (error?.name === 'ValidationError' || error?.name === 'CastError') {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Some of the submitted values are invalid.' } });
  }
  if (error?.code === 11000) {
    return res.status(409).json({ error: { code: 'CONFLICT', message: 'That record already exists.' } });
  }
  if (error?.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'The request body is too large.' } });
  }
  if (error?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'The request body is not valid JSON.' } });
  }
  if (env.logLevel !== 'silent') {
    console.error('[api] unhandled error:', error?.stack || error);
  }
  return res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong on our side. Please try again.',
      ...(!env.isProd && !env.isTest ? { debug: String(error?.message || error) } : {}),
    },
  });
}
