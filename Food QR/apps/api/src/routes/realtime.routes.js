import express from 'express';
import { resolveRealtimeActor } from '../middleware/auth.js';
import { createRealtimeTokenRequest } from '../services/realtime.service.js';
import { getSettings } from '../services/settings.service.js';
import { asyncHandler } from '../utils/async-handler.js';

export const realtimeRouter = express.Router();

/**
 * Issues a short-lived, role-scoped, single-channel Ably token request.
 * The client cannot choose its role, channel name, or capability; all are derived
 * from the verified cookie/bearer identity and the restaurant settings document.
 */
realtimeRouter.post(
  '/realtime/token',
  resolveRealtimeActor,
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    const { role, id } = req.realtimeActor;
    const result = await createRealtimeTokenRequest(settings, role, id);
    res.json(result);
  }),
);
