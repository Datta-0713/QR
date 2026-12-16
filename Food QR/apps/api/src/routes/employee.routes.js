import express from 'express';
import { DiningTable } from '../models/Table.js';
import { requireRole, requireStaff } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/async-handler.js';
import { conflict, forbidden } from '../utils/http-error.js';
import {
  cancelLineSchema,
  dailyPrepParams,
  dailyPrepUpdateSchema,
  editQuantitySchema,
  lineStatusSchema,
  manualOrderSchema,
  orderLineParams,
} from '../validators/schemas.js';
import {
  buildOrderingMenu,
  stripMoneyFromOrderingMenu,
  stripMoneyFromPrepBoard,
  stripMoneyFromPrepItem,
} from '../services/menu.service.js';
import { listDailyPreparation, updateDailyPreparation } from '../services/preparation.service.js';
import { getSettings, resolveBusinessDate } from '../services/settings.service.js';
import { listActiveTablesForStaff } from '../services/table.service.js';
import {
  createOrder,
  editLineQuantity,
  listTodayOrders,
  serializeEmployeeOrder,
  updateLineStatus,
} from '../services/order.service.js';

export const employeeRouter = express.Router();

// Every route below requires a valid employee bearer session. Role checks are explicit per route.
employeeRouter.use(requireStaff);

employeeRouter.get(
  '/tables',
  asyncHandler(async (req, res) => {
    res.json({ tables: await listActiveTablesForStaff() });
  }),
);

employeeRouter.get(
  '/menu',
  requireRole('WAITER'),
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    res.json(stripMoneyFromOrderingMenu(await buildOrderingMenu(settings)));
  }),
);

employeeRouter.get(
  '/orders/today',
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    const orders = await listTodayOrders(settings);
    res.json({ businessDate: resolveBusinessDate(settings), orders: orders.map(serializeEmployeeOrder) });
  }),
);

employeeRouter.post(
  '/orders/manual',
  requireRole('WAITER'),
  validate({ body: manualOrderSchema }),
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    const { tableId, idempotencyKey, items, note } = req.validated.body;
    const table = await DiningTable.findOne({ _id: tableId, active: true });
    if (!table) throw conflict('TABLE_UNAVAILABLE', 'That table is inactive or no longer exists.');
    const result = await createOrder({
      table: { id: String(table._id), label: table.label },
      settings,
      source: 'WAITER_MANUAL',
      actor: { actorType: 'STAFF', actorId: req.staff.id, name: req.staff.name },
      idempotencyKey,
      items,
      note,
    });
    res.status(result.reused ? 200 : 201).json({ order: serializeEmployeeOrder(result.order), reused: result.reused });
  }),
);

employeeRouter.patch(
  '/orders/:id/items/:lineId/quantity',
  requireRole('WAITER'),
  validate({ params: orderLineParams, body: editQuantitySchema }),
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    const outcome = await editLineQuantity({
      orderId: req.params.id,
      lineId: req.params.lineId,
      newQuantity: req.validated.body.quantity,
      reason: req.validated.body.reason,
      staff: req.staff,
      settings,
    });
    res.json({ order: serializeEmployeeOrder(outcome.order), changed: outcome.changed });
  }),
);

employeeRouter.post(
  '/orders/:id/items/:lineId/cancel',
  requireRole('WAITER'),
  validate({ params: orderLineParams, body: cancelLineSchema }),
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    const outcome = await editLineQuantity({
      orderId: req.params.id,
      lineId: req.params.lineId,
      newQuantity: 0,
      reason: req.validated.body.reason,
      staff: req.staff,
      settings,
    });
    res.json({ order: serializeEmployeeOrder(outcome.order), changed: outcome.changed });
  }),
);

employeeRouter.patch(
  '/orders/:id/items/:lineId/status',
  validate({ params: orderLineParams, body: lineStatusSchema }),
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    const order = await updateLineStatus({
      orderId: req.params.id,
      lineId: req.params.lineId,
      newState: req.validated.body.state,
      staff: req.staff,
      settings,
    });
    res.json({ order: serializeEmployeeOrder(order) });
  }),
);

employeeRouter.get(
  '/daily-preparation',
  requireRole('CHEF'),
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    const board = await listDailyPreparation(settings);
    res.json({ ...stripMoneyFromPrepBoard(board), allowChefStockControl: settings.allowChefStockControl !== false });
  }),
);

employeeRouter.patch(
  '/daily-preparation/:itemId',
  requireRole('CHEF'),
  validate({ params: dailyPrepParams, body: dailyPrepUpdateSchema }),
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    if (settings.allowChefStockControl === false) {
      throw forbidden('The owner has turned off chef preparation and out-of-stock controls.');
    }
    const result = await updateDailyPreparation({
      actorType: 'STAFF',
      actorId: req.staff.id,
      actorName: req.staff.name,
      menuItemId: req.params.itemId,
      ...req.validated.body,
      settings,
    });
    res.json({ ...result, item: stripMoneyFromPrepItem(result.item) });
  }),
);
