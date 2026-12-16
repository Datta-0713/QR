import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Counter } from '../models/Counter.js';
import { DailyItemSales } from '../models/DailyItemSales.js';
import { DailyPreparation } from '../models/DailyPreparation.js';
import { DailySalesSummary } from '../models/DailySalesSummary.js';
import { MenuCategory } from '../models/MenuCategory.js';
import { MenuItem } from '../models/MenuItem.js';
import { Order } from '../models/Order.js';
import { OrderAuditEvent } from '../models/OrderAuditEvent.js';
import { LINE_STATES, PAYMENT_METHODS, STAFF_ROLES } from '../utils/constants.js';
import { badRequest, conflict, forbidden, notFound } from '../utils/http-error.js';
import {
  buildTaxSnapshot,
  computeLineFinancials,
  computeStoredLineFinancials,
  effectiveRateBps,
  sumOrderTotals,
} from './billing.service.js';
import { ensureDailyPreparation } from './preparation.service.js';
import { newEventId, publishRoleEvents } from './realtime.service.js';
import { resolveBusinessDate } from './settings.service.js';
import { buildCancellationSpeech, buildNewOrderSpeech, buildReadySpeech } from './speech.service.js';

const MAX_QTY = 99;

// ---------------------------------------------------------------------------
// Serializers — owner sees money; chef/waiter payloads never contain money,
// payment state, GST or invoice data.
// ---------------------------------------------------------------------------

export function serializeOwnerOrder(order) {
  const o = order.toObject ? order.toObject() : order;
  return {
    id: String(o._id),
    orderNumber: o.orderNumber,
    tableId: String(o.table),
    tableLabel: o.tableLabelSnapshot,
    businessDate: o.businessDate,
    source: o.source,
    note: o.note || '',
    kitchenStatus: typeof order.derivedKitchenStatus === 'function' ? order.derivedKitchenStatus() : deriveKitchenStatus(o.lines),
    paymentStatus: o.paymentStatus,
    paymentMethod: o.paymentMethod || null,
    paidAt: o.paidAt || null,
    totals: o.totals,
    taxSnapshot: o.taxSnapshot,
    createdByName: o.createdBy?.name || '',
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    lines: (o.lines || []).map((line) => ({
      id: String(line._id),
      menuItemId: String(line.menuItemId),
      name: line.menuItemNameSnapshot,
      variantId: String(line.variantId),
      variantName: line.variantNameSnapshot,
      quantity: line.quantity,
      consumptionAmount: line.consumptionAmount,
      stockUnit: line.stockUnit,
      unitPricePaise: line.unitPricePaise,
      taxRateBps: line.taxRateBps,
      taxCategory: line.taxCategory || '',
      taxablePaise: line.taxablePaise,
      taxPaise: line.taxPaise,
      totalPaise: line.totalPaise,
      state: line.state,
      note: line.note || '',
      cancelledAt: line.cancelledAt || null,
      cancellation: line.cancellation
        ? {
            originalQuantity: line.cancellation.originalQuantity,
            removedQuantity: line.cancellation.removedQuantity,
            remainingQuantity: line.cancellation.remainingQuantity,
            byName: line.cancellation.byName || '',
            at: line.cancellation.at,
            reason: line.cancellation.reason || '',
          }
        : null,
      statusChangedAt: line.statusChangedAt || null,
    })),
  };
}

export function serializeEmployeeOrder(order) {
  const o = order.toObject ? order.toObject() : order;
  return {
    id: String(o._id),
    orderNumber: o.orderNumber,
    tableId: String(o.table),
    tableLabel: o.tableLabelSnapshot,
    businessDate: o.businessDate,
    source: o.source,
    note: o.note || '',
    kitchenStatus: typeof order.derivedKitchenStatus === 'function' ? order.derivedKitchenStatus() : deriveKitchenStatus(o.lines),
    createdByName: o.createdBy?.name || '',
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    lines: (o.lines || []).map((line) => ({
      id: String(line._id),
      menuItemId: String(line.menuItemId),
      name: line.menuItemNameSnapshot,
      variantId: String(line.variantId),
      variantName: line.variantNameSnapshot,
      quantity: line.quantity,
      state: line.state,
      note: line.note || '',
      cancelledAt: line.cancelledAt || null,
      cancellation: line.cancellation
        ? {
            originalQuantity: line.cancellation.originalQuantity,
            removedQuantity: line.cancellation.removedQuantity,
            remainingQuantity: line.cancellation.remainingQuantity,
            byName: line.cancellation.byName || '',
            at: line.cancellation.at,
            reason: line.cancellation.reason || '',
          }
        : null,
      statusChangedAt: line.statusChangedAt || null,
    })),
  };
}

