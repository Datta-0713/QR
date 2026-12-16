import { DailyPreparation } from '../models/DailyPreparation.js';
import { MenuItem } from '../models/MenuItem.js';
import { PreparationAuditEvent } from '../models/PreparationAuditEvent.js';
import { conflict, notFound } from '../utils/http-error.js';
import { resolveBusinessDate } from './settings.service.js';
import { newEventId, publishRoleEvents } from './realtime.service.js';

/** Create today's preparation row from the standard default on first use. */
export async function ensureDailyPreparation(businessDate, items) {
  if (!items?.length) return;
  const ops = items.map((item) => ({
    updateOne: {
      filter: { businessDate, menuItem: item._id },
      update: {
        $setOnInsert: {
          businessDate,
          menuItem: item._id,
          itemNameSnapshot: item.name,
          preparedQuantity: item.standardDailyPreparedQuantity,
          reservedQuantity: 0,
          remainingQuantity: item.standardDailyPreparedQuantity,
          manualOutOfStock: false,
          outOfStockReason: '',
        },
      },
      upsert: true,
    },
  }));
  try {
    await DailyPreparation.bulkWrite(ops, { ordered: false });
  } catch (error) {
    // A simultaneous request may have inserted the same (businessDate, menuItem) row first.
    const duplicateOnly = error?.code === 11000 || error?.writeErrors?.every((entry) => entry.code === 11000);
    if (!duplicateOnly) throw error;
  }
}

export function variantAvailability(prep, variant) {
  if (!variant || variant.active === false) return { available: false, availableQuantity: 0 };
  if (prep?.manualOutOfStock) return { available: false, availableQuantity: 0 };
  const consumption = Math.max(0, Number(variant.consumptionAmount) || 0);
  if (consumption === 0) return { available: true, availableQuantity: null }; // untracked quantity
  const remaining = Math.max(0, Number(prep?.remainingQuantity) || 0);
  const portions = Math.floor(remaining / consumption);
  return { available: portions > 0, availableQuantity: portions };
}

export function dishAvailability(prep, item) {
  const variants = item.variants.map((variant) => ({
    variantId: String(variant._id),
    name: variant.name,
    active: variant.active !== false,
    consumptionAmount: variant.consumptionAmount,
    ...variantAvailability(prep, variant),
  }));
  return {
    manualOutOfStock: Boolean(prep?.manualOutOfStock),
    dishAvailable: !prep?.manualOutOfStock && variants.some((v) => v.active && v.available),
    variants,
  };
}

export function serializePrepItem(item, prep) {
  const p = prep?.toObject ? prep.toObject() : prep;
  const availability = dishAvailability(p, item);
  return {
    id: String(p?._id || ''),
    menuItemId: String(item._id),
    name: item.name,
    stockUnit: item.stockUnit,
    standardDailyPreparedQuantity: item.standardDailyPreparedQuantity,
    preparedQuantity: p?.preparedQuantity ?? item.standardDailyPreparedQuantity,
    reservedQuantity: p?.reservedQuantity ?? 0,
    remainingQuantity: p?.remainingQuantity ?? item.standardDailyPreparedQuantity,
    isOverridden: (p?.preparedQuantity ?? item.standardDailyPreparedQuantity) !== item.standardDailyPreparedQuantity,
    manualOutOfStock: Boolean(p?.manualOutOfStock),
    outOfStockReason: p?.outOfStockReason || '',
    dishAvailable: availability.dishAvailable,
    variants: item.variants.map((variant) => {
      const check = availability.variants.find((v) => v.variantId === String(variant._id));
      return {
        id: String(variant._id),
        name: variant.name,
        pricePaise: variant.pricePaise,
        consumptionAmount: variant.consumptionAmount,
        active: variant.active !== false,
        available: check?.available ?? false,
        // `null` = not stock-tracked (consumption 0) and orderable; 0 = tracked but none left.
        availableQuantity: check ? (check.availableQuantity ?? null) : 0,
      };
    }),
    adjustedBy: p?.adjustedBy || null,
    adjustedAt: p?.adjustedAt || null,
  };
}

/** Today's prepared-dish board for owner/chef. */
export async function listDailyPreparation(settings, now = new Date()) {
  const businessDate = resolveBusinessDate(settings, now);
  const items = await MenuItem.find({ active: true }).sort({ sortOrder: 1, name: 1 });
  await ensureDailyPreparation(businessDate, items);
  const docs = await DailyPreparation.find({ businessDate, menuItem: { $in: items.map((item) => item._id) } }).lean();
  const byItem = new Map(docs.map((doc) => [String(doc.menuItem), doc]));
  return {
    businessDate,
    items: items.map((item) => serializePrepItem(item, byItem.get(String(item._id)))),
  };
}

/** Availability lookup used by the public QR menu and waiter menu. */
export async function getAvailabilityForItems(settings, items, now = new Date()) {
  const businessDate = resolveBusinessDate(settings, now);
  await ensureDailyPreparation(businessDate, items);
  const docs = await DailyPreparation.find({ businessDate, menuItem: { $in: items.map((item) => item._id) } }).lean();
  const byItem = new Map(docs.map((doc) => [String(doc.menuItem), doc]));
  return { businessDate, byItem };
}

