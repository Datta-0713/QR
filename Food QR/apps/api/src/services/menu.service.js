import mongoose from 'mongoose';
import { MenuCategory } from '../models/MenuCategory.js';
import { MenuItem } from '../models/MenuItem.js';
import { DailyPreparation } from '../models/DailyPreparation.js';
import { conflict, notFound } from '../utils/http-error.js';
import { effectiveTaxEnabled } from './billing.service.js';
import { dishAvailability, ensureDailyPreparation } from './preparation.service.js';
import { resolveBusinessDate } from './settings.service.js';

export function serializeCategory(category, extra = {}) {
  return {
    id: String(category._id),
    name: category.name,
    sortOrder: category.sortOrder ?? 0,
    active: category.active !== false,
    ...extra,
  };
}

export function serializeOwnerItem(item) {
  const doc = item.toObject ? item.toObject() : item;
  return {
    id: String(doc._id),
    name: doc.name,
    description: doc.description || '',
    categoryId: String(doc.category?._id || doc.category),
    categoryName: doc.category?.name || '',
    foodType: doc.foodType || 'VEG',
    images: (doc.images || []).map((image, index) => ({
      publicId: image.publicId || '',
      secureUrl: image.secureUrl,
      alt: image.alt || doc.name,
      sortOrder: index,
    })),
    variants: (doc.variants || []).map((variant) => ({
      id: String(variant._id),
      name: variant.name,
      pricePaise: variant.pricePaise,
      consumptionAmount: variant.consumptionAmount,
      active: variant.active !== false,
    })),
    stockUnit: doc.stockUnit,
    standardDailyPreparedQuantity: doc.standardDailyPreparedQuantity,
    taxRateBps: doc.taxRateBps ?? null,
    taxCategory: doc.taxCategory || '',
    active: doc.active !== false,
    sortOrder: doc.sortOrder ?? 0,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export async function listOwnerCategories() {
  const [categories, counts] = await Promise.all([
    MenuCategory.find({}).sort({ sortOrder: 1, name: 1 }).lean(),
    MenuItem.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]),
  ]);
  const countMap = new Map(counts.map((entry) => [String(entry._id), entry.count]));
  return categories.map((category) => serializeCategory(category, { itemCount: countMap.get(String(category._id)) || 0 }));
}