function deriveKitchenStatus(lines = []) {
  const active = lines.filter((line) => line.state !== 'CANCELLED');
  if (!active.length) return 'CANCELLED';
  if (active.every((line) => line.state === 'SERVED')) return 'SERVED';
  if (active.every((line) => line.state === 'READY' || line.state === 'SERVED')) return 'READY';
  if (active.some((line) => ['PREPARING', 'READY', 'SERVED'].includes(line.state))) return 'PREPARING';
  return 'NEW';
}

/** Safe guest confirmation: no phone/email, no internal ids beyond the order reference. */
export function serializeGuestConfirmation(order) {
  const o = order.toObject ? order.toObject() : order;
  return {
    orderId: String(o._id),
    orderNumber: o.orderNumber,
    tableLabel: o.tableLabelSnapshot,
    lines: (o.lines || [])
      .filter((line) => line.quantity > 0)
      .map((line) => ({
        name: line.menuItemNameSnapshot,
        variantName: line.variantNameSnapshot,
        quantity: line.quantity,
        totalPaise: line.totalPaise,
        note: line.note || '',
      })),
    totalPaise: o.totals?.totalPaise ?? 0,
    taxPaise: o.totals?.taxPaise ?? 0,
    note: o.note || '',
    createdAt: o.createdAt,
  };
}

// ---------------------------------------------------------------------------
// Event payloads
// ---------------------------------------------------------------------------

function lineSummary(lines) {
  return (lines || [])
    .filter((line) => line.state !== 'CANCELLED' && line.quantity > 0)
    .map((line) => ({
      dishName: line.menuItemNameSnapshot,
      variantName: line.variantNameSnapshot,
      quantity: line.quantity,
    }));
}

function createdEventPayloads(order) {
  const lines = lineSummary(order.lines);
  const base = {
    eventId: newEventId(),
    at: new Date().toISOString(),
    type: 'order:created',
    orderId: String(order._id),
    orderNumber: order.orderNumber,
    tableId: String(order.table),
    tableLabel: order.tableLabelSnapshot,
    source: order.source,
    lines,
    note: order.note || '',
  };
  const speechText = buildNewOrderSpeech({ tableLabel: order.tableLabelSnapshot, lines });
  const announcement = { kind: 'NEW_ORDER', speechText, tableLabel: order.tableLabelSnapshot, lines };
  const owner = {
    ...base,
    eventId: newEventId(),
    paymentStatus: order.paymentStatus,
    totals: order.totals,
    announcement,
  };
  const chef = { ...base, announcement };
  const waiter = { ...base }; // waiters get the queue update silently; they may be the ones who entered it
  return { OWNER: [owner], CHEF: [chef], WAITER: [waiter] };
}

