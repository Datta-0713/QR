import { z } from 'zod';
import {
  FOOD_TYPES,
  PAYMENT_METHODS,
  STAFF_ROLES,
  STOCK_UNITS,
  TAX_TYPES,
} from '../utils/constants.js';

const objectId = z.string().regex(/^[a-fA-F0-9]{24}$/, 'Invalid identifier.');
const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');
const timeString = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:mm.');
const idempotencyKey = z
  .string()
  .trim()
  .min(8, 'Checkout key is too short.')
  .max(120)
  .regex(/^[A-Za-z0-9._:-]+$/, 'Checkout key has invalid characters.');
const optionalText = (max) => z.string().trim().max(max).optional();

export const idParams = z.object({ id: objectId });

// --- Auth -------------------------------------------------------------------

export const ownerSetupSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter your name.').max(100),
    email: z.string().trim().email('Enter a valid email address.').max(254),
    password: z.string().min(10, 'Use at least 10 characters for the owner password.').max(128),
    restaurantName: z.string().trim().min(2, 'Enter the restaurant name.').max(120),
    bootstrapSecret: z.string().max(200).optional(),
  })
  .strict();

export const ownerLoginSchema = z
  .object({
    email: z.string().trim().email('Enter a valid email address.').max(254),
    password: z.string().min(1, 'Enter your password.').max(128),
  })
  .strict();

export const ownerPasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(10, 'Use at least 10 characters for the new password.').max(128),
  })
  .strict();

export const staffLoginSchema = z
  .object({
    employeeCode: z.string().trim().min(1, 'Enter your employee code.').max(24),
    pin: z.string().regex(/^\d{6}$/, 'PIN must be 6 digits.'),
    role: z.enum(STAFF_ROLES),
  })
  .strict();

const pinSchema = z.string().regex(/^\d{6}$/, 'PIN must be exactly 6 digits.');
const employeeCodeSchema = z
  .string()
  .trim()
  .min(2)
  .max(24)
  .regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, hyphen or underscore only.');

export const staffCreateSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter the employee name.').max(100),
    employeeCode: employeeCodeSchema,
    role: z.enum(STAFF_ROLES),
    pin: pinSchema,
  })
  .strict();

export const staffUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    role: z.enum(STAFF_ROLES).optional(),
    active: z.boolean().optional(),
  })
  .strict();

export const staffPinSchema = z.object({ pin: pinSchema }).strict();

// --- Settings ---------------------------------------------------------------

const nullableTaxRate = z.number().int().min(0).max(10000).nullable();

export const settingsUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    address: optionalText(400),
    phone: optionalText(30),
    logo: z
      .object({
        secureUrl: z.string().trim().min(1).max(500).refine((v) => v.startsWith('https://') || v.startsWith('/'), 'Use an HTTPS image URL or a bundled path.'),
        publicId: z.string().trim().max(240).optional().default(''),
        alt: z.string().trim().max(120).optional().default(''),
      })
      .strict()
      .nullable()
      .optional(),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
          return true;
        } catch {
          return false;
        }
      }, 'Use a valid IANA timezone such as Asia/Kolkata.')
      .optional(),
    businessDayStartTime: timeString.optional(),
    tax: z
      .object({
        enabled: z.boolean().optional(),
        gstRegistered: z.boolean().optional(),
        gstin: z
          .string()
          .trim()
          .transform((v) => v.toUpperCase())
          .refine((v) => v === '' || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v), 'Enter a valid 15-character GSTIN or leave it blank.')
          .optional(),
        pricesIncludeTax: z.boolean().optional(),
        taxType: z.enum(TAX_TYPES).optional(),
        defaultRateBps: z.number().int().min(0).max(10000).optional(),
      })
      .strict()
      .optional(),
    receipt: z.object({ askAfterPayment: z.boolean().optional() }).strict().optional(),
    voice: z
      .object({
        ownerAnnouncementsEnabled: z.boolean().optional(),
        rate: z.number().min(0.5).max(1.5).optional(),
        volume: z.number().min(0).max(1).optional(),
      })
      .strict()
      .optional(),
    allowChefStockControl: z.boolean().optional(),
  })
  .strict();

// --- Tables -----------------------------------------------------------------

export const tableCreateSchema = z
  .object({
    label: z.string().trim().min(1, 'Enter a table name or number.').max(60),
    sortOrder: z.number().int().min(0).max(100000).optional(),
  })
  .strict();

export const tableUpdateSchema = z
  .object({
    label: z.string().trim().min(1).max(60).optional(),
    sortOrder: z.number().int().min(0).max(100000).optional(),
    active: z.boolean().optional(),
  })
  .strict();

// --- Menu -------------------------------------------------------------------

export const categoryCreateSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter a category name.').max(80),
    sortOrder: z.number().int().min(0).max(100000).optional(),
    active: z.boolean().optional(),
  })
  .strict();

export const categoryUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    sortOrder: z.number().int().min(0).max(100000).optional(),
    active: z.boolean().optional(),
  })
  .strict();

