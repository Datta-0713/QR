export const colors = Object.freeze({
  canvas: '#F7F2E9',
  surface: '#FFFCF7',
  surfaceMuted: '#FBF6EE',
  ink: '#211B18',
  inkSoft: '#302721',
  muted: '#82776D',
  brand: '#E64A32',
  brandDark: '#B93825',
  brandSoft: '#FBE7E1',
  forest: '#211B18',
  forestMid: '#302721',
  creamOnDark: '#FFF1D6',
  mistOnDark: '#C9B9A6',
  amber: '#F2B544',
  amberDeep: '#9A5B10',
  amberSoft: '#FFF1D6',
  amberBorder: '#F0D8AE',
  danger: '#C43D32',
  dangerDeep: '#9E2B22',
  dangerSoft: '#FAE8E5',
  dangerBorder: '#EFCFCB',
  brandBorder: '#F5D2C8',
  success: '#287A52',
  successDark: '#1F6040',
  successSoft: '#E9F3ED',
  successBorder: '#C7DFD0',
  line: '#E6DCCE',
  lineStrong: '#D5C7B6',
  cream: '#F1E9DB',
  info: '#416B8C',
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
  NEW: { label: 'New', fg: '#9A5B10', bg: '#FFF1D6' },
  PREPARING: { label: 'Preparing', fg: '#416B8C', bg: '#EAF1F8' },
  READY: { label: 'Ready', fg: '#1F6040', bg: '#E9F3ED' },
  SERVED: { label: 'Served', fg: '#82776D', bg: '#F1E9DB' },
  CANCELLED: { label: 'Cancelled', fg: '#9E2B22', bg: '#FAE8E5' },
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