function editEventPayloads(order, { oldQuantity, newQuantity, line }) {
  const removed = oldQuantity - newQuantity;
  const at = new Date().toISOString();
  const cancelledLine = newQuantity === 0;
  const eventType = cancelledLine ? 'order:item-cancelled' : 'order:item-updated';
  const base = {
    at,
    type: eventType,
    orderId: String(order._id),
    orderNumber: order.orderNumber,
    tableId: String(order.table),
    tableLabel: order.tableLabelSnapshot,
    lineId: String(line._id),
    dishName: line.menuItemNameSnapshot,
    variantName: line.variantNameSnapshot,
    oldQuantity,
    newQuantity,
    removedQuantity: removed,
    lineState: line.state,
  };
  const speechText =
    removed > 0
      ? buildCancellationSpeech({
          tableLabel: order.tableLabelSnapshot,
          dishName: line.menuItemNameSnapshot,
          variantName: line.variantNameSnapshot,
          originalQuantity: oldQuantity,
          removedQuantity: removed,
          remainingQuantity: newQuantity,
        })
      : '';
  const announcement =
    removed > 0
      ? {
          kind: 'ITEM_CANCELLED',
          speechText,
          tableLabel: order.tableLabelSnapshot,
          dishName: line.menuItemNameSnapshot,
          variantName: line.variantNameSnapshot,
          originalQuantity: oldQuantity,
          removedQuantity: removed,
          remainingQuantity: newQuantity,
        }
      : null;
  // Chef + owner may announce the change. The waiter channel updates silently to
  // avoid the waiter hearing their own action twice; other clients still refetch.
  return {
    OWNER: [{ ...base, eventId: newEventId(), announcement }],
    CHEF: [{ ...base, eventId: newEventId(), announcement }],
    WAITER: [{ ...base, eventId: newEventId(), announcement: null }],
  };
}

function statusEventPayloads(order, line, newState) {
  const at = new Date().toISOString();
  const eventType = newState === 'SERVED' ? 'order:served' : 'order:status-updated';
  const base = {
    at,
    type: eventType,
    orderId: String(order._id),
    orderNumber: order.orderNumber,
    tableId: String(order.table),
    tableLabel: order.tableLabelSnapshot,
    lineId: String(line._id),
    dishName: line.menuItemNameSnapshot,
    variantName: line.variantNameSnapshot,
    quantity: line.quantity,
    lineState: newState,
    kitchenStatus: deriveKitchenStatus(order.lines),
  };
  const readyAnnouncement =
    newState === 'READY'
      ? {
          kind: 'ORDER_READY',
          speechText: buildReadySpeech({
            tableLabel: order.tableLabelSnapshot,
            dishName: line.menuItemNameSnapshot,
            variantName: line.variantNameSnapshot,
          }),
          tableLabel: order.tableLabelSnapshot,
          dishName: line.menuItemNameSnapshot,
          variantName: line.variantNameSnapshot,
        }
      : null;
  return {
    OWNER: [{ ...base, eventId: newEventId(), announcement: null }],
    CHEF: [{ ...base, eventId: newEventId(), announcement: null }],
    WAITER: [{ ...base, eventId: newEventId(), announcement: readyAnnouncement }],
  };
}

function paidEventPayload(order, paymentMethod) {
  return {
    eventId: newEventId(),
    at: new Date().toISOString(),
    type: 'order:paid',
    orderId: String(order._id),
    orderNumber: order.orderNumber,
    tableId: String(order.table),
    tableLabel: order.tableLabelSnapshot,
    totalPaise: order.totals?.totalPaise ?? 0,
    paymentMethod,
    announcement: null,
  };
}

// ---------------------------------------------------------------------------
// Order creation
// ---------------------------------------------------------------------------

function assertIdempotentMatch(existing, tableId, businessDate) {
  if (String(existing.table) !== String(tableId) || existing.businessDate !== businessDate) {
    throw conflict('IDEMPOTENCY_KEY_REUSED', 'This order attempt is no longer current. Refresh the menu and start a new order.');
  }
}

function normalizeRequestedItems(items) {
  const merged = new Map();
  for (const entry of items) {
    const menuItemId = String(entry.menuItemId);
    const variantId = String(entry.variantId);
    const note = String(entry.note || '').trim().slice(0, 240);
    const quantity = Number(entry.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY) {
      throw badRequest('INVALID_QUANTITY', 'Each item quantity must be a whole number between 1 and 99.');
    }
    const key = `${menuItemId}:${variantId}:${note}`;
    const existing = merged.get(key);
    if (existing) {
      const total = existing.quantity + quantity;
      if (total > MAX_QTY) throw badRequest('INVALID_QUANTITY', 'Combined quantity for one item cannot exceed 99.');
      existing.quantity = total;
    } else {
      merged.set(key, { menuItemId, variantId, quantity, note });
    }
  }
  return [...merged.values()];
}

/**
 * Canonical order pipeline for QR_CUSTOMER, WAITER_MANUAL and OWNER_MANUAL.
 * MongoDB transaction: stock reservation + order number + order + audit commit together.
 */
