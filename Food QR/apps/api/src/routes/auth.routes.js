import express from 'express';
import { env } from '../config/env.js';
import {
  bootstrapOwner,
  changeOwnerPassword,
  loginOwner,
  loginStaff,
  ownerExists,
  serializeOwner,
  serializeStaff,
} from '../services/auth.service.js';
import {
  clearOwnerSessionCookies,
  setOwnerSessionCookies,
  signOwnerToken,
  signStaffToken,
  STAFF_SESSION_MS,
} from '../services/token.service.js';
import { requireOwner, requireOwnerCsrf, requireStaff } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { loginLimiter } from '../middleware/rate-limit.js';
import { asyncHandler } from '../utils/async-handler.js';
import {
  ownerLoginSchema,
  ownerPasswordSchema,
  ownerSetupSchema,
  staffLoginSchema,
} from '../validators/schemas.js';

export const authRouter = express.Router();

authRouter.get(
  '/owner/status',
  asyncHandler(async (req, res) => {
    res.json({ ownerExists: await ownerExists(), bootstrapSecretRequired: Boolean(env.ownerBootstrapSecret) });
  }),
);

authRouter.post(
  '/owner/setup',
  loginLimiter,
  validate({ body: ownerSetupSchema }),
  asyncHandler(async (req, res) => {
    const owner = await bootstrapOwner(req.validated.body);
    setOwnerSessionCookies(res, signOwnerToken(owner));
    res.status(201).json({ owner: serializeOwner(owner) });
  }),
);

authRouter.post(
  '/owner/login',
  loginLimiter,
  validate({ body: ownerLoginSchema }),
  asyncHandler(async (req, res) => {
    const owner = await loginOwner(req.validated.body);
    setOwnerSessionCookies(res, signOwnerToken(owner));
    res.json({ owner: serializeOwner(owner) });
  }),
);

authRouter.post(
  '/owner/logout',
  requireOwner,
  requireOwnerCsrf,
  asyncHandler(async (req, res) => {
    clearOwnerSessionCookies(res);
    res.json({ ok: true });
  }),
);

authRouter.get(
  '/owner/me',
  requireOwner,
  asyncHandler(async (req, res) => {
    res.json({ owner: serializeOwner(req.owner) });
  }),
);

authRouter.post(
  '/owner/password',
  requireOwner,
  requireOwnerCsrf,
  validate({ body: ownerPasswordSchema }),
  asyncHandler(async (req, res) => {
    const owner = await changeOwnerPassword(req.owner._id, req.validated.body);
    // Password change bumps tokenVersion, so issue a fresh session for this browser.
    setOwnerSessionCookies(res, signOwnerToken(owner));
    res.json({ owner: serializeOwner(owner) });
  }),
);

authRouter.post(
  '/employee/login',
  loginLimiter,
  validate({ body: staffLoginSchema }),
  asyncHandler(async (req, res) => {
    const staff = await loginStaff(req.validated.body);
    const token = signStaffToken(staff);
    res.json({ token, staff: serializeStaff(staff), expiresInSeconds: Math.floor(STAFF_SESSION_MS / 1000) });
  }),
);

authRouter.post(
  '/employee/logout',
  requireStaff,
  asyncHandler(async (req, res) => {
    // Stateless bearer session: the client deletes its SecureStore token. No shared PIN exists.
    res.json({ ok: true });
  }),
);

authRouter.get(
  '/employee/me',
  requireStaff,
  asyncHandler(async (req, res) => {
    res.json({ staff: req.staff });
  }),
);
