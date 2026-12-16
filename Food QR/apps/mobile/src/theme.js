export const colors = Object.freeze({
  canvas: '#F7F6F2',
  surface: '#FFFFFF',
  surfaceMuted: '#FBFAF7',
  ink: '#202623',
  inkSoft: '#4E5A53',
  muted: '#6D756F',
  brand: '#246B4D',
  brandDark: '#1B543C',
  brandSoft: '#E7F2EB',
  forest: '#163329',
  forestMid: '#1F473A',
  creamOnDark: '#F4EFE2',
  mistOnDark: '#BFDCCB',
  amber: '#D99536',
  amberDeep: '#A96A18',
  amberSoft: '#FFF2DA',
  amberBorder: '#F0D8AE',
  danger: '#B9433B',
  dangerDeep: '#8F2E28',
  dangerSoft: '#FBEAE8',
  dangerBorder: '#F1CFCB',
  brandBorder: '#C9E1D2',
  line: '#E5E7E2',
  lineStrong: '#CFD5CE',
  cream: '#F0EDE4',
  info: '#2D5B86',
  infoSoft: '#EAF1F8',
});

export const radius = Object.freeze({
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  sheet: 28,
  pill: 999,
});

export const STATUS_META = Object.freeze({
  NEW: { label: 'New', fg: '#8A5A18', bg: '#FFF2DA' },
  PREPARING: { label: 'Preparing', fg: '#2D5B86', bg: '#EAF1F8' },
  READY: { label: 'Ready', fg: '#1B543C', bg: '#E7F2EB' },
  SERVED: { label: 'Served', fg: '#6D756F', bg: '#F0EDE4' },
  CANCELLED: { label: 'Cancelled', fg: '#8F2E28', bg: '#FBEAE8' },
});

export const SOURCE_LABELS = Object.freeze({
  QR_CUSTOMER: 'QR order',
  WAITER_MANUAL: 'Waiter order',
  OWNER_MANUAL: 'Reception order',
});

export function formatTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function formatDateLabel(iso) {
  if (!iso) return '';
  const [year, month, day] = String(iso).split('-').map(Number);
  if (!year || !month || !day) return String(iso);
  try {
    return new Date(year, month - 1, day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return String(iso);
  }
}

export function formatQuantity(value, unit = '') {
  const n = Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : 0;
  let grouped = String(n);
  try {
    grouped = new Intl.NumberFormat('en-IN').format(n);
  } catch {
    // fall back to the plain number
  }
  return unit ? `${grouped} ${unit}` : grouped;
}

export function makeIdempotencyKey() {
  const random = Math.random().toString(36).slice(2, 12);
  return `fq-m-${Date.now()}-${random}`;
}

export function statusOf(lines = []) {
  const active = lines.filter((line) => line.state !== 'CANCELLED');
  if (!active.length) return 'CANCELLED';
  if (active.every((line) => line.state === 'SERVED')) return 'SERVED';
  if (active.every((line) => line.state === 'READY' || line.state === 'SERVED')) return 'READY';
  if (active.some((line) => ['PREPARING', 'READY', 'SERVED'].includes(line.state))) return 'PREPARING';
  return 'NEW';
}