export async function createOrder({
  table,
  settings,
  now = new Date(),
  source,
  actor,
  idempotencyKey,
  items,
  note = '',
}) {
  const tableId = String(table.id || table._id);
  const businessDate = resolveBusinessDate(settings, now);
  const key = String(idempotencyKey || crypto.randomUUID()).trim();
  if (!key || key.length > 120) throw badRequest('INVALID_IDEMPOTENCY_KEY', 'A valid checkout key is required.');
  if (!Array.isArray(items) || items.length === 0) throw badRequest('EMPTY_ORDER', 'Add at least one dish before ordering.');
  if (items.length > 60) throw badRequest('TOO_MANY_ITEMS', 'This order has too many lines.');

  const existing = await Order.findOne({ idempotencyKey: key });
  if (existing) {
    assertIdempotentMatch(existing, tableId, businessDate);
    return { order: existing, reused: true };
  }

  const requested = normalizeRequestedItems(items);
  const menuItemIds = [...new Set(requested.map((line) => line.menuItemId))];
  if (menuItemIds.some((id) => !mongoose.isValidObjectId(id))) throw badRequest('INVALID_ITEM', 'One of the selected dishes is invalid.');
  const candidateItems = await MenuItem.find({ _id: { $in: menuItemIds } }).lean();
  await ensureDailyPreparation(businessDate, candidateItems);

  const cleanNote = String(note || '').trim().slice(0, 400);
  const session = await mongoose.startSession();
  let result = null;
  try {
    await session.withTransaction(async () => {
      const duplicate = await Order.findOne({ idempotencyKey: key }).session(session);
      if (duplicate) {
        assertIdempotentMatch(duplicate, tableId, businessDate);
        result = { order: duplicate, reused: true };
        return;
      }

      const activeCategories = await MenuCategory.find({ active: true }).select('_id').session(session).lean();
      const activeCategoryIds = new Set(activeCategories.map((category) => String(category._id)));
      const items = await MenuItem.find({ _id: { $in: menuItemIds }, active: true }).session(session).lean();
      const itemMap = new Map(items.map((item) => [String(item._id), item]));
      const taxSnapshot = buildTaxSnapshot(settings);

      const buildLine = (requestedLine) => {
        const item = itemMap.get(requestedLine.menuItemId);
        if (!item || !activeCategoryIds.has(String(item.category))) {
          throw conflict('ITEM_UNAVAILABLE', 'A selected dish is no longer available. Refresh the menu and try again.');
        }
        const variant = item.variants.find((entry) => String(entry._id) === requestedLine.variantId);
        if (!variant || variant.active === false) {
          throw conflict('ITEM_UNAVAILABLE', `${item.name} — the selected portion is no longer available.`);
        }
        const rateBps = effectiveRateBps(item.taxRateBps, settings);
        const financials = computeLineFinancials({
          unitPricePaise: variant.pricePaise,
          quantity: requestedLine.quantity,
          rateBps,
          taxEnabled: taxSnapshot.enabled,
          pricesIncludeTax: taxSnapshot.pricesIncludeTax,
        });
        return {
          menuItemId: item._id,
          menuItemNameSnapshot: item.name,
          variantId: variant._id,
          variantNameSnapshot: variant.name,
          quantity: requestedLine.quantity,
          consumptionAmount: variant.consumptionAmount,
          stockUnit: item.stockUnit,
          unitPricePaise: variant.pricePaise,
          taxRateBps: rateBps,
          taxCategory: item.taxCategory || '',
          ...financials,
          state: 'NEW',
          note: requestedLine.note,
        };
      };

      const lines = requested.map(buildLine);

      // Aggregate required daily-preparation quantity per dish and reserve atomically.
      const needsByItem = new Map();
      for (const line of lines) {
        const consumption = Math.max(0, line.consumptionAmount || 0);
        if (consumption <= 0) continue;
        const need = consumption * line.quantity;
        const current = needsByItem.get(String(line.menuItemId)) || { need: 0, item: itemMap.get(String(line.menuItemId)), sampleLine: line };
        current.need += need;
        needsByItem.set(String(line.menuItemId), current);
      }
      for (const { need, item, sampleLine } of needsByItem.values()) {
        const reserved = await DailyPreparation.findOneAndUpdate(
          {
            businessDate,
            menuItem: item._id,
            manualOutOfStock: false,
            remainingQuantity: { $gte: need },
          },
          {
            // A reservation changes the numbers, not who adjusted today's preparation.
            $inc: { reservedQuantity: need, remainingQuantity: -need },
          },
          { returnDocument: 'after', session },
        );
        if (!reserved) {
          const prep = await DailyPreparation.findOne({ businessDate, menuItem: item._id }).session(session).lean();
          let message = `${item.name} (${sampleLine.variantNameSnapshot}) is no longer available in that quantity.`;
          if (prep?.manualOutOfStock) message = `${item.name} is marked out of stock for today.`;
          else if (prep) {
            const portions = sampleLine.consumptionAmount > 0 ? Math.floor(prep.remainingQuantity / sampleLine.consumptionAmount) : 0;
            message =
              portions > 0
                ? `Only ${portions} portion${portions === 1 ? '' : 's'} of ${item.name} (${sampleLine.variantNameSnapshot}) remain today.`
                : `${item.name} (${sampleLine.variantNameSnapshot}) is sold out for today.`;
          }
          throw conflict('ITEM_UNAVAILABLE', message, {
            menuItemId: String(item._id),
            variantId: String(sampleLine.variantId),
            itemName: item.name,
            variantName: sampleLine.variantNameSnapshot,
          });
        }
      }

      const counter = await Counter.findOneAndUpdate(
        { _id: `order:${businessDate}` },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after', session, setDefaultsOnInsert: true },
      );
      const orderNumber = `FQ-${businessDate.replaceAll('-', '').slice(2)}-${String(counter.seq).padStart(4, '0')}`;
      const totals = sumOrderTotals(lines);

      const [created] = await Order.create(
        [
          {
            orderNumber,
            table: tableId,
            tableLabelSnapshot: table.label,
            businessDate,
            source,
            idempotencyKey: key,
            lines,
            note: cleanNote,
            paymentStatus: 'UNPAID',
            totals,
            taxSnapshot,
            createdBy: { actorType: actor.actorType, actorId: actor.actorId || null, name: actor.name || '' },
            createdAt: now,
            updatedAt: now,
          },
        ],
        { session },
      );
      await OrderAuditEvent.create(
        [
          {
            order: created._id,
            orderNumber,
            tableLabelSnapshot: table.label,
            businessDate,
            type: 'ORDER_CREATED',
            actorType: actor.actorType,
            actorId: actor.actorId || null,
            actorName: actor.name || '',
            at: now,
          },
        ],
        { session },
      );
      result = { order: created, reused: false };
    });
  } catch (error) {
    if (error?.code === 11000 && error?.keyPattern?.idempotencyKey) {
      const duplicate = await Order.findOne({ idempotencyKey: key });
      if (duplicate) {
        assertIdempotentMatch(duplicate, tableId, businessDate);
        return { order: duplicate, reused: true };
      }
    }
    throw error;
  } finally {
    await session.endSession();
  }

  if (!result.reused) {
    await publishRoleEvents(settings, createdEventPayloads(result.order));
  }
  return result;
}

