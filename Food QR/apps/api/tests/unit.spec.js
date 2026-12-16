import { describe, it, expect } from 'vitest';
import {
  bpsToPercentLabel,
  divRoundHalfUp,
  formatPaise,
  percentToBps,
  rupeesToPaise,
} from '../src/utils/money.js';
import {
  buildTaxSnapshot,
  computeLineFinancials,
  computeStoredLineFinancials,
  effectiveRateBps,
  effectiveTaxEnabled,
  receiptDocumentTitle,
  splitTaxForDisplay,
  sumOrderTotals,
} from '../src/services/billing.service.js';
import {
  addDays,
  assertDateString,
  businessDateOf,
  businessDayRange,
  businessRange,
  dateRangeList,
  parseTimeToMinutes,
  zonedDateTimeToUtc,
} from '../src/utils/time.js';
import { resolvePeriodRange, sharePercent } from '../src/services/sales.service.js';
import {
  buildCancellationSpeech,
  buildNewOrderSpeech,
  buildReadySpeech,
} from '../src/services/speech.service.js';
import {
  hindiItemPhrase,
  hindiNumber,
  hindiTableLabel,
  sanitizeSpeechText,
} from '../src/utils/sanitize.js';
import {
  dishAvailability,
  serializePrepItem,
  variantAvailability,
} from '../src/services/preparation.service.js';
import {
  stripMoneyFromOrderingMenu,
  stripMoneyFromPrepBoard,
  stripMoneyFromPrepItem,
} from '../src/services/menu.service.js';
import { channelNameFor } from '../src/services/realtime.service.js';

const DEVANAGARI = /[\u0900-\u097F]/;

describe('money helpers', () => {
  it('formats integer paise as grouped rupees', () => {
    expect(formatPaise(0)).toBe('₹0.00');
    expect(formatPaise(5)).toBe('₹0.05');
    expect(formatPaise(16000)).toBe('₹160.00');
    expect(formatPaise(123456789)).toBe('₹12,34,567.89'.replace('12,34,567', '1,234,567'));
    expect(formatPaise(16000, { withSymbol: false })).toBe('160.00');
    expect(formatPaise(-250, { withSymbol: false })).toBe('-2.50');
    expect(formatPaise(Number.NaN)).toBe('₹0.00');
  });

  it('parses rupee input to paise without floating point', () => {
    expect(rupeesToPaise('249')).toBe(24900);
    expect(rupeesToPaise('249.5')).toBe(24950);
    expect(rupeesToPaise('12.34')).toBe(1234);
    expect(rupeesToPaise('0.05')).toBe(5);
    expect(rupeesToPaise(12.34)).toBe(1234);
    expect(rupeesToPaise('-5')).toBe(-500);
    expect(rupeesToPaise('1.234')).toBeNull();
    expect(rupeesToPaise('abc')).toBeNull();
    expect(rupeesToPaise('')).toBeNull();
  });

  it('rounds half up with integer maths', () => {
    expect(divRoundHalfUp(1, 2)).toBe(1);
    expect(divRoundHalfUp(3, 2)).toBe(2);
    expect(divRoundHalfUp(5, 2)).toBe(3);
    expect(divRoundHalfUp(4, 2)).toBe(2);
    expect(divRoundHalfUp(0, 7)).toBe(0);
    expect(() => divRoundHalfUp(1, 0)).toThrow();
  });

  it('converts between percent labels and basis points', () => {
    expect(bpsToPercentLabel(500)).toBe('5%');
    expect(bpsToPercentLabel(1250)).toBe('12.5%');
    expect(bpsToPercentLabel(1205)).toBe('12.05%');
    expect(bpsToPercentLabel(0)).toBe('0%');
    expect(percentToBps('5')).toBe(500);
    expect(percentToBps('5.5')).toBe(550);
    expect(percentToBps('12.05')).toBe(1205);
    expect(percentToBps('100')).toBe(10000);
    expect(percentToBps('100.01')).toBeNull();
    expect(percentToBps('abc')).toBeNull();
  });
});

