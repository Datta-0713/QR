import mongoose from 'mongoose';
import { FOOD_TYPES, STOCK_UNITS } from '../utils/constants.js';

const imageSchema = new mongoose.Schema(
  {
    publicId: { type: String, default: '' },
    secureUrl: { type: String, required: true },
    alt: { type: String, default: '' },
    sortOrder: { type: Number, default: 0 },
  },
  { _id: false },
);

const variantSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  pricePaise: { type: Number, required: true, min: 0, integer: true },
  consumptionAmount: { type: Number, required: true, min: 0, integer: true },
  active: { type: Boolean, default: true },
});

const menuItemSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', trim: true, maxlength: 800 },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'MenuCategory', required: true, index: true },
    foodType: { type: String, enum: FOOD_TYPES, default: 'VEG' },
    images: { type: [imageSchema], default: [] },
    variants: {
      type: [variantSchema],
      validate: { validator: (v) => Array.isArray(v) && v.length > 0, message: 'At least one portion/variant is required.' },
    },
    stockUnit: { type: String, enum: STOCK_UNITS, default: 'pcs' },
    standardDailyPreparedQuantity: { type: Number, default: 0, min: 0, integer: true },
    taxRateBps: { type: Number, default: null, min: 0, max: 10000 },
    taxCategory: { type: String, default: '', trim: true, maxlength: 60 },
    active: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true },
);

menuItemSchema.index({ active: 1, category: 1, sortOrder: 1, name: 1 });

export const MenuItem = mongoose.model('MenuItem', menuItemSchema);