const imageSchema = z
  .object({
    publicId: z.string().trim().max(240).optional().default(''),
    secureUrl: z
      .string()
      .trim()
      .min(1)
      .max(600)
      .refine((v) => v.startsWith('https://') || v.startsWith('/'), 'Image must use HTTPS or a bundled local path.'),
    alt: z.string().trim().max(160).optional().default(''),
  })
  .strict();

const variantInputSchema = z
  .object({
    id: objectId.optional(),
    name: z.string().trim().min(1, 'Name each portion (e.g. Half, Full).').max(60),
    pricePaise: z.number().int('Price must be in whole paise.').min(0).max(100_000_000),
    consumptionAmount: z.number().int('Consumption must be a whole number in the base unit.').min(0).max(10_000_000),
    active: z.boolean().optional(),
  })
  .strict();

const menuItemFields = {
  name: z.string().trim().min(1, 'Enter the dish name.').max(120),
  description: z.string().trim().max(800).optional(),
  category: objectId,
  foodType: z.enum(FOOD_TYPES).optional(),
  images: z.array(imageSchema).max(8, 'Up to 8 images per dish.').optional(),
  variants: z.array(variantInputSchema).min(1, 'Add at least one variant/portion.').max(12).optional(),
  stockUnit: z.enum(STOCK_UNITS).optional(),
  standardDailyPreparedQuantity: z.number().int().min(0).max(10_000_000).optional(),
  taxRateBps: nullableTaxRate.optional(),
  taxCategory: z.string().trim().max(60).optional(),
  active: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(100000).optional(),
};

export const menuItemCreateSchema = z.object({ ...menuItemFields, variants: menuItemFields.variants.unwrap() }).strict();
// PATCH payloads are partial: only the fields supplied are validated and updated.
export const menuItemUpdateSchema = z
  .object({
    ...menuItemFields,
    name: menuItemFields.name.optional(),
    category: menuItemFields.category.optional(),
  })
  .strict();

// --- Daily preparation ------------------------------------------------------

export const dailyPrepParams = z.object({ itemId: objectId });

export const dailyPrepUpdateSchema = z
  .object({
    preparedQuantity: z.number().int('Prepared quantity must be a whole number.').min(0).max(10_000_000).optional(),
    manualOutOfStock: z.boolean().optional(),
    reason: z.string().trim().max(240).optional(),
  })
  .strict()
  .refine((value) => value.preparedQuantity !== undefined || value.manualOutOfStock !== undefined, {
    message: 'Provide a prepared quantity or an out-of-stock change.',
  });

// --- Orders -----------------------------------------------------------------

const orderLineSchema = z
  .object({
    menuItemId: objectId,
    variantId: objectId,
    quantity: z.number().int('Quantity must be a whole number.').min(1).max(99),
    note: z.string().trim().max(240).optional().default(''),
  })
  .strict();

/** `.strict()` at every level rejects price, total, tax, paid-status or customer-identity fields. */
export const publicOrderSchema = z
  .object({
    idempotencyKey,
    items: z.array(orderLineSchema).min(1, 'Add at least one dish.').max(60),
    note: z.string().trim().max(400).optional().default(''),
  })
  .strict();

export const manualOrderSchema = z
  .object({
    tableId: objectId,
    idempotencyKey: idempotencyKey.optional(),
    items: z.array(orderLineSchema).min(1, 'Add at least one dish.').max(60),
    note: z.string().trim().max(400).optional().default(''),
  })
  .strict();

export const orderLineParams = z.object({ id: objectId, lineId: objectId });

export const editQuantitySchema = z
  .object({
    quantity: z.number().int('Quantity must be a whole number.').min(0, 'Use 0 or cancel the line.').max(99),
    reason: z.string().trim().max(240).optional().default(''),
  })
  .strict();

export const cancelLineSchema = z.object({ reason: z.string().trim().max(240).optional().default('') }).strict();

export const lineStatusSchema = z.object({ state: z.enum(['PREPARING', 'READY', 'SERVED']) }).strict();

export const markPaidSchema = z
  .object({
    tableId: objectId,
    orderIds: z.array(objectId).min(1, 'Select at least one unpaid ticket.').max(50),
    paymentMethod: z.enum(PAYMENT_METHODS),
  })
  .strict();

// --- Sales ------------------------------------------------------------------

export const salesQuerySchema = z.object({
  period: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .pipe(z.enum(['TODAY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY', 'LIFETIME', 'CUSTOM']))
    .optional()
    .default('TODAY'),
  from: dateString.optional(),
  to: dateString.optional(),
});

// --- Uploads ----------------------------------------------------------------

export const uploadSignSchema = z.object({ purpose: z.enum(['menu', 'branding']).optional().default('menu') }).strict();
export const uploadDeleteSchema = z
  .object({ publicId: z.string().trim().min(1).max(240).startsWith('food-qr/', 'That image does not belong to this application.') })
  .strict();

export const realtimeTokenSchema = z
  .object({
    // Ably may echo token params; we accept but never use channel/capability from the client.
  })
  .passthrough();