describe('billing maths', () => {
  const gstExclusive = { tax: { enabled: true, gstRegistered: true, gstin: '07abcde1234f1z5', pricesIncludeTax: false, taxType: 'CGST_SGST', defaultRateBps: 500 } };
  const gstInclusive = { tax: { ...gstExclusive.tax, pricesIncludeTax: true } };
  const noGst = { tax: { enabled: false, gstRegistered: true, gstin: '07ABCDE1234F1Z5', pricesIncludeTax: false, defaultRateBps: 500 } };
  const unregistered = { tax: { enabled: true, gstRegistered: false, pricesIncludeTax: false, defaultRateBps: 500 } };

  it('adds tax on top when prices exclude tax', () => {
    expect(computeLineFinancials({ unitPricePaise: 30000, quantity: 2, rateBps: 500, taxEnabled: true, pricesIncludeTax: false })).toEqual({
      taxablePaise: 60000,
      taxPaise: 3000,
      totalPaise: 63000,
    });
  });

  it('back-calculates tax when prices include tax', () => {
    expect(computeLineFinancials({ unitPricePaise: 10500, quantity: 1, rateBps: 500, taxEnabled: true, pricesIncludeTax: true })).toEqual({
      taxablePaise: 10000,
      taxPaise: 500,
      totalPaise: 10500,
    });
    expect(computeLineFinancials({ unitPricePaise: 20000, quantity: 2, rateBps: 500, taxEnabled: true, pricesIncludeTax: true })).toEqual({
      taxablePaise: 38095,
      taxPaise: 1905,
      totalPaise: 40000,
    });
  });

  it('rounds tax half up on awkward amounts', () => {
    // 999 paise at 5% = 49.95 paise -> 50 paise.
    expect(computeLineFinancials({ unitPricePaise: 999, quantity: 1, rateBps: 500, taxEnabled: true, pricesIncludeTax: false })).toEqual({
      taxablePaise: 999,
      taxPaise: 50,
      totalPaise: 1049,
    });
    // 10 paise at 5% = 0.5 paise -> 1 paise (half up).
    expect(computeLineFinancials({ unitPricePaise: 10, quantity: 1, rateBps: 500, taxEnabled: true, pricesIncludeTax: false }).taxPaise).toBe(1);
  });

  it('never adds tax when disabled or the rate is zero', () => {
    expect(computeLineFinancials({ unitPricePaise: 16000, quantity: 3, rateBps: 500, taxEnabled: false })).toEqual({
      taxablePaise: 48000,
      taxPaise: 0,
      totalPaise: 48000,
    });
    expect(computeLineFinancials({ unitPricePaise: 16000, quantity: 3, rateBps: 0, taxEnabled: true })).toEqual({
      taxablePaise: 48000,
      taxPaise: 0,
      totalPaise: 48000,
    });
    expect(computeLineFinancials({ unitPricePaise: 16000, quantity: 0, rateBps: 500, taxEnabled: true })).toEqual({
      taxablePaise: 0,
      taxPaise: 0,
      totalPaise: 0,
    });
  });

  it('recomputes a stored line with the frozen order snapshot', () => {
    const line = { unitPricePaise: 20000, taxRateBps: 500, quantity: 2 };
    const snapshot = buildTaxSnapshot(gstExclusive);
    expect(computeStoredLineFinancials(line, snapshot, 3)).toEqual({ taxablePaise: 60000, taxPaise: 3000, totalPaise: 63000 });
    // Snapshot says no tax: the line stays tax-free even if settings change later.
    expect(computeStoredLineFinancials(line, buildTaxSnapshot(noGst), 2)).toEqual({ taxablePaise: 40000, taxPaise: 0, totalPaise: 40000 });
  });

  it('sums totals only for active lines', () => {
    const totals = sumOrderTotals([
      { quantity: 2, state: 'NEW', taxablePaise: 60000, taxPaise: 3000, totalPaise: 63000 },
      { quantity: 0, state: 'CANCELLED', taxablePaise: 0, taxPaise: 0, totalPaise: 0 },
      { quantity: 1, state: 'CANCELLED', taxablePaise: 22000, taxPaise: 0, totalPaise: 22000 },
      { quantity: 1, state: 'SERVED', taxablePaise: 10000, taxPaise: 500, totalPaise: 10500 },
    ]);
    expect(totals).toEqual({ subtotalPaise: 70000, discountPaise: 0, taxablePaise: 70000, taxPaise: 3500, totalPaise: 73500 });
  });

  it('derives tax snapshots from effective settings', () => {
    expect(effectiveTaxEnabled(gstExclusive)).toBe(true);
    expect(effectiveTaxEnabled(unregistered)).toBe(false);
    expect(effectiveTaxEnabled(noGst)).toBe(false);

    const snapshot = buildTaxSnapshot(gstExclusive);
    expect(snapshot.enabled).toBe(true);
    expect(snapshot.gstin).toBe('07ABCDE1234F1Z5');
    expect(snapshot.label).toBe('GST extra (CGST + SGST)');
    expect(buildTaxSnapshot(gstInclusive).label).toBe('GST included (CGST + SGST)');

    const disabled = buildTaxSnapshot(unregistered);
    expect(disabled.enabled).toBe(false);
    expect(disabled.gstin).toBe('');
    expect(disabled.label).toBe('GST not applicable');
  });

  it('uses the item rate, falls back to the default rate, and applies zero when GST is off', () => {
    expect(effectiveRateBps(null, gstExclusive)).toBe(500);
    expect(effectiveRateBps(1200, gstExclusive)).toBe(1200);
    expect(effectiveRateBps(0, gstExclusive)).toBe(0);
    expect(effectiveRateBps(1200, noGst)).toBe(0);
  });

  it('only calls a receipt a TAX INVOICE when GST is effective', () => {
    expect(receiptDocumentTitle(buildTaxSnapshot(gstExclusive))).toBe('TAX INVOICE');
    expect(receiptDocumentTitle(buildTaxSnapshot(noGst))).toBe('RECEIPT');
    expect(receiptDocumentTitle(buildTaxSnapshot(unregistered))).toBe('RECEIPT');
    expect(receiptDocumentTitle({ enabled: true, gstRegistered: false })).toBe('RECEIPT');
    expect(receiptDocumentTitle(null)).toBe('RECEIPT');
  });

  it('splits CGST/SGST without losing an odd paise', () => {
    expect(splitTaxForDisplay(2000, 'CGST_SGST')).toEqual([
      { label: 'CGST', paise: 1000 },
      { label: 'SGST', paise: 1000 },
    ]);
    expect(splitTaxForDisplay(1905, 'CGST_SGST')).toEqual([
      { label: 'CGST', paise: 952 },
      { label: 'SGST', paise: 953 },
    ]);
    expect(splitTaxForDisplay(2000, 'IGST')).toEqual([{ label: 'IGST', paise: 2000 }]);
  });
});