export async function createCategory({ name, sortOrder, active }) {
  const clean = name.trim();
  if (await MenuCategory.exists({ name: new RegExp(`^${clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') })) {
    throw conflict('CATEGORY_NAME_TAKEN', `A category named "${clean}" already exists.`);
  }
  const order = Number.isInteger(sortOrder) ? sortOrder : await MenuCategory.countDocuments({});
  const category = await MenuCategory.create({ name: clean, sortOrder: order, active: active !== false });
  return serializeCategory(category, { itemCount: 0 });
}

export async function updateCategory(id, { name, sortOrder, active }) {
  const category = await MenuCategory.findById(id);
  if (!category) throw notFound('Category not found.');
  if (name !== undefined) category.name = name.trim();
  if (sortOrder !== undefined) category.sortOrder = sortOrder;
  if (active !== undefined) category.active = active;
  await category.save();
  return serializeCategory(category);
}

export async function deleteCategory(id) {
  const category = await MenuCategory.findById(id);
  if (!category) throw notFound('Category not found.');
  const itemCount = await MenuItem.countDocuments({ category: category._id });
  if (itemCount > 0) {
    throw conflict('CATEGORY_NOT_EMPTY', 'Move or delete the dishes in this category first.');
  }
  await MenuCategory.deleteOne({ _id: category._id });
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

export async function listOwnerMenu() {
  const [categories, items] = await Promise.all([
    MenuCategory.find({}).sort({ sortOrder: 1, name: 1 }).lean(),
    MenuItem.find({}).populate('category', 'name sortOrder active').sort({ sortOrder: 1, name: 1 }),
  ]);
  return {
    categories: categories.map((category) => serializeCategory(category)),
    items: items.map(serializeOwnerItem),
  };
}

function normalizeVariants(variants, existing = []) {
  const existingIds = new Set(existing.map((variant) => String(variant._id)));
  return variants.map((variant) => {
    const entry = {
      name: String(variant.name).trim(),
      pricePaise: Math.trunc(variant.pricePaise),
      consumptionAmount: Math.trunc(variant.consumptionAmount),
      active: variant.active !== false,
    };
    if (variant.id && mongoose.isValidObjectId(variant.id) && existingIds.has(String(variant.id))) {
      entry._id = new mongoose.Types.ObjectId(variant.id);
    }
    return entry;
  });
}

function normalizeImages(images) {
  return (images || []).map((image, index) => ({
    publicId: image.publicId || '',
    secureUrl: image.secureUrl,
    alt: image.alt || '',
    sortOrder: index,
  }));
}

async function assertCategoryExists(categoryId) {
  const category = await MenuCategory.findById(categoryId);
  if (!category) throw notFound('Category not found.');
  return category;
}

export async function createMenuItem(input) {
  await assertCategoryExists(input.category);
  const variants = normalizeVariants(input.variants || []);
  if (!variants.length || !variants.some((variant) => variant.active)) {
    throw conflict('VARIANTS_REQUIRED', 'Add at least one active portion/variant.');
  }
  const item = await MenuItem.create({
    name: input.name.trim(),
    description: (input.description || '').trim(),
    category: input.category,
    foodType: input.foodType || 'VEG',
    images: normalizeImages(input.images),
    variants,
    stockUnit: input.stockUnit || 'pcs',
    standardDailyPreparedQuantity: Math.trunc(input.standardDailyPreparedQuantity ?? 0),
    taxRateBps: input.taxRateBps ?? null,
    taxCategory: (input.taxCategory || '').trim(),
    active: input.active !== false,
    sortOrder: Number.isInteger(input.sortOrder) ? input.sortOrder : await MenuItem.countDocuments({}),
  });
  await item.populate('category', 'name sortOrder active');
  return serializeOwnerItem(item);
}

export async function updateMenuItem(id, input) {
  const item = await MenuItem.findById(id);
  if (!item) throw notFound('Dish not found.');
  if (input.category !== undefined) {
    await assertCategoryExists(input.category);
    item.category = input.category;
  }
  if (input.name !== undefined) item.name = input.name.trim();
  if (input.description !== undefined) item.description = input.description.trim();
  if (input.foodType !== undefined) item.foodType = input.foodType;
  if (input.images !== undefined) item.images = normalizeImages(input.images);
  if (input.variants !== undefined) {
    const variants = normalizeVariants(input.variants, item.variants);
    const nextActive = input.active !== undefined ? input.active : item.active;
    if (!variants.length || (nextActive && !variants.some((variant) => variant.active))) {
      throw conflict('VARIANTS_REQUIRED', 'Add at least one active portion/variant.');
    }
    item.variants = variants;
  }
  if (input.stockUnit !== undefined) item.stockUnit = input.stockUnit;
  if (input.standardDailyPreparedQuantity !== undefined) item.standardDailyPreparedQuantity = Math.trunc(input.standardDailyPreparedQuantity);
  if (input.taxRateBps !== undefined) item.taxRateBps = input.taxRateBps;
  if (input.taxCategory !== undefined) item.taxCategory = input.taxCategory.trim();
  if (input.active !== undefined) {
    if (input.active && !item.variants.some((variant) => variant.active !== false)) {
      throw conflict('VARIANTS_REQUIRED', 'Activate at least one portion/variant before activating the dish.');
    }
    item.active = input.active;
  }
  if (input.sortOrder !== undefined) item.sortOrder = input.sortOrder;
  await item.save();
  await item.populate('category', 'name sortOrder active');
  return serializeOwnerItem(item);
}

export async function deleteMenuItem(id) {
  const item = await MenuItem.findById(id);
  if (!item) throw notFound('Dish not found.');
  // Orders and daily item sales keep name/price snapshots and the old ObjectId, so history stays intact.
  await MenuItem.deleteOne({ _id: item._id });
}

// ---------------------------------------------------------------------------
// Customer / staff ordering menu
// ---------------------------------------------------------------------------

/** Build the live menu with per-variant availability for QR customers and waiters. */
export async function buildOrderingMenu(settings, now = new Date()) {
  const businessDate = resolveBusinessDate(settings, now);
  const categories = await MenuCategory.find({ active: true }).sort({ sortOrder: 1, name: 1 }).lean();
  const categoryIds = categories.map((category) => category._id);
  const items = await MenuItem.find({ active: true, category: { $in: categoryIds } })
    .sort({ sortOrder: 1, name: 1 })
    .lean();
  await ensureDailyPreparation(businessDate, items);
  const prepDocs = await DailyPreparation.find({ businessDate, menuItem: { $in: items.map((item) => item._id) } }).lean();
  const prepByItem = new Map(prepDocs.map((doc) => [String(doc.menuItem), doc]));
  const taxEnabled = effectiveTaxEnabled(settings);

  const itemsByCategory = new Map();
  for (const item of items) {
    const activeVariants = item.variants.filter((variant) => variant.active !== false);
    if (!activeVariants.length) continue;
    const prep = prepByItem.get(String(item._id));
    const availability = dishAvailability(prep, item);
    const variantAvailabilityMap = new Map(availability.variants.map((variant) => [variant.variantId, variant]));
    const shaped = {
      id: String(item._id),
      name: item.name,
      description: item.description || '',
      categoryId: String(item.category),
      foodType: item.foodType || 'VEG',
      images: [...(item.images || [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)).map((image) => ({ secureUrl: image.secureUrl, alt: image.alt || item.name })),
      dishAvailable: availability.dishAvailable,
      manualOutOfStock: availability.manualOutOfStock,
      variants: activeVariants.map((variant) => {
        const check = variantAvailabilityMap.get(String(variant._id));
        return {
          id: String(variant._id),
          name: variant.name,
          pricePaise: variant.pricePaise,
          consumptionAmount: variant.consumptionAmount,
          available: check?.available ?? false,
          // `null` means this portion is not stock-tracked (consumption 0) and stays orderable while the dish is available.
          availableQuantity: check ? (check.availableQuantity ?? null) : 0,
        };
      }),
    };
    const list = itemsByCategory.get(String(item.category)) || [];
    list.push(shaped);
    itemsByCategory.set(String(item.category), list);
  }

  const shapedCategories = categories
    .map((category) => ({
      id: String(category._id),
      name: category.name,
      items: itemsByCategory.get(String(category._id)) || [],
    }))
    .filter((category) => category.items.length > 0);

  return {
    businessDate,
    tax: { enabled: taxEnabled, gstRegistered: taxEnabled, pricesIncludeTax: Boolean(settings.tax?.pricesIncludeTax) },
    categories: shapedCategories,
  };
}

/**
 * Waiter ordering menu without any money or tax fields. Employee payloads must never
 * carry prices, totals, GST or payment state, so the employee route strips them server-side.
 */
export function stripMoneyFromOrderingMenu(menu) {
  return {
    businessDate: menu.businessDate,
    categories: menu.categories.map((category) => ({
      id: category.id,
      name: category.name,
      items: category.items.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        categoryId: item.categoryId,
        foodType: item.foodType,
        images: item.images,
        dishAvailable: item.dishAvailable,
        manualOutOfStock: item.manualOutOfStock,
        variants: item.variants.map((variant) => ({
          id: variant.id,
          name: variant.name,
          consumptionAmount: variant.consumptionAmount,
          available: variant.available,
          availableQuantity: variant.availableQuantity,
        })),
      })),
    })),
  };
}

/** One chef preparation-board dish without per-variant prices. */
export function stripMoneyFromPrepItem(item) {
  return {
    id: item.id,
    menuItemId: item.menuItemId,
    name: item.name,
    stockUnit: item.stockUnit,
    standardDailyPreparedQuantity: item.standardDailyPreparedQuantity,
    preparedQuantity: item.preparedQuantity,
    reservedQuantity: item.reservedQuantity,
    remainingQuantity: item.remainingQuantity,
    isOverridden: item.isOverridden,
    manualOutOfStock: item.manualOutOfStock,
    outOfStockReason: item.outOfStockReason,
    dishAvailable: item.dishAvailable,
    updatedBy: item.updatedBy,
    updatedAt: item.updatedAt,
    variants: item.variants.map((variant) => ({
      id: variant.id,
      name: variant.name,
      consumptionAmount: variant.consumptionAmount,
      active: variant.active,
      available: variant.available,
      availableQuantity: variant.availableQuantity,
    })),
  };
}

/** Chef preparation board without per-variant prices. */
export function stripMoneyFromPrepBoard(board) {
  return {
    businessDate: board.businessDate,
    items: board.items.map(stripMoneyFromPrepItem),
  };
}