export async function listTodayOrders(settings, now = new Date()) {
  const businessDate = resolveBusinessDate(settings, now);
  return Order.find({ businessDate }).sort({ createdAt: 1 }).lean();
}

// ---------------------------------------------------------------------------
// Waiter edits before preparation (WAITER only)
// ---------------------------------------------------------------------------

export async function editLineQuantity({ orderId, lineId, newQuantity, reason = '', staff, settings, now = new Date() }) {
  if (staff.role !== 'WAITER') throw forbidden('Only a waiter can change or cancel order quantities.');
  if (!Number.isInteger(newQuantity) || newQuantity < 0 || newQuantity > MAX_QTY) {
    throw badRequest('INVALID_QUANTITY', 'Quantity must be a whole number between 0 and 99.');
  }
  const businessDate = resolveBusinessDate(settings, now);
  const session = await mongoose.startSession();
  let outcome = null;
  try {
    await session.withTransaction(async () => {
      const order = await Order.findById(orderId).session(session);
      if (!order) throw notFound('Order not found.');
      if (order.businessDate !== businessDate) {
        throw conflict('ORDER_NOT_CURRENT_DAY', 'Only current business-day orders can be edited.');
      }
      if (order.paymentStatus === 'PAID') {
        throw conflict('ORDER_ALREADY_PAID', 'This ticket is already paid and can no longer be edited.');
      }
      const line = order.lines.id(lineId);
      if (!line) throw notFound('Order line not found.');
      if (line.state === 'CANCELLED') {
        throw conflict('LINE_ALREADY_CANCELLED', 'This item was already cancelled.');
      }
      if (line.state !== 'NEW') {
        throw conflict('KITCHEN_STARTED', 'Kitchen has started preparing this item. Ask the kitchen before changing it.');
      }
      const oldQuantity = line.quantity;
      if (newQuantity === oldQuantity) {
        outcome = { order, changed: false, line, oldQuantity, newQuantity };
        return;
      }

      const delta = newQuantity - oldQuantity;
      const consumption = Math.max(0, line.consumptionAmount || 0);
      if (delta !== 0 && consumption > 0) {
        const prep = await DailyPreparation.findOne({ businessDate, menuItem: line.menuItemId }).session(session);
        if (!prep) throw conflict('PREPARATION_NOT_FOUND', 'Daily preparation for this dish was not found. Refresh and try again.');
        if (delta < 0) {
          const release = Math.abs(delta) * consumption;
          const updatedPrep = await DailyPreparation.findOneAndUpdate(
            { _id: prep._id, reservedQuantity: { $gte: release } },
            { $inc: { reservedQuantity: -release, remainingQuantity: release } },
            { returnDocument: 'after', session },
          );
          if (!updatedPrep) throw conflict('CONCURRENT_UPDATE', 'Dish availability changed at the same time. Refresh and try again.');
        } else {
          const extra = delta * consumption;
          const updatedPrep = await DailyPreparation.findOneAndUpdate(
            { _id: prep._id, manualOutOfStock: false, remainingQuantity: { $gte: extra } },
            { $inc: { reservedQuantity: extra, remainingQuantity: -extra } },
            { returnDocument: 'after', session },
          );
          if (!updatedPrep) {
            throw conflict('ITEM_UNAVAILABLE', `Not enough ${line.menuItemNameSnapshot} remains today to increase this quantity.`);
          }
        }
      }

      const at = new Date();
      const financials = computeStoredLineFinancials(line, order.taxSnapshot, newQuantity);
      line.quantity = newQuantity;
      line.taxablePaise = financials.taxablePaise;
      line.taxPaise = financials.taxPaise;
      line.totalPaise = financials.totalPaise;
      if (newQuantity === 0) {
        line.state = 'CANCELLED';
        line.cancelledAt = at;
        line.cancellation = {
          originalQuantity: oldQuantity,
          removedQuantity: oldQuantity,
          remainingQuantity: 0,
          byStaffId: staff.id,
          byName: staff.name,
          at,
          reason: String(reason || '').trim().slice(0, 240),
        };
      }
      order.totals = sumOrderTotals(order.lines);
      await order.save({ session });

      await OrderAuditEvent.create(
        [
          {
            order: order._id,
            orderNumber: order.orderNumber,
            tableLabelSnapshot: order.tableLabelSnapshot,
            businessDate,
            type: newQuantity === 0 ? 'ITEM_CANCELLED' : 'ITEM_QTY_CHANGED',
            itemLineId: line._id,
            menuItemNameSnapshot: line.menuItemNameSnapshot,
            variantNameSnapshot: line.variantNameSnapshot,
            oldQuantity,
            newQuantity,
            removedQuantity: oldQuantity - newQuantity,
            originalQuantity: oldQuantity,
            actorType: 'STAFF',
            actorId: staff.id,
            actorName: staff.name,
            reason: String(reason || '').trim().slice(0, 240),
            at,
          },
        ],
        { session },
      );
      outcome = { order, changed: true, line, oldQuantity, newQuantity };
    });
  } finally {
    await session.endSession();
  }

  if (outcome.changed) {
    await publishRoleEvents(
      settings,
      editEventPayloads(outcome.order, { oldQuantity: outcome.oldQuantity, newQuantity: outcome.newQuantity, line: outcome.line }),
    );
  }
  return { order: outcome.order, changed: outcome.changed };
}