describe('business date and timezone helpers', () => {
  it('resolves the business date in Asia/Kolkata at midnight cutover', () => {
    // 2026-03-10 23:59:59 IST is 18:29:59Z.
    expect(businessDateOf(new Date('2026-03-10T18:29:59Z'), 'Asia/Kolkata', '00:00')).toBe('2026-03-10');
    // 2026-03-11 00:00:00 IST is 18:30:00Z.
    expect(businessDateOf(new Date('2026-03-10T18:30:00Z'), 'Asia/Kolkata', '00:00')).toBe('2026-03-11');
    // 2026-03-11 04:30 IST is still 2026-03-10 in UTC.
    expect(businessDateOf(new Date('2026-03-10T23:00:00Z'), 'Asia/Kolkata', '00:00')).toBe('2026-03-11');
  });

  it('honours a configurable cutover time', () => {
    // 03:30 IST on Mar 11 is before a 04:00 cutover -> still Mar 10.
    expect(businessDateOf(new Date('2026-03-10T22:00:00Z'), 'Asia/Kolkata', '04:00')).toBe('2026-03-10');
    // 04:00 IST on Mar 11 -> Mar 11.
    expect(businessDateOf(new Date('2026-03-10T22:30:00Z'), 'Asia/Kolkata', '04:00')).toBe('2026-03-11');
    // 23:59 IST Mar 10 is still Mar 10 for a 04:00 cutover.
    expect(businessDateOf(new Date('2026-03-10T18:29:00Z'), 'Asia/Kolkata', '04:00')).toBe('2026-03-10');
  });

  it('handles other timezones and DST boundaries without drifting', () => {
    expect(businessDateOf(new Date('2026-03-11T03:59:59Z'), 'Asia/Kolkata', '00:00')).toBe('2026-03-11');
    expect(businessDateOf(new Date('2026-03-11T04:00:00Z'), 'Asia/Kolkata', '00:00')).toBe('2026-03-11');
    expect(businessDateOf(new Date('2026-01-01T04:59:59Z'), 'America/New_York', '00:00')).toBe('2025-12-31');
    expect(businessDateOf(new Date('2026-07-01T03:59:59Z'), 'America/New_York', '00:00')).toBe('2026-06-30');
  });

  it('computes date arithmetic and validates date strings', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(assertDateString('2026-02-30')).toBe(false);
    expect(assertDateString('2026-13-01')).toBe(false);
    expect(assertDateString('2026-12-16')).toBe(true);
    expect(assertDateString('16-12-2026')).toBe(false);
    expect(dateRangeList('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(dateRangeList('2026-12-31', '2026-12-30')).toEqual([]);
    expect(parseTimeToMinutes('00:00')).toBe(0);
    expect(parseTimeToMinutes('04:30')).toBe(270);
    expect(() => parseTimeToMinutes('25:00')).toThrow();
  });

  it('converts restaurant wall-clock time to UTC and builds half-open day ranges', () => {
    expect(zonedDateTimeToUtc('2026-03-11', '00:00', 'Asia/Kolkata').toISOString()).toBe('2026-03-10T18:30:00.000Z');
    const day = businessDayRange('2026-03-11', 'Asia/Kolkata', '04:00');
    expect(day.start.toISOString()).toBe('2026-03-10T22:30:00.000Z');
    expect(day.end.toISOString()).toBe('2026-03-11T22:30:00.000Z');
    expect(day.end.getTime() - day.start.getTime()).toBe(24 * 60 * 60 * 1000);
    // DST spring-forward day in New York is 23 hours.
    const dstDay = businessRange('2026-03-08', '2026-03-08', 'America/New_York', '00:00');
    expect(dstDay.end.getTime() - dstDay.start.getTime()).toBe(23 * 60 * 60 * 1000);
  });
});

describe('sales period ranges and shares', () => {
  // 2026-12-16 is a Wednesday.
  const today = '2026-12-16';

  it('builds calendar period-to-date ranges', () => {
    expect(resolvePeriodRange('TODAY', {}, today)).toEqual({ period: 'TODAY', from: today, to: today });
    expect(resolvePeriodRange('weekly', {}, today)).toEqual({ period: 'WEEKLY', from: '2026-12-14', to: today });
    expect(resolvePeriodRange('MONTHLY', {}, today)).toEqual({ period: 'MONTHLY', from: '2026-12-01', to: today });
    expect(resolvePeriodRange('QUARTERLY', {}, today)).toEqual({ period: 'QUARTERLY', from: '2026-10-01', to: today });
    expect(resolvePeriodRange('HALF_YEARLY', {}, today)).toEqual({ period: 'HALF_YEARLY', from: '2026-07-01', to: today });
    expect(resolvePeriodRange('YEARLY', {}, today)).toEqual({ period: 'YEARLY', from: '2026-01-01', to: today });
    // Sunday belongs to the week that started the previous Monday.
    expect(resolvePeriodRange('WEEKLY', {}, '2026-12-20').from).toBe('2026-12-14');
    expect(resolvePeriodRange('WEEKLY', {}, '2026-12-21').from).toBe('2026-12-21');
    expect(resolvePeriodRange('HALF_YEARLY', {}, '2026-06-30').from).toBe('2026-01-01');
    expect(resolvePeriodRange('QUARTERLY', {}, '2026-02-10').from).toBe('2026-01-01');
    expect(resolvePeriodRange('QUARTERLY', {}, '2026-08-10').from).toBe('2026-07-01');
  });

  it('validates custom ranges', () => {
    expect(resolvePeriodRange('CUSTOM', { from: '2026-12-01', to: '2026-12-16' }, today)).toEqual({
      period: 'CUSTOM',
      from: '2026-12-01',
      to: '2026-12-16',
    });
    const err = (fn) => {
      try {
        fn();
        return null;
      } catch (error) {
        return error.code;
      }
    };
    expect(err(() => resolvePeriodRange('CUSTOM', { from: '2026-12-16', to: '2026-12-01' }, today))).toBe('INVALID_DATE_RANGE');
    expect(err(() => resolvePeriodRange('CUSTOM', { from: '2026-12-01' }, today))).toBe('INVALID_DATE_RANGE');
    expect(err(() => resolvePeriodRange('CUSTOM', { from: '2026-02-30', to: '2026-03-01' }, today))).toBe('INVALID_DATE_RANGE');
    expect(err(() => resolvePeriodRange('CUSTOM', { from: '2026-12-01', to: '2026-12-17' }, today))).toBe('FUTURE_DATE_RANGE');
    expect(err(() => resolvePeriodRange('BOGUS', {}, today))).toBe('INVALID_PERIOD');
  });

  it('computes unit-share percentages rounded to two decimals', () => {
    expect(sharePercent(2, 11)).toBe(18.18);
    expect(sharePercent(4, 11)).toBe(36.36);
    expect(sharePercent(1, 3)).toBe(33.33);
    expect(sharePercent(0, 3)).toBe(0);
    expect(sharePercent(3, 0)).toBe(0);
    expect(sharePercent(-1, 5)).toBe(0);
  });
});

describe('Hindi speech builders', () => {
  it('announces new orders with table, dish and Hindi numerals', () => {
    const text = buildNewOrderSpeech({
      tableLabel: 'Table 12',
      lines: [
        { dishName: 'Paneer Tikka', variantName: 'Full', quantity: 2 },
        { dishName: 'Dal Makhani', variantName: 'Regular', quantity: 1 },
      ],
    });
    expect(text).toMatch(DEVANAGARI);
    expect(text).toContain('टेबल नंबर बारह');
    expect(text).toContain('दो Paneer Tikka');
    expect(text).toContain('एक Dal Makhani');
    expect(text).toContain('नया ऑर्डर');
    // "Full" and "Regular" are neutral portion names and are not repeated aloud.
    expect(text).not.toContain('Full');
    expect(text).not.toContain('Regular');
  });

  it('announces partial and full cancellations with quantity, dish and table', () => {
    const partial = buildCancellationSpeech({
      tableLabel: 'Table 1',
      dishName: 'Chicken Biryani',
      variantName: 'Half',
      originalQuantity: 2,
      removedQuantity: 1,
      remainingQuantity: 1,
    });
    expect(partial).toMatch(DEVANAGARI);
    expect(partial).toContain('टेबल नंबर एक');
    expect(partial).toContain('दो Half Chicken Biryani');
    expect(partial).toContain('एक Chicken Biryani कैंसिल');
    expect(partial).toContain('कैंसिल');

    const full = buildCancellationSpeech({
      tableLabel: 'Terrace 2',
      dishName: 'Masala Chaas',
      variantName: 'Regular',
      originalQuantity: 3,
      removedQuantity: 3,
      remainingQuantity: 0,
    });
    expect(full).toMatch(DEVANAGARI);
    expect(full).toContain('तीन Masala Chaas');
    expect(full).toContain('पूरी तरह कैंसिल');
    expect(full).not.toContain('Regular');
  });

  it('announces ready dishes for the waiter', () => {
    const text = buildReadySpeech({ tableLabel: 'Table 5', dishName: 'Laal Maas', variantName: 'Half' });
    expect(text).toMatch(DEVANAGARI);
    expect(text).toContain('टेबल नंबर पाँच');
    expect(text).toContain('तैयार है');
    expect(text).toContain('Half Laal Maas');
  });

  it('formats Hindi numbers, table labels and item phrases', () => {
    expect(hindiNumber(0)).toBe('शून्य');
    expect(hindiNumber(1)).toBe('एक');
    expect(hindiNumber(21)).toBe('इक्कीस');
    expect(hindiNumber(99)).toBe('निन्यानवे');
    expect(hindiNumber(150)).toBe('150');
    expect(hindiTableLabel('Table 7')).toBe('टेबल नंबर सात');
    expect(hindiTableLabel('Terrace')).toBe('टेबल Terrace');
    expect(hindiTableLabel('')).toBe('टेबल अनजाना');
    expect(hindiItemPhrase('Dal Makhani', 'Regular')).toBe('Dal Makhani');
    expect(hindiItemPhrase('Dal Makhani', 'Half')).toBe('Half Dal Makhani');
  });

  it('sanitises speech text against control characters and markup', () => {
    expect(sanitizeSpeechText('  hello\u0000 <script>alert(1)</script>\n world ')).toBe('hello script alert(1) /script world');
    expect(sanitizeSpeechText('क'.repeat(20), 5)).toHaveLength(5);
  });
});

describe('daily availability helpers', () => {
  const variant = (overrides = {}) => ({ _id: 'v1', name: 'Full', pricePaise: 30000, consumptionAmount: 2, active: true, ...overrides });

  it('treats untracked variants (consumption 0) as unlimited', () => {
    expect(variantAvailability({ manualOutOfStock: false, remainingQuantity: 0 }, variant({ consumptionAmount: 0 }))).toEqual({
      available: true,
      availableQuantity: null,
    });
    expect(
      variantAvailability({ manualOutOfStock: true, remainingQuantity: 10 }, variant({ consumptionAmount: 0 })),
    ).toEqual({ available: false, availableQuantity: 0 });
  });

  it('computes whole portions from remaining base units', () => {
    expect(variantAvailability({ manualOutOfStock: false, remainingQuantity: 5 }, variant())).toEqual({ available: true, availableQuantity: 2 });
    expect(variantAvailability({ manualOutOfStock: false, remainingQuantity: 1 }, variant())).toEqual({ available: false, availableQuantity: 0 });
    expect(variantAvailability({ manualOutOfStock: true, remainingQuantity: 9 }, variant())).toEqual({ available: false, availableQuantity: 0 });
    expect(variantAvailability(null, variant())).toEqual({ available: false, availableQuantity: 0 });
    expect(variantAvailability({ manualOutOfStock: false, remainingQuantity: 9 }, variant({ active: false }))).toEqual({
      available: false,
      availableQuantity: 0,
    });
  });

  it('derives dish availability from manual out-of-stock and active variants', () => {
    const item = {
      variants: [
        { _id: 'v1', name: 'Half', pricePaise: 16000, consumptionAmount: 1, active: true },
        { _id: 'v2', name: 'Full', pricePaise: 30000, consumptionAmount: 2, active: true },
      ],
    };
    const result = dishAvailability({ manualOutOfStock: false, remainingQuantity: 1 }, item);
    expect(result.manualOutOfStock).toBe(false);
    expect(result.dishAvailable).toBe(true);
    expect(result.variants.find((entry) => entry.variantId === 'v2')).toMatchObject({ available: false, availableQuantity: 0 });
    expect(dishAvailability({ manualOutOfStock: true, remainingQuantity: 9 }, item).dishAvailable).toBe(false);
    expect(dishAvailability({ manualOutOfStock: false, remainingQuantity: 0 }, item).dishAvailable).toBe(false);
  });
});

describe('employee payload money stripping', () => {
  const FORBIDDEN_KEY = /(paise|price|tax|payment|gst|invoice|money|sales|total|subtotal|discount)/i;

  function collectKeys(value, keys = new Set()) {
    if (Array.isArray(value)) {
      for (const entry of value) collectKeys(entry, keys);
    } else if (value && typeof value === 'object') {
      for (const [key, entry] of Object.entries(value)) {
        keys.add(key);
        collectKeys(entry, keys);
      }
    }
    return keys;
  }

  function expectNoMoneyKeys(payload) {
    const forbidden = [...collectKeys(payload)].filter((key) => FORBIDDEN_KEY.test(key));
    expect(forbidden).toEqual([]);
  }

  const fullMenu = {
    businessDate: '2026-12-16',
    tax: { enabled: true, gstRegistered: true, pricesIncludeTax: false },
    categories: [
      {
        id: 'c1',
        name: 'Starters',
        items: [
          {
            id: 'i1',
            name: 'Paneer Tikka',
            description: 'Charred',
            categoryId: 'c1',
            foodType: 'VEG',
            images: [],
            dishAvailable: true,
            manualOutOfStock: false,
            variants: [{ id: 'v1', name: 'Full', pricePaise: 30000, consumptionAmount: 2, available: true, availableQuantity: 3 }],
          },
        ],
      },
    ],
  };

  const fullPrepBoard = {
    businessDate: '2026-12-16',
    items: [
      {
        id: 'p1',
        menuItemId: 'i1',
        name: 'Paneer Tikka',
        stockUnit: 'pcs',
        standardDailyPreparedQuantity: 5,
        preparedQuantity: 5,
        reservedQuantity: 2,
        remainingQuantity: 3,
        isOverridden: false,
        manualOutOfStock: false,
        outOfStockReason: '',
        dishAvailable: true,
        variants: [{ id: 'v1', name: 'Full', pricePaise: 30000, consumptionAmount: 2, active: true, available: true, availableQuantity: 1 }],
        adjustedBy: null,
        adjustedAt: null,
      },
    ],
  };

  it('reports who adjusted preparation, separately from reservation updates', () => {
    const item = {
      _id: 'i1',
      name: 'Paneer Tikka',
      stockUnit: 'pcs',
      standardDailyPreparedQuantity: 5,
      variants: [{ _id: 'v1', name: 'Full', pricePaise: 30000, consumptionAmount: 1, active: true }],
    };
    const adjustedAt = new Date('2026-12-16T09:00:00.000Z');
    const serialized = serializePrepItem(item, {
      _id: 'p1',
      preparedQuantity: 6,
      reservedQuantity: 1,
      remainingQuantity: 5,
      manualOutOfStock: false,
      adjustedBy: { actorType: 'OWNER', name: 'Asha Kapoor' },
      adjustedAt,
    });
    expect(serialized.adjustedBy).toMatchObject({ actorType: 'OWNER', name: 'Asha Kapoor' });
    expect(serialized.adjustedAt).toEqual(adjustedAt);
    expect(serialized.updatedBy).toBeUndefined();
    expect(serialized.updatedAt).toBeUndefined();
  });

  it('strips prices and tax from the waiter ordering menu', () => {
    const stripped = stripMoneyFromOrderingMenu(fullMenu);
    expect(stripped.businessDate).toBe('2026-12-16');
    expect(stripped.categories[0].items[0].variants[0]).toEqual({
      id: 'v1',
      name: 'Full',
      consumptionAmount: 2,
      available: true,
      availableQuantity: 3,
    });
    expect(stripped.tax).toBeUndefined();
    expectNoMoneyKeys(stripped);
  });

  it('strips prices from the chef preparation board and single item', () => {
    const board = stripMoneyFromPrepBoard(fullPrepBoard);
    expect(board.items[0].preparedQuantity).toBe(5);
    expect(board.items[0].variants[0].pricePaise).toBeUndefined();
    expectNoMoneyKeys(board);

    const single = stripMoneyFromPrepItem(fullPrepBoard.items[0]);
    expect(single.menuItemId).toBe('i1');
    expect(single.variants[0]).toEqual({
      id: 'v1',
      name: 'Full',
      consumptionAmount: 2,
      active: true,
      available: true,
      availableQuantity: 1,
    });
    expectNoMoneyKeys(single);
  });
});

describe('realtime channel names', () => {
  it('derives the channel from the settings id and verified role only', () => {
    const settings = { _id: 'abc123' };
    expect(channelNameFor(settings, 'OWNER')).toBe('fq:abc123:owner');
    expect(channelNameFor(settings, 'CHEF')).toBe('fq:abc123:chef');
    expect(channelNameFor(settings, 'WAITER')).toBe('fq:abc123:waiter');
    expect(channelNameFor(settings, 'UNKNOWN')).toBe('fq:abc123:waiter');
  });
});
