import { DailyItemSales } from '../models/DailyItemSales.js';
import { DailySalesSummary } from '../models/DailySalesSummary.js';
import { MenuItem } from '../models/MenuItem.js';
import { PAYMENT_METHODS } from '../utils/constants.js';
import { badRequest } from '../utils/http-error.js';
import { addDays, assertDateString } from '../utils/time.js';
import { resolveBusinessDate } from './settings.service.js';

export const SALES_PERIODS = Object.freeze([
  'TODAY',
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'HALF_YEARLY',
  'YEARLY',
  'LIFETIME',
  'CUSTOM',
]);

const pad2 = (value) => String(value).padStart(2, '0');

/**
 * Calendar periods are period-to-date in the restaurant's business dates:
 * WEEKLY = Monday..today, MONTHLY = 1st..today, QUARTERLY/HALF_YEARLY/YEARLY = current calendar period..today.
 */
export function resolvePeriodRange(period, { from, to } = {}, today) {
  const key = String(period || 'TODAY').toUpperCase();
  if (!SALES_PERIODS.includes(key)) throw badRequest('INVALID_PERIOD', 'Choose a valid sales period.');
  if (key === 'CUSTOM') {
    if (!assertDateString(from) || !assertDateString(to)) throw badRequest('INVALID_DATE_RANGE', 'Choose a valid from and to date.');
    if (from > to) throw badRequest('INVALID_DATE_RANGE', 'The start date must be on or before the end date.');
    if (to > today) throw badRequest('FUTURE_DATE_RANGE', "The custom range cannot end after today's business date.");
    return { period: key, from, to };
  }
  if (key === 'TODAY') return { period: key, from: today, to: today };
  const [year, month] = today.split('-').map(Number);
  if (key === 'WEEKLY') {
    const dow = new Date(Date.UTC(year, month - 1, Number(today.slice(8, 10)))).getUTCDay();
    return { period: key, from: addDays(today, -((dow + 6) % 7)), to: today };
  }
  if (key === 'MONTHLY') return { period: key, from: `${year}-${pad2(month)}-01`, to: today };
  if (key === 'QUARTERLY') {
    const quarterStartMonth = Math.floor((month - 1) / 3) * 3 + 1;
    return { period: key, from: `${year}-${pad2(quarterStartMonth)}-01`, to: today };
  }
  if (key === 'HALF_YEARLY') {
    return { period: key, from: `${year}-${month <= 6 ? '01' : '07'}-01`, to: today };
  }
  if (key === 'YEARLY') return { period: key, from: `${year}-01-01`, to: today };
  // LIFETIME is resolved by the caller after finding the earliest summary date.
  return { period: 'LIFETIME', from: today, to: today };
}

export function sharePercent(quantity, totalUnits) {
  if (!totalUnits || quantity <= 0) return 0;
  return Math.round((quantity / totalUnits) * 10000) / 100;
}

/**
 * Single source of truth for the Sales page, its chart, Top 3 / Lowest 3 and the PDF report.
 * Collected sales come from PAID ticket aggregates only; cancelled quantities are never added.
 */
