import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

/** Display-only INR formatting from integer paise. Stored arithmetic stays integer paise. */
export function formatMoney(paise, { compact = false } = {}) {
  const value = Number.isFinite(Number(paise)) ? Math.trunc(Number(paise)) : 0;
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const rupees = Math.floor(abs / 100);
  const fraction = String(abs % 100).padStart(2, '0');
  if (compact && rupees >= 100000) {
    return `${sign}₹${(rupees / 100000).toFixed(rupees >= 1000000 ? 1 : 2)}L`;
  }
  const grouped = new Intl.NumberFormat('en-IN').format(rupees);
  return `${sign}₹${grouped}${compact && fraction === '00' ? '' : `.${fraction}`}`;
}

export function formatRupees(paise) {
  return formatMoney(paise);
}

export function paiseToRupeeInput(paise) {
  const value = Number.isFinite(Number(paise)) ? Math.trunc(Number(paise)) : 0;
  return `${Math.floor(value / 100)}.${String(value % 100).padStart(2, '0')}`;
}

export function formatTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).format(date);
}

export function formatDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(date);
}

export function formatDateLabel(value) {
  if (!value) return '';
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

export const SOURCE_LABELS = Object.freeze({
  QR_CUSTOMER: 'QR order',
  WAITER_MANUAL: 'Waiter order',
  OWNER_MANUAL: 'Reception order',
});

export const FOOD_TYPE_META = Object.freeze({
  VEG: { label: 'Veg', dot: 'bg-success', ring: 'ring-success' },
  NON_VEG: { label: 'Non-veg', dot: 'bg-danger', ring: 'ring-danger' },
  EGG: { label: 'Egg', dot: 'bg-amber-deep', ring: 'ring-amber-deep' },
  OTHER: { label: 'Other', dot: 'bg-muted', ring: 'ring-muted' },
});

export const STOCK_UNIT_LABELS = Object.freeze({ g: 'g', ml: 'ml', pcs: 'pcs' });

export const KITCHEN_STATUS_META = Object.freeze({
  NEW: { label: 'New', tone: 'amber' },
  PREPARING: { label: 'Preparing', tone: 'info' },
  READY: { label: 'Ready', tone: 'success' },
  SERVED: { label: 'Served', tone: 'neutral' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
});

export const LINE_STATE_LABELS = Object.freeze({
  NEW: 'New',
  PREPARING: 'Preparing',
  READY: 'Ready',
  SERVED: 'Served',
  CANCELLED: 'Cancelled',
});

export function initials(name = '') {
  return String(name)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

export function foodTypeLabel(type) {
  return FOOD_TYPE_META[type]?.label || 'Other';
}

export function makeIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `fq-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Format a prepared-dish quantity with its base unit (g, ml or pcs). */
export function formatQuantity(value, unit = '') {
  const n = Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : 0;
  const grouped = new Intl.NumberFormat('en-IN').format(n);
  return unit ? `${grouped} ${unit}` : grouped;
}

/** 500 bps -> 5, 250 bps -> 2.5 (for percent inputs). */
export function bpsToPercentValue(bps) {
  const n = Number.isFinite(Number(bps)) ? Number(bps) : 0;
  return Math.round(n) / 100;
}

/** Parse a percent input ("5", "5.5", "12.00") to integer bps. Returns null when invalid. */
export function percentInputToBps(input) {
  const raw = typeof input === 'number' ? String(input) : String(input ?? '').trim();
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) return null;
  const bps = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  return bps <= 10000 ? bps : null;
}

/** Parse a rupee input ("280", "280.5", "280.50") to whole paise. Returns null when invalid. */
export function rupeeInputToPaise(input) {
  const raw = typeof input === 'number' ? String(input) : String(input ?? '').trim().replace(/,/g, '');
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
}

export function paiseToRupeeValue(paise) {
  const value = Number.isFinite(Number(paise)) ? Math.trunc(Number(paise)) : 0;
  const rupees = Math.floor(value / 100);
  const fraction = String(value % 100).padStart(2, '0');
  return fraction === '00' ? String(rupees) : `${rupees}.${fraction}`;
}

export const PERIOD_OPTIONS = Object.freeze([
  { value: 'TODAY', label: 'Today' },
  { value: 'WEEKLY', label: 'Weekly' },
  { value: 'MONTHLY', label: 'Monthly' },
  { value: 'QUARTERLY', label: 'Quarterly' },
  { value: 'HALF_YEARLY', label: 'Half-yearly' },
  { value: 'YEARLY', label: 'Yearly' },
  { value: 'LIFETIME', label: 'Lifetime' },
  { value: 'CUSTOM', label: 'Custom' },
]);

export const PERIOD_LABELS = Object.freeze(Object.fromEntries(PERIOD_OPTIONS.map((entry) => [entry.value, entry.label])));

export function todayIsoDate(timeZone = 'Asia/Kolkata') {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function greetingForNow(timeZone = 'Asia/Kolkata') {
  let hour = new Date().getHours();
  try {
    hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(new Date()));
  } catch {
    // fall back to browser hour
  }
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export const DEMO_ART_OPTIONS = Object.freeze([
  { url: '/demo-food/paneer-tikka-tandoori-skewers.webp', label: 'Paneer Tikka' },
  { url: '/demo-food/dal-makhani-bowl.webp', label: 'Dal Makhani' },
  { url: '/demo-food/butter-chicken-bowl.webp', label: 'Butter Chicken' },
  { url: '/demo-food/murgh-dum-biryani-handi.webp', label: 'Murgh Dum Biryani' },
  { url: '/demo-food/butter-naan-basket.webp', label: 'Butter Naan' },
  { url: '/demo-food/sweet-lassi-bowl.webp', label: 'Sweet Lassi' },
  { url: '/demo-food/gulab-jamun-bowl.webp', label: 'Gulab Jamun' },
  { url: '/demo-food/kesar-phirni-bowl.webp', label: 'Kesar Phirni' },
]);

