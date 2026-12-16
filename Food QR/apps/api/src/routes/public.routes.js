import express from 'express';
import { buildOrderingMenu } from '../services/menu.service.js';
import { createOrder, serializeGuestConfirmation } from '../services/order.service.js';
import { getSettings } from '../services/settings.service.js';
import { getTableForQrToken } from '../services/table.service.js';
import { HttpError } from '../utils/http-error.js';
import { asyncHandler } from '../utils/async-handler.js';
import { publicMenuLimiter, publicOrderLimiter } from '../middleware/rate-limit.js';
import { validate } from '../middleware/validate.js';
import { publicOrderSchema } from '../validators/schemas.js';

export const publicRouter = express.Router();

const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;

async function resolveQr(token) {
  if (!TOKEN_RE.test(token || '')) throw new HttpError(404, 'QR_INVALID', 'This QR code is invalid or no longer active. Please ask a staff member for help.');
  const table = await getTableForQrToken(token);
  if (!table) throw new HttpError(404, 'QR_INVALID', 'This QR code is invalid or no longer active. Please ask a staff member for help.');
  const settings = await getSettings();
  return { table: { id: String(table._id), label: table.label }, settings };
}

publicRouter.get(
  '/qr/:token/menu',
  publicMenuLimiter,
  asyncHandler(async (req, res) => {
    const { table, settings } = await resolveQr(req.params.token);
    const menu = await buildOrderingMenu(settings);
    res.set('Cache-Control', 'no-store');
    res.json({
      restaurant: {
        name: settings.name,
        logo: settings.logo?.secureUrl ? { secureUrl: settings.logo.secureUrl, alt: settings.logo.alt || settings.name } : null,
        address: settings.address || '',
      },
      table,
      ...menu,
      generatedAt: new Date().toISOString(),
    });
  }),
);

publicRouter.get(
  '/qr/:token/availability',
  publicMenuLimiter,
  asyncHandler(async (req, res) => {
    const { table, settings } = await resolveQr(req.params.token);
    const menu = await buildOrderingMenu(settings);
    res.set('Cache-Control', 'no-store');
    res.json({
      table,
      businessDate: menu.businessDate,
      items: menu.categories.flatMap((category) =>
        category.items.map((item) => ({
          id: item.id,
          dishAvailable: item.dishAvailable,
          manualOutOfStock: item.manualOutOfStock,
          variants: item.variants.map((variant) => ({ id: variant.id, available: variant.available, availableQuantity: variant.availableQuantity })),
        })),
      ),
      generatedAt: new Date().toISOString(),
    });
  }),
);

publicRouter.post(
  '/qr/:token/orders',
  publicOrderLimiter,
  validate({ body: publicOrderSchema }),
  asyncHandler(async (req, res) => {
    const { table, settings } = await resolveQr(req.params.token);
    const { idempotencyKey, items, note } = req.validated.body;
    const result = await createOrder({
      table,
      settings,
      source: 'QR_CUSTOMER',
      actor: { actorType: 'GUEST', actorId: null, name: '' },
      idempotencyKey,
      items,
      note,
    });
    res.status(result.reused ? 200 : 201).json({ order: serializeGuestConfirmation(result.order), reused: result.reused });
  }),
);