export async function getSalesReport(settings, { period = 'TODAY', from, to } = {}, now = new Date()) {
  const today = resolveBusinessDate(settings, now);
  let range = resolvePeriodRange(period, { from, to }, today);
  if (range.period === 'LIFETIME') {
    const earliest = await DailySalesSummary.findOne({}).sort({ businessDate: 1 }).select('businessDate').lean();
    range = { ...range, from: earliest?.businessDate || today };
  }

  const [summaries, itemDocs, activeItems] = await Promise.all([
    DailySalesSummary.find({ businessDate: { $gte: range.from, $lte: range.to } }).sort({ businessDate: 1 }).lean(),
    DailyItemSales.find({ businessDate: { $gte: range.from, $lte: range.to } }).sort({ businessDate: 1, createdAt: 1 }).lean(),
    MenuItem.find({ active: true }).select('name').sort({ name: 1 }).lean(),
  ]);

  const totals = {
    collectedTotalPaise: 0,
    paidOrderCount: 0,
    taxCollectedPaise: 0,
    discountTotalPaise: 0,
  };
  const paymentBreakdown = Object.fromEntries(PAYMENT_METHODS.map((method) => [method, 0]));
  const daily = summaries.map((summary) => {
    totals.collectedTotalPaise += summary.collectedTotalPaise || 0;
    totals.paidOrderCount += summary.paidOrderCount || 0;
    totals.taxCollectedPaise += summary.taxCollectedPaise || 0;
    totals.discountTotalPaise += summary.discountTotalPaise || 0;
    for (const method of PAYMENT_METHODS) paymentBreakdown[method] += summary.paymentTotals?.[method] || 0;
    return {
      businessDate: summary.businessDate,
      collectedTotalPaise: summary.collectedTotalPaise || 0,
      paidOrderCount: summary.paidOrderCount || 0,
      taxCollectedPaise: summary.taxCollectedPaise || 0,
      discountTotalPaise: summary.discountTotalPaise || 0,
      paymentTotals: Object.fromEntries(PAYMENT_METHODS.map((method) => [method, summary.paymentTotals?.[method] || 0])),
    };
  });

  const itemMap = new Map();
  for (const doc of itemDocs) {
    const entry = itemMap.get(doc.itemKey) || {
      itemKey: doc.itemKey,
      menuItemId: String(doc.menuItemId),
      name: doc.itemNameSnapshot,
      quantitySold: 0,
      salesPaise: 0,
      sold: true,
    };
    entry.quantitySold += doc.quantitySold || 0;
    entry.salesPaise += doc.salesPaise || 0;
    // Sorted by businessDate ascending, so the latest stored snapshot wins for display.
    entry.name = doc.itemNameSnapshot;
    itemMap.set(doc.itemKey, entry);
  }

  let totalUnits = 0;
  for (const entry of itemMap.values()) totalUnits += entry.quantitySold;
  const hasSales = totalUnits > 0 && totals.collectedTotalPaise > 0;

  const items = [];
  let topSellers = [];
  let lowestSellers = [];
  if (hasSales) {
    for (const entry of itemMap.values()) {
      if (entry.quantitySold <= 0) continue;
      items.push({ ...entry, sharePercent: sharePercent(entry.quantitySold, totalUnits), zeroSales: false });
    }
    for (const active of activeItems) {
      const key = String(active._id);
      if (!itemMap.has(key)) {
        items.push({
          itemKey: key,
          menuItemId: key,
          name: active.name,
          quantitySold: 0,
          salesPaise: 0,
          sharePercent: 0,
          sold: false,
          zeroSales: true,
          active: true,
        });
      }
    }
    const byQuantityDesc = (a, b) => b.quantitySold - a.quantitySold || b.salesPaise - a.salesPaise || a.name.localeCompare(b.name);
    const byQuantityAsc = (a, b) => a.quantitySold - b.quantitySold || a.salesPaise - b.salesPaise || a.name.localeCompare(b.name);
    const soldItems = items.filter((item) => item.quantitySold > 0);
    topSellers = [...soldItems].sort(byQuantityDesc).slice(0, 3);
    lowestSellers = [...items].sort(byQuantityAsc).slice(0, 3);
    items.sort(byQuantityDesc);
  }

  totals.totalUnits = totalUnits;
  totals.soldDishCount = items.filter((item) => item.quantitySold > 0).length;
  totals.hasSales = hasSales;

  return {
    businessDate: today,
    period: range.period,
    from: range.from,
    to: range.to,
    totals,
    paymentBreakdown,
    daily,
    items,
    topSellers,
    lowestSellers,
    notes: {
      chart: 'Share is the percentage of total dish units/portions sold in this period — not profit or margin.',
      lowest: 'Lowest sellers include active dishes with zero sales in this period. Recently added or temporarily unavailable dishes can appear here; this is sales data, not a quality or profit ranking.',
      collected: 'Collected sales include paid tickets only. Unpaid tickets and cancelled quantities are excluded.',
    },
  };
}
