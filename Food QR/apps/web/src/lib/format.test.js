import { describe, it, expect } from 'vitest';
import {
  bpsToPercentValue,
  cn,
  foodTypeLabel,
  formatDateLabel,
  formatMoney,
  formatQuantity,
  formatTime,
  initials,
  makeIdempotencyKey,
  paiseToRupeeInput,
  paiseToRupeeValue,
  percentInputToBps,
  PERIOD_LABELS,
  PERIOD_OPTIONS,
  rupeeInputToPaise,
  SOURCE_LABELS,
  todayIsoDate,
} from './format.js';

describe('formatMoney', () => {
  it('formats integer paise as Indian-grouped rupees', () => {
    expect(formatMoney(0)).toBe('₹0.00');
    expect(formatMoney(5)).toBe('₹0.05');
    expect(formatMoney(16000)).toBe('₹160.00');
    expect(formatMoney(123456789)).toBe('₹12,34,567.89');
    expect(formatMoney(-2550)).toBe('-₹25.50');
  });

  it('handles missing and non-numeric values gracefully', () => {
    expect(formatMoney(undefined)).toBe('₹0.00');
    expect(formatMoney(null)).toBe('₹0.00');
    expect(formatMoney('not-a-number')).toBe('₹0.00');
  });

  it('supports compact display for large amounts', () => {
    expect(formatMoney(16000, { compact: true })).toBe('₹160');
    expect(formatMoney(16050, { compact: true })).toBe('₹160.50');
    expect(formatMoney(123456789, { compact: true })).toBe('₹12.3L');
    expect(formatMoney(60000000, { compact: true })).toBe('₹6.00L');
    expect(formatMoney(5000000, { compact: true })).toBe('₹50,000');
  });
});

describe('rupee and percent input conversion', () => {
  it('converts paise to rupee inputs and back without floating point drift', () => {
    expect(paiseToRupeeInput(0)).toBe('0.00');
    expect(paiseToRupeeInput(16000)).toBe('160.00');
    expect(paiseToRupeeInput(16050)).toBe('160.50');
    expect(paiseToRupeeValue(16000)).toBe('160');
    expect(paiseToRupeeValue(16050)).toBe('160.50');
    expect(rupeeInputToPaise('280')).toBe(28000);
    expect(rupeeInputToPaise('280.5')).toBe(28050);
    expect(rupeeInputToPaise('280.50')).toBe(28050);
    expect(rupeeInputToPaise('1,250')).toBe(125000);
    expect(rupeeInputToPaise(12.34)).toBe(1234);
  });

  it('rejects invalid rupee inputs', () => {
    expect(rupeeInputToPaise('')).toBeNull();
    expect(rupeeInputToPaise('1.234')).toBeNull();
    expect(rupeeInputToPaise('-5')).toBeNull();
    expect(rupeeInputToPaise('12abc')).toBeNull();
    expect(rupeeInputToPaise('1e5')).toBeNull();
  });

  it('converts between percent inputs and basis points', () => {
    expect(percentInputToBps('5')).toBe(500);
    expect(percentInputToBps('5.5')).toBe(550);
    expect(percentInputToBps('12.05')).toBe(1205);
    expect(percentInputToBps('100')).toBe(10000);
    expect(percentInputToBps(18)).toBe(1800);
    expect(percentInputToBps('100.01')).toBeNull();
    expect(percentInputToBps('5.555')).toBeNull();
    expect(percentInputToBps('abc')).toBeNull();
    expect(bpsToPercentValue(500)).toBe(5);
    expect(bpsToPercentValue(250)).toBe(2.5);
    expect(bpsToPercentValue(undefined)).toBe(0);
  });
});

describe('display helpers', () => {
  it('formats prepared quantities with a unit and Indian grouping', () => {
    expect(formatQuantity(1200, 'g')).toBe('1,200 g');
    expect(formatQuantity(5, 'pcs')).toBe('5 pcs');
    expect(formatQuantity(0, 'ml')).toBe('0 ml');
    expect(formatQuantity(1500)).toBe('1,500');
    expect(formatQuantity('bad', 'g')).toBe('0 g');
  });

  it('builds initials from up to two words', () => {
    expect(initials('Priya Nair')).toBe('PN');
    expect(initials('Imran Qureshi Khan')).toBe('IQ');
    expect(initials('  asha ')).toBe('A');
    expect(initials('')).toBe('');
  });

  it('maps food types and labels known sources', () => {
    expect(foodTypeLabel('VEG')).toBe('Veg');
    expect(foodTypeLabel('NON_VEG')).toBe('Non-veg');
    expect(foodTypeLabel('EGG')).toBe('Egg');
    expect(foodTypeLabel('SOMETHING')).toBe('Other');
    expect(SOURCE_LABELS.QR_CUSTOMER).toBe('QR order');
    expect(SOURCE_LABELS.WAITER_MANUAL).toBe('Waiter order');
    expect(SOURCE_LABELS.OWNER_MANUAL).toBe('Reception order');
  });

  it('returns empty strings for invalid dates and labels valid ones', () => {
    expect(formatTime(null)).toBe('');
    expect(formatTime('not-a-date')).toBe('');
    expect(formatTime('2026-12-16T10:30:00.000Z')).not.toBe('');
    expect(formatDateLabel('')).toBe('');
    expect(formatDateLabel('2026-12-16')).toMatch(/Wed/);
    expect(formatDateLabel('2026-12-16')).toMatch(/2026/);
  });

  it('lists all eight sales periods including custom', () => {
    expect(PERIOD_OPTIONS.map((entry) => entry.value)).toEqual([
      'TODAY',
      'WEEKLY',
      'MONTHLY',
      'QUARTERLY',
      'HALF_YEARLY',
      'YEARLY',
      'LIFETIME',
      'CUSTOM',
    ]);
    expect(PERIOD_LABELS.HALF_YEARLY).toBe('Half-yearly');
    expect(todayIsoDate('Asia/Kolkata')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('creates unique idempotency keys', () => {
    const a = makeIdempotencyKey();
    const b = makeIdempotencyKey();
    expect(a).toBeTruthy();
    expect(a).not.toBe(b);
  });

  it('merges conditional class names', () => {
    const hidden = false;
    expect(cn('px-2', hidden ? 'hidden' : null, 'px-4')).toBe('px-4');
    expect(cn('text-ink', ['font-bold', null])).toBe('text-ink font-bold');
  });
});
