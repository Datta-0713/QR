import { divRoundHalfUp } from '../utils/money.js';

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function effectiveTaxEnabled(settings) {
  return Boolean(settings?.tax?.enabled && settings?.tax?.gstRegistered);
}

export function buildTaxSnapshot(settings) {
  const enabled = effectiveTaxEnabled(settings);
  const pricesIncludeTax = Boolean(settings.tax?.pricesIncludeTax);
  const taxType = settings.tax?.taxType || 'CGST_SGST';
  const rate = Number(settings.tax?.defaultRateBps || 0);
  const label = !enabled
    ? 'GST not applicable'
    : pricesIncludeTax
      ? `GST included (${taxType === 'IGST' ? 'IGST' : 'CGST + SGST'})`
      : `GST extra (${taxType === 'IGST' ? 'IGST' : 'CGST + SGST'})`;
  return {
    enabled,
    gstRegistered: Boolean(settings.tax?.gstRegistered),
    gstin: enabled ? String(settings.tax?.gstin || '').toUpperCase() : '',
    pricesIncludeTax,
    taxType,
    defaultRateBps: enabled ? rate : 0,
    label,
  };
}

export function effectiveRateBps(itemTaxRateBps, settings) {
  if (!effectiveTaxEnabled(settings)) return 0;
  return Number.isInteger(itemTaxRateBps) && itemTaxRateBps !== null ? itemTaxRateBps : Number(settings.tax?.defaultRateBps || 0);
}

/**
 * Pure per-line money maths in integer paise.
 * Inclusive: total is the menu price; taxable is back-calculated.
 * Exclusive: taxable is the menu price; tax is added.
 */
export function computeLineFinancials({ unitPricePaise, quantity, rateBps = 0, taxEnabled = false, pricesIncludeTax = false }) {
  const qty = Math.max(0, Math.trunc(quantity));
  const price = Math.max(0, Math.trunc(unitPricePaise));
  const rate = Math.max(0, Math.trunc(rateBps));
  const gross = price * qty;
  if (!taxEnabled || rate === 0 || qty === 0) {
    return { taxablePaise: gross, taxPaise: 0, totalPaise: gross };
  }
  if (pricesIncludeTax) {
    const taxable = divRoundHalfUp(gross * 10000, 10000 + rate);
    return { taxablePaise: taxable, taxPaise: gross - taxable, totalPaise: gross };
  }
  const tax = divRoundHalfUp(gross * rate, 10000);
  return { taxablePaise: gross, taxPaise: tax, totalPaise: gross + tax };
}

/** Recompute an order line using the tax treatment frozen on the order. */
export function computeStoredLineFinancials(line, taxSnapshot, quantity = line.quantity) {
  return computeLineFinancials({
    unitPricePaise: line.unitPricePaise,
    quantity,
    rateBps: line.taxRateBps,
    taxEnabled: Boolean(taxSnapshot?.enabled),
    pricesIncludeTax: Boolean(taxSnapshot?.pricesIncludeTax),
  });
}

export function sumOrderTotals(lines) {
  const totals = { subtotalPaise: 0, discountPaise: 0, taxablePaise: 0, taxPaise: 0, totalPaise: 0 };
  for (const line of lines) {
    if (line.state === 'CANCELLED' || !line.quantity) continue;
    totals.taxablePaise += line.taxablePaise || 0;
    totals.taxPaise += line.taxPaise || 0;
    totals.totalPaise += line.totalPaise || 0;
  }
  // In this version there is no order-level discount; subtotal (pre-tax) is the taxable value.
  totals.subtotalPaise = totals.taxablePaise;
  return totals;
}

export function receiptDocumentTitle(taxSnapshot) {
  return taxSnapshot?.enabled && taxSnapshot?.gstRegistered ? 'TAX INVOICE' : 'RECEIPT';
}

export function validateGstin(value) {
  return GSTIN_RE.test(String(value || '').toUpperCase());
}

export function splitTaxForDisplay(taxPaise, taxType) {
  if (taxType === 'IGST') return [{ label: 'IGST', paise: taxPaise }];
  const central = Math.floor(taxPaise / 2);
  return [
    { label: 'CGST', paise: central },
    { label: 'SGST', paise: taxPaise - central },
  ];
}