function availabilityEventPayloads(item, updated, eventType) {
  const eventId = newEventId();
  const at = new Date().toISOString();
  const availability = dishAvailability(updated, item);
  const base = { eventId, at, type: eventType, menuItemId: String(item._id), itemName: item.name };
  return {
    owner: [{ ...base, ...availability, preparedQuantity: updated.preparedQuantity, reservedQuantity: updated.reservedQuantity, remainingQuantity: updated.remainingQuantity, stockUnit: item.stockUnit }],
    chef: [{ ...base, ...availability, preparedQuantity: updated.preparedQuantity, reservedQuantity: updated.reservedQuantity, remainingQuantity: updated.remainingQuantity, stockUnit: item.stockUnit }],
    waiter: [{ ...base, ...availability }],
  };
}

export async function updateDailyPreparation({
  actorType,
  actorId,
  actorName,
  menuItemId,
  preparedQuantity,
  manualOutOfStock,
  reason,
  settings,
  now = new Date(),
}) {
  const item = await MenuItem.findById(menuItemId);
  if (!item || !item.active) throw notFound('Dish not found or inactive.');
  const businessDate = resolveBusinessDate(settings, now);
  await ensureDailyPreparation(businessDate, [item]);

  let original;
  let updated;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const current = await DailyPreparation.findOne({ businessDate, menuItem: item._id });
    if (!current) throw notFound('Daily preparation record not found.');
    original = current.toObject();
    const nextPrepared = preparedQuantity === undefined ? current.preparedQuantity : preparedQuantity;
    if (nextPrepared < current.reservedQuantity) {
      throw conflict(
        'PREPARED_BELOW_RESERVED',
        `${current.reservedQuantity} ${item.stockUnit} is already reserved by accepted orders. Today's prepared quantity cannot be lower than that.`,
        { reservedQuantity: current.reservedQuantity, stockUnit: item.stockUnit },
      );
    }
    const set = {
      updatedBy: { actorType, actorId, name: actorName || '' },
      adjustedBy: { actorType, actorId, name: actorName || '' },
      adjustedAt: new Date(),
    };
    if (preparedQuantity !== undefined && preparedQuantity !== current.preparedQuantity) {
      set.preparedQuantity = preparedQuantity;
      set.remainingQuantity = preparedQuantity - current.reservedQuantity;
    }
    if (manualOutOfStock !== undefined && manualOutOfStock !== current.manualOutOfStock) {
      set.manualOutOfStock = manualOutOfStock;
      set.outOfStockReason = manualOutOfStock ? String(reason || current.outOfStockReason || '').trim().slice(0, 240) : '';
    } else if (manualOutOfStock === true && reason !== undefined) {
      set.outOfStockReason = String(reason || '').trim().slice(0, 240);
    }
    // Optimistic guard: reservedQuantity must not have changed since we calculated remaining.
    updated = await DailyPreparation.findOneAndUpdate(
      { _id: current._id, businessDate, reservedQuantity: current.reservedQuantity },
      { $set: set },
      { returnDocument: 'after' },
    );
    if (updated) break;
  }
  if (!updated) throw conflict('CONCURRENT_UPDATE', 'Dish availability changed at the same time. Please try again.');

  const audits = [];
  const at = new Date();
  if (preparedQuantity !== undefined && preparedQuantity !== original.preparedQuantity) {
    audits.push({
      businessDate,
      menuItem: item._id,
      itemNameSnapshot: item.name,
      type: 'PREPARED_QTY_OVERRIDE',
      oldPreparedQuantity: original.preparedQuantity,
      newPreparedQuantity: preparedQuantity,
      reservedQuantity: updated.reservedQuantity,
      actorType,
      actorId,
      actorName: actorName || '',
      at,
    });
  }
  if (manualOutOfStock !== undefined && manualOutOfStock !== original.manualOutOfStock) {
    audits.push({
      businessDate,
      menuItem: item._id,
      itemNameSnapshot: item.name,
      type: manualOutOfStock ? 'OUT_OF_STOCK_SET' : 'OUT_OF_STOCK_CLEARED',
      oldManualOutOfStock: original.manualOutOfStock,
      newManualOutOfStock: manualOutOfStock,
      reservedQuantity: updated.reservedQuantity,
      reason: String(reason || '').slice(0, 240),
      actorType,
      actorId,
      actorName: actorName || '',
      at,
    });
  }
  if (audits.length) await PreparationAuditEvent.insertMany(audits);

  const changed = audits.length > 0;
  if (changed) {
    const events = availabilityEventPayloads(item, updated, 'daily-preparation:updated');
    // Waiters receive an availability-only event type.
    events.waiter = events.waiter.map((event) => ({ ...event, type: 'dish:availability-updated' }));
    await publishRoleEvents(settings, events);
  }
  return { item: serializePrepItem(item, updated), changed };
}
