/** All persisted money is integer paise. No floating point in storage or arithmetic. */

export function formatPaise(paise, { withSymbol = true } = {}) {
  const value = Number.isFinite(paise) ? Math.trunc(paise) : 0;
  const negative = value < 0;
  const abs = Math.abs(value);
  const rupees = Math.floor(abs / 100);
  const fraction = String(abs % 100).padStart(2, '0');
  const grouped = String(rupees).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}${withSymbol ? '₹' : ''}${grouped}.${fraction}`;
}

/** Safely convert a user-entered rupee value ("249", "249.5", 12.34) to paise. */
export function rupeesToPaise(input) {
  const raw = typeof input === 'number' ? input.toFixed(2) : String(input ?? '').trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) return null;
  const sign = match[1] === '-' ? -1 : 1;
  const whole = Number(match[2]);
  const fraction = Number((match[3] || '').padEnd(2, '0'));
  if (!Number.isSafeInteger(whole)) return null;
  return sign * (whole * 100 + fraction);
}

/** Integer round-half-up of numerator / denominator where both are non-negative. */
export function divRoundHalfUp(numerator, denominator) {
  if (denominator <= 0) throw new Error('Denominator must be positive.');
  return Math.floor((numerator * 2 + denominator) / (denominator * 2));
}

export function bpsToPercentLabel(bps) {
  if (!Number.isFinite(bps)) return '0%';
  const whole = Math.trunc(bps / 100);
  const frac = Math.abs(bps % 100);
  return frac === 0 ? `${whole}%` : `${whole}.${String(frac).padStart(2, '0').replace(/0$/, '')}%`;
}

/** Convert a percent value ("5", "5.5", 12) to basis points (1% = 100 bps). */
export function percentToBps(input) {
  const raw = typeof input === 'number' ? String(input) : String(input ?? '').trim();
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) return null;
  const whole = Number(match[1]);
  const frac = Number((match[2] || '').padEnd(2, '0'));
  const bps = whole * 100 + frac;
  if (bps > 10000) return null;
  return bps;
}