// ---------------------------------------------------------------------------
// Kitchen / serving transitions
// ---------------------------------------------------------------------------

const ALLOWED_TRANSITIONS = Object.freeze({
  CHEF: { NEW: 'PREPARING', PREPARING: 'READY' },
  WAITER: { READY: 'SERVED' },
});

export async function updateLineStatus({ orderId, lineId, newState, staff, settings, now = new Date() }) {
  if (!STAFF_ROLES.includes(staff.role)) throw forbidden();
  if (!LINE_STATES.includes(newState) || newState === 'CANCELLED') throw badRequest('INVALID_STATE', 'Invalid preparation state.');
  const businessDate = resolveBusinessDate(settings, now);
  const session = await mongoose.startSession();
  let outcome = null;
  try {
    await session.withTransaction(async () => {
      const order = await Order.findById(orderId).session(session);
      if (!order) throw notFound('Order not found.');
      if (order.businessDate !== businessDate) {
        throw conflict('ORDER_NOT_CURRENT_DAY', 'Only current business-day orders are shown in the live kitchen.');
      }
      const line = order.lines.id(lineId);
      if (!line) throw notFound('Order line not found.');
      if (line.state === 'CANCELLED') throw conflict('LINE_CANCELLED', 'This item was cancelled and cannot be prepared.');
      const allowed = ALLOWED_TRANSITIONS[staff.role] || {};
      const oldState = line.state;
      if (allowed[oldState] !== newState) {
        const label = staff.role === 'CHEF' ? 'The kitchen' : 'A waiter';
        throw conflict('INVALID_STATE_TRANSITION', `${label} cannot move this item from ${oldState} to ${newState}.`);
      }
      line.state = newState;
      line.statusChangedAt = new Date();
      await order.save({ session });
      await OrderAuditEvent.create(
        [
          {
            order: order._id,
            orderNumber: order.orderNumber,
            tableLabelSnapshot: order.tableLabelSnapshot,
            businessDate,
            type: 'ITEM_STATUS_CHANGED',
            itemLineId: line._id,
            menuItemNameSnapshot: line.menuItemNameSnapshot,
            variantNameSnapshot: line.variantNameSnapshot,
            oldState,
            newState,
            actorType: 'STAFF',
            actorId: staff.id,
            actorName: staff.name,
            at: new Date(),
          },
        ],
        { session },
      );
      outcome = { order, line };
    });
  } finally {
    await session.endSession();
  }
  const order = outcome.order;
  await publishRoleEvents(settings, statusEventPayloads(order, outcome.line, newState));
  return order;
}

