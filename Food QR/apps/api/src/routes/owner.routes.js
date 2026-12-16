import express from 'express';
import { DiningTable } from '../models/Table.js';
import { Order } from '../models/Order.js';
import { requireOwner, requireOwnerCsrf } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/async-handler.js';
import { conflict, notFound } from '../utils/http-error.js';
import {
  categoryCreateSchema,
  categoryUpdateSchema,
  dailyPrepParams,
  dailyPrepUpdateSchema,
  idParams,
  manualOrderSchema,
  markPaidSchema,
  menuItemCreateSchema,
  menuItemUpdateSchema,
  salesQuerySchema,
  settingsUpdateSchema,
  staffCreateSchema,
  staffPinSchema,
  staffUpdateSchema,
  tableCreateSchema,
  tableUpdateSchema,
  uploadDeleteSchema,
  uploadSignSchema,
} from '../validators/schemas.js';
import { getSettings, serializeSettings, updateSettings } from '../services/settings.service.js';
import { getOverview } from '../services/overview.service.js';
import {
  createTable,
  deleteTable,
  listOwnerTables,
  regenerateTableQr,
  updateTable,
} from '../services/table.service.js';
import {
  createCategory,
  createMenuItem,
  deleteCategory,
  deleteMenuItem,
  listOwnerCategories,
  listOwnerMenu,
  updateCategory,
  updateMenuItem,
} from '../services/menu.service.js';
import { listDailyPreparation, updateDailyPreparation } from '../services/preparation.service.js';
import { createOrder, listTodayOrders, serializeOwnerOrder, settleSelectedOrders } from '../services/order.service.js';
import { getSalesReport } from '../services/sales.service.js';
import { generateReceiptPdf, generateSalesReportPdf } from '../services/pdf.service.js';
import { createStaff, listStaff, resetStaffPin, unlockStaff, updateStaff } from '../services/staff.service.js';
import { createUploadSignature, deleteOwnedImage, storageStatus } from '../services/storage.service.js';

export const ownerRouter = express.Router();

ownerRouter.use(requireOwner, requireOwnerCsrf);

// --- Settings & overview ----------------------------------------------------

ownerRouter.get(
  '/settings',
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    res.json({ settings: serializeSettings(settings), storage: storageStatus() });
  }),
);

ownerRouter.put(
  '/settings',
  validate({ body: settingsUpdateSchema }),
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    const next = req.validated.body;
    if (next.tax) {
      const enabled = next.tax.enabled ?? settings.tax.enabled;
      const registered = next.tax.gstRegistered ?? settings.tax.gstRegistered;
      const gstin = next.tax.gstin ?? settings.tax.gstin;
      if (enabled && registered && !gstin) {
        return res.status(400).json({ error: { code: 'GSTIN_REQUIRED', message: 'Enter the restaurant GSTIN when GST collection is enabled.' } });
      }
      if (enabled && !registered) {
        return res.status(400).json({ error: { code: 'GST_NOT_REGISTERED', message: 'GST can only be collected when the restaurant is GST-registered.' } });
      }
    }
    const saved = await updateSettings(next);
    res.json({ settings: serializeSettings(saved) });
  }),
);

ownerRouter.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    res.json(await getOverview(settings));
  }),
);

// --- Tables & QR ------------------------------------------------------------

ownerRouter.get(
  '/tables',
  asyncHandler(async (req, res) => {
    res.json({ tables: await listOwnerTables() });
  }),
);

ownerRouter.post(
  '/tables',
  validate({ body: tableCreateSchema }),
  asyncHandler(async (req, res) => {
    res.status(201).json({ table: await createTable(req.validated.body) });
  }),
);

ownerRouter.patch(
  '/tables/:id',
  validate({ params: idParams, body: tableUpdateSchema }),
  asyncHandler(async (req, res) => {
    res.json({ table: await updateTable(req.params.id, req.validated.body) });
  }),
);

ownerRouter.delete(
  '/tables/:id',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    await deleteTable(req.params.id);
    res.json({ ok: true });
  }),
);

ownerRouter.post(
  '/tables/:id/qr/regenerate',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    res.json({ table: await regenerateTableQr(req.params.id) });
  }),
);

// --- Menu -------------------------------------------------------------------

ownerRouter.get(
  '/categories',
  asyncHandler(async (req, res) => {
    res.json({ categories: await listOwnerCategories() });
  }),
);

ownerRouter.post(
  '/categories',
  validate({ body: categoryCreateSchema }),
  asyncHandler(async (req, res) => {
    res.status(201).json({ category: await createCategory(req.validated.body) });
  }),
);

ownerRouter.patch(
  '/categories/:id',
  validate({ params: idParams, body: categoryUpdateSchema }),
  asyncHandler(async (req, res) => {
    res.json({ category: await updateCategory(req.params.id, req.validated.body) });
  }),
);

ownerRouter.delete(
  '/categories/:id',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    await deleteCategory(req.params.id);
    res.json({ ok: true });
  }),
);

ownerRouter.get(
  '/menu-items',
  asyncHandler(async (req, res) => {
    res.json(await listOwnerMenu());
  }),
);

ownerRouter.post(
  '/menu-items',
  validate({ body: menuItemCreateSchema }),
  asyncHandler(async (req, res) => {
    res.status(201).json({ item: await createMenuItem(req.validated.body) });
  }),
);

