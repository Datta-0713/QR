import { listTodayOrders } from './order.service.js';
import { listDailyPreparation } from './preparation.service.js';
import { resolveBusinessDate } from './settings.service.js';

/** Compact reception overview built from the current day's tickets and prepared-dish board. */
export async function getOverview(settings, now = new Date()) {
  const businessDate = resolveBusinessDate(settings, now);
  const [orders, preparation] = await Promise.all([listTodayOrders(settings, now), listDailyPreparation(settings, now)]);
  let collectedTotalPaise = 0;
  let outstandingTotalPaise = 0;
  let paidOrderCount = 0;
  let unpaidOrderCount = 0;
  const kitchenCounts = { NEW: 0, PREPARING: 0, READY: 0, SERVED: 0, CANCELLED: 0 };
  const tableMap = new Map();
  const unpaidOrders = [];

  for (const order of orders) {
    const total = order.totals?.totalPaise || 0;
    const kitchenStatus = deriveStatus(order.lines);
    kitchenCounts[kitchenStatus] += 1;
    const tableId = String(order.table);
    const group = tableMap.get(tableId) || {
      tableId,
      tableLabel: order.tableLabelSnapshot,
      paidCount: 0,
      unpaidCount: 0,
      unpaidTotalPaise: 0,
      paidTotalPaise: 0,
      ticketCount: 0,
    };
    group.ticketCount += 1;
    if (order.paymentStatus === 'PAID') {
      collectedTotalPaise += total;
      paidOrderCount += 1;
      group.paidCount += 1;
      group.paidTotalPaise += total;
    } else {
      outstandingTotalPaise += total;
      unpaidOrderCount += 1;
      group.unpaidCount += 1;
      group.unpaidTotalPaise += total;
      unpaidOrders.push({
        id: String(order._id),
        orderNumber: order.orderNumber,
        tableId,
        tableLabel: order.tableLabelSnapshot,
        totalPaise: total,
        kitchenStatus,
        createdAt: order.createdAt,
      });
    }
    tableMap.set(tableId, group);
  }

  const lowStock = preparation.items.filter(
    (item) => !item.manualOutOfStock && item.variants.some((variant) => variant.active && variant.availableQuantity !== null && variant.availableQuantity > 0 && variant.availableQuantity <= 3),
  );
  const soldOut = preparation.items.filter((item) => item.manualOutOfStock || !item.dishAvailable);

  return {
    businessDate,
    sales: {
      collectedTotalPaise,
      outstandingTotalPaise,
      paidOrderCount,
      unpaidOrderCount,
      orderCount: orders.length,
    },
    kitchenCounts,
    tables: [...tableMap.values()].sort((a, b) => a.tableLabel.localeCompare(b.tableLabel, undefined, { numeric: true })),
    unpaidOrders,
    preparation: {
      totalActiveDishes: preparation.items.length,
      soldOutCount: soldOut.length,
      lowStockCount: lowStock.length,
      lowStock: lowStock.slice(0, 6).map((item) => ({ menuItemId: item.menuItemId, name: item.name, stockUnit: item.stockUnit, remainingQuantity: item.remainingQuantity })),
    },
  };
}

function deriveStatus(lines = []) {
  const active = lines.filter((line) => line.state !== 'CANCELLED');
  if (!active.length) return 'CANCELLED';
  if (active.every((line) => line.state === 'SERVED')) return 'SERVED';
  if (active.every((line) => line.state === 'READY' || line.state === 'SERVED')) return 'READY';
  if (active.some((line) => ['PREPARING', 'READY', 'SERVED'].includes(line.state))) return 'PREPARING';
  return 'NEW';
}