// ---------------------------------------------------------------------------
// Owner settlement — explicit selected unpaid ticket IDs only
// ---------------------------------------------------------------------------

export async function settleSelectedOrders({ orderIds, tableId, paymentMethod, owner, settings, now = new Date() }) {
  if (!Array.isArray(orderIds) || orderIds.length === 0) throw badRequest('NO_ORDERS_SELECTED', 'Select at least one unpaid ticket.');
  const ids = [...new Set(orderIds.map(String))];
  if (ids.some((id) => !mongoose.isValidObjectId(id))) throw badRequest('INVALID_ORDER_ID', 'One of the selected tickets is invalid.');
  if (!mongoose.isValidObjectId(tableId)) throw badRequest('INVALID_TABLE_ID', 'A valid table is required.');
  if (!PAYMENT_METHODS.includes(paymentMethod)) throw badRequest('INVALID_PAYMENT_METHOD', 'Choose a valid payment method.');
  const businessDate = resolveBusinessDate(settings, now);

  const session = await mongoose.startSession();
  let outcome = null;
  try {
    await session.withTransaction(async () => {
      const orders = await Order.find({ _id: { $in: ids } }).session(session);
      if (orders.length !== ids.length) throw notFound('One or more selected tickets were not found.');
      if (orders.some((order) => String(order.table) !== String(tableId))) {
        throw conflict('ORDER_TABLE_MISMATCH', 'All selected tickets must belong to the same table.');
      }
      if (orders.some((order) => order.businessDate !== businessDate)) {
        throw conflict('ORDER_NOT_CURRENT_DAY', 'Only current business-day tickets can be settled from the live board.');
      }
      if (orders.every((order) => order.paymentStatus === 'PAID')) {
        // Idempotent retry of an already-committed settlement: never add sales twice.
        outcome = { orders, alreadyPaid: true, totalPaise: orders.reduce((sum, order) => sum + (order.totals?.totalPaise || 0), 0) };
        return;
      }
      if (orders.some((order) => order.paymentStatus !== 'UNPAID')) {
        throw conflict('ORDER_NOT_UNPAID', 'One of the selected tickets is already paid. Refresh the table board.');
      }

      const paidAt = new Date(now);
      const totalPaise = orders.reduce((sum, order) => sum + (order.totals?.totalPaise || 0), 0);
      const taxPaise = orders.reduce((sum, order) => sum + (order.totals?.taxPaise || 0), 0);
      const discountPaise = orders.reduce((sum, order) => sum + (order.totals?.discountPaise || 0), 0);

      const updateResult = await Order.updateMany(
        { _id: { $in: ids }, table: tableId, businessDate, paymentStatus: 'UNPAID' },
        { $set: { paymentStatus: 'PAID', paymentMethod, paidAt, paidBy: owner._id } },
        { session },
      );
      if (updateResult.modifiedCount !== ids.length) {
        throw conflict('ORDER_CHANGED', 'A selected ticket changed at the same time. Refresh and try again.');
      }

      await DailySalesSummary.findOneAndUpdate(
        { businessDate },
        {
          $inc: {
            collectedTotalPaise: totalPaise,
            paidOrderCount: ids.length,
            taxCollectedPaise: taxPaise,
            discountTotalPaise: discountPaise,
            [`paymentTotals.${paymentMethod}`]: totalPaise,
          },
        },
        { upsert: true, returnDocument: 'after', session, setDefaultsOnInsert: true },
      );

      const itemAggregates = new Map();
      for (const order of orders) {
        for (const line of order.lines) {
          if (line.state === 'CANCELLED' || line.quantity <= 0) continue;
          const key = String(line.menuItemId);
          const existing = itemAggregates.get(key) || {
            menuItemId: line.menuItemId,
            itemNameSnapshot: line.menuItemNameSnapshot,
            quantitySold: 0,
            salesPaise: 0,
          };
          existing.quantitySold += line.quantity;
          existing.salesPaise += line.totalPaise || 0;
          itemAggregates.set(key, existing);
        }
      }
      for (const [itemKey, aggregate] of itemAggregates) {
        await DailyItemSales.findOneAndUpdate(
          { businessDate, itemKey },
          {
            $inc: { quantitySold: aggregate.quantitySold, salesPaise: aggregate.salesPaise },
            $setOnInsert: { businessDate, itemKey, menuItemId: aggregate.menuItemId, itemNameSnapshot: aggregate.itemNameSnapshot },
          },
          { upsert: true, session, setDefaultsOnInsert: true },
        );
      }

      await OrderAuditEvent.insertMany(
        orders.map((order) => ({
          order: order._id,
          orderNumber: order.orderNumber,
          tableLabelSnapshot: order.tableLabelSnapshot,
          businessDate,
          type: 'ORDER_PAID',
          actorType: 'OWNER',
          actorId: owner._id,
          actorName: owner.name,
          at: paidAt,
        })),
        { session },
      );

      const updated = await Order.find({ _id: { $in: ids } }).session(session);
      outcome = { orders: updated, alreadyPaid: false, totalPaise };
    });
  } finally {
    await session.endSession();
  }

  if (!outcome.alreadyPaid) {
    const events = outcome.orders.map((order) => paidEventPayload(order, paymentMethod));
    await publishRoleEvents(settings, { OWNER: events });
  }
  return outcome;
}
