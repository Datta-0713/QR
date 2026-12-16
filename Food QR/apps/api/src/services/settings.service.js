import { RestaurantSettings } from '../models/RestaurantSettings.js';
import { features } from '../config/env.js';
import { DEFAULT_BUSINESS_DAY_START, DEFAULT_TIMEZONE } from '../utils/constants.js';
import { businessDateOf, businessDayRange } from '../utils/time.js';

const SINGLETON = 'default';

export async function getSettings() {
  let settings = await RestaurantSettings.findOne({ singletonKey: SINGLETON });
  if (!settings) {
    settings = await RestaurantSettings.findOneAndUpdate(
      { singletonKey: SINGLETON },
      { $setOnInsert: { singletonKey: SINGLETON, timezone: DEFAULT_TIMEZONE, businessDayStartTime: DEFAULT_BUSINESS_DAY_START } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
  }
  return settings;
}

export function serializeSettings(settings) {
  const s = settings.toObject ? settings.toObject() : settings;
  return {
    id: String(s._id),
    name: s.name,
    address: s.address || '',
    phone: s.phone || '',
    logo: s.logo?.secureUrl ? { secureUrl: s.logo.secureUrl, publicId: s.logo.publicId || '', alt: s.logo.alt || s.name } : null,
    currency: s.currency || 'INR',
    timezone: s.timezone || DEFAULT_TIMEZONE,
    businessDayStartTime: s.businessDayStartTime || DEFAULT_BUSINESS_DAY_START,
    tax: {
      enabled: Boolean(s.tax?.enabled),
      gstRegistered: Boolean(s.tax?.gstRegistered),
      gstin: s.tax?.gstin || '',
      pricesIncludeTax: Boolean(s.tax?.pricesIncludeTax),
      taxType: s.tax?.taxType || 'CGST_SGST',
      defaultRateBps: s.tax?.defaultRateBps ?? 0,
    },
    receipt: { askAfterPayment: s.receipt?.askAfterPayment !== false },
    voice: {
      ownerAnnouncementsEnabled: Boolean(s.voice?.ownerAnnouncementsEnabled),
      rate: s.voice?.rate ?? 0.92,
      volume: s.voice?.volume ?? 1,
    },
    allowChefStockControl: s.allowChefStockControl !== false,
    features: { ably: features.ably, cloudinary: features.cloudinary },
    updatedAt: s.updatedAt,
  };
}

/** Owner may edit only these fields — never a generic mass-assignment. */
export async function updateSettings(input) {
  const settings = await getSettings();
  if (input.name !== undefined) settings.name = input.name;
  if (input.address !== undefined) settings.address = input.address;
  if (input.phone !== undefined) settings.phone = input.phone;
  if (input.logo !== undefined) settings.logo = input.logo;
  if (input.timezone !== undefined) settings.timezone = input.timezone;
  if (input.businessDayStartTime !== undefined) settings.businessDayStartTime = input.businessDayStartTime;
  if (input.tax) {
    for (const key of ['enabled', 'gstRegistered', 'gstin', 'pricesIncludeTax', 'taxType', 'defaultRateBps']) {
      if (input.tax[key] !== undefined) settings.tax[key] = input.tax[key];
    }
    settings.markModified('tax');
  }
  if (input.receipt) {
    if (input.receipt.askAfterPayment !== undefined) settings.receipt.askAfterPayment = input.receipt.askAfterPayment;
  }
  if (input.voice) {
    for (const key of ['ownerAnnouncementsEnabled', 'rate', 'volume']) {
      if (input.voice[key] !== undefined) settings.voice[key] = input.voice[key];
    }
    settings.markModified('voice');
  }
  if (input.allowChefStockControl !== undefined) settings.allowChefStockControl = input.allowChefStockControl;
  await settings.save();
  return settings;
}

/** Server-side clock helpers bound to the restaurant settings (never browser time). */
export async function restaurantClock(now = new Date()) {
  const settings = await getSettings();
  const timezone = settings.timezone || DEFAULT_TIMEZONE;
  const startTime = settings.businessDayStartTime || DEFAULT_BUSINESS_DAY_START;
  const businessDate = businessDateOf(now, timezone, startTime);
  return {
    settings,
    now,
    timezone,
    startTime,
    businessDate,
    range: businessDayRange(businessDate, timezone, startTime),
  };
}

export function resolveBusinessDate(settings, now = new Date()) {
  return businessDateOf(now, settings.timezone || DEFAULT_TIMEZONE, settings.businessDayStartTime || DEFAULT_BUSINESS_DAY_START);
}

export function assertIanaTimeZone(value) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
    return typeof value === 'string' && value.length > 0;
  } catch {
    return false;
  }
}