ownerRouter.patch(
  '/menu-items/:id',
  validate({ params: idParams, body: menuItemUpdateSchema }),
  asyncHandler(async (req, res) => {
    res.json({ item: await updateMenuItem(req.params.id, req.validated.body) });
  }),
);

ownerRouter.delete(
  '/menu-items/:id',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    await deleteMenuItem(req.params.id);
    res.json({ ok: true });
  }),
);

ownerRouter.post(
  '/uploads/sign',
  validate({ body: uploadSignSchema }),
  asyncHandler(async (req, res) => {
    res.json(createUploadSignature(req.validated.body));
  }),
);

ownerRouter.post(
  '/uploads/delete',
  validate({ body: uploadDeleteSchema }),
  asyncHandler(async (req, res) => {
    res.json(await deleteOwnedImage(req.validated.body.publicId));
  }),
);

// --- Daily preparation ------------------------------------------------------

ownerRouter.get(
  '/daily-preparation',
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    res.json(await listDailyPreparation(settings));
  }),
);

ownerRouter.patch(
  '/daily-preparation/:itemId',
  validate({ params: dailyPrepParams, body: dailyPrepUpdateSchema }),
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    const result = await updateDailyPreparation({
      actorType: 'OWNER',
      actorId: req.owner._id,
      actorName: req.owner.name,
      menuItemId: req.params.itemId,
      ...req.validated.body,
      settings,
    });
    res.json(result);
  }),
);

// --- Orders & settlement ----------------------------------------------------

ownerRouter.get(
  '/orders/today',
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    const orders = await listTodayOrders(settings);
    res.json({ orders: orders.map(serializeOwnerOrder) });
  }),
);

ownerRouter.post(
  '/orders/manual',
  validate({ body: manualOrderSchema }),
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    const { tableId, idempotencyKey, items, note } = req.validated.body;
    const table = await DiningTable.findOne({ _id: tableId, active: true });
    if (!table) throw conflict('TABLE_UNAVAILABLE', 'That table is inactive or no longer exists.');
    const result = await createOrder({
      table: { id: String(table._id), label: table.label },
      settings,
      source: 'OWNER_MANUAL',
      actor: { actorType: 'OWNER', actorId: req.owner._id, name: req.owner.name },
      idempotencyKey,
      items,
      note,
    });
    res.status(result.reused ? 200 : 201).json({ order: serializeOwnerOrder(result.order), reused: result.reused });
  }),
);

ownerRouter.post(
  '/orders/mark-paid',
  validate({ body: markPaidSchema }),
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    const outcome = await settleSelectedOrders({
      ...req.validated.body,
      owner: req.owner,
      settings,
    });
    res.json({
      orders: outcome.orders.map(serializeOwnerOrder),
      alreadyPaid: outcome.alreadyPaid,
      totalPaise: outcome.totalPaise,
    });
  }),
);

ownerRouter.get(
  '/orders/:id/receipt.pdf',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const order = await Order.findById(req.params.id);
    if (!order) throw notFound('Order not found.');
    if (order.paymentStatus !== 'PAID') throw conflict('RECEIPT_REQUIRES_PAYMENT', 'A receipt can be generated after the ticket is marked paid.');
    const settings = await getSettings();
    const pdf = await generateReceiptPdf(order, settings);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="food-qr-receipt-${order.orderNumber}.pdf"`);
    res.setHeader('Content-Length', String(pdf.length));
    res.end(pdf);
  }),
);

// --- Sales & reports --------------------------------------------------------

ownerRouter.get(
  '/sales',
  validate({ query: salesQuerySchema }),
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    res.json(await getSalesReport(settings, req.validated.query));
  }),
);

ownerRouter.get(
  '/sales/report.pdf',
  validate({ query: salesQuerySchema }),
  asyncHandler(async (req, res) => {
    const settings = await getSettings();
    const report = await getSalesReport(settings, req.validated.query);
    const pdf = await generateSalesReportPdf(report, settings);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="food-qr-sales-${report.from}-to-${report.to}.pdf"`);
    res.setHeader('Content-Length', String(pdf.length));
    res.end(pdf);
  }),
);

// --- Employees --------------------------------------------------------------

ownerRouter.get(
  '/staff',
  asyncHandler(async (req, res) => {
    res.json({ staff: await listStaff() });
  }),
);

ownerRouter.post(
  '/staff',
  validate({ body: staffCreateSchema }),
  asyncHandler(async (req, res) => {
    res.status(201).json({ staff: await createStaff(req.validated.body) });
  }),
);

ownerRouter.patch(
  '/staff/:id',
  validate({ params: idParams, body: staffUpdateSchema }),
  asyncHandler(async (req, res) => {
    res.json({ staff: await updateStaff(req.params.id, req.validated.body) });
  }),
);

ownerRouter.post(
  '/staff/:id/reset-pin',
  validate({ params: idParams, body: staffPinSchema }),
  asyncHandler(async (req, res) => {
    res.json({ staff: await resetStaffPin(req.params.id, req.validated.body) });
  }),
);

ownerRouter.post(
  '/staff/:id/unlock',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    res.json({ staff: await unlockStaff(req.params.id) });
  }),
);
