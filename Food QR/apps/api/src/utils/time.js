import { DEFAULT_BUSINESS_DAY_START, DEFAULT_TIMEZONE } from './constants.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const partsFormatter = (timeZone) =>
  new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

function zonedParts(date, timeZone) {
  const parts = partsFormatter(timeZone).formatToParts(date);
  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
    second: map.second,
  };
}

const pad2 = (value) => String(value).padStart(2, '0');

export function parseTimeToMinutes(value = DEFAULT_BUSINESS_DAY_START) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value || '');
  if (!match) throw new Error(`Invalid time "${value}". Expected HH:mm.`);
  return Number(match[1]) * 60 + Number(match[2]);
}

export function assertDateString(value) {
  if (!DATE_RE.test(value || '')) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/** Timezone offset (local wall clock minus UTC) in ms at a given instant. */
function zoneOffsetMs(date, timeZone) {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Convert a wall-clock date + time in a timezone to the corresponding UTC Date. */
export function zonedDateTimeToUtc(dateStr, timeStr, timeZone = DEFAULT_TIMEZONE) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const minutes = parseTimeToMinutes(timeStr);
  const wallMs = Date.UTC(y, m - 1, d, Math.floor(minutes / 60), minutes % 60, 0);
  let guess = wallMs;
  for (let i = 0; i < 4; i += 1) {
    const offset = zoneOffsetMs(new Date(guess), timeZone);
    const next = wallMs - offset;
    if (next === guess) break;
    guess = next;
  }
  return new Date(guess);
}

/**
 * The restaurant's current business date (YYYY-MM-DD). Calculated on the server
 * from the restaurant timezone and cutover time, never from the browser clock.
 */
export function businessDateOf(now = new Date(), timeZone = DEFAULT_TIMEZONE, startTime = DEFAULT_BUSINESS_DAY_START) {
  const p = zonedParts(now, timeZone);
  const startMinutes = parseTimeToMinutes(startTime);
  const shifted = new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - startMinutes * 60_000);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

/** Half-open UTC range [start, end) for one business date. */
export function businessDayRange(dateStr, timeZone = DEFAULT_TIMEZONE, startTime = DEFAULT_BUSINESS_DAY_START) {
  const start = zonedDateTimeToUtc(dateStr, startTime, timeZone);
  const end = zonedDateTimeToUtc(addDays(dateStr, 1), startTime, timeZone);
  return { start, end };
}

export function businessRange(fromDate, toDate, timeZone = DEFAULT_TIMEZONE, startTime = DEFAULT_BUSINESS_DAY_START) {
  const start = zonedDateTimeToUtc(fromDate, startTime, timeZone);
  const end = zonedDateTimeToUtc(addDays(toDate, 1), startTime, timeZone);
  return { start, end };
}

export function dateRangeList(fromDate, toDate) {
  const dates = [];
  let cursor = fromDate;
  if (cursor > toDate) return dates;
  // Hard safety cap (roughly 20 years) to avoid unbounded loops from bad input.
  for (let i = 0; i < 8000 && cursor <= toDate; i += 1) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return dates;
}

export function formatInTimeZone(date, timeZone = DEFAULT_TIMEZONE, options = {}) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    ...options,
  }).format(date);
}

export function formatDateOnly(date, timeZone = DEFAULT_TIMEZONE) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
