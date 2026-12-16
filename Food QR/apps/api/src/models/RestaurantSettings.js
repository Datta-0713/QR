import mongoose from 'mongoose';
import { DEFAULT_BUSINESS_DAY_START, DEFAULT_TIMEZONE, TAX_TYPES } from '../utils/constants.js';

const imageSchema = new mongoose.Schema({ publicId: String, secureUrl: String, alt: String }, { _id: false });

const restaurantSettingsSchema = new mongoose.Schema(
  {
    singletonKey: { type: String, default: 'default', unique: true, immutable: true },
    name: { type: String, default: 'My Restaurant', trim: true, maxlength: 120 },
    address: { type: String, default: '', trim: true, maxlength: 400 },
    phone: { type: String, default: '', trim: true, maxlength: 30 },
    logo: { type: imageSchema, default: null },
    currency: { type: String, default: 'INR', enum: ['INR'] },
    timezone: { type: String, default: DEFAULT_TIMEZONE, maxlength: 60 },
    businessDayStartTime: { type: String, default: DEFAULT_BUSINESS_DAY_START, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    tax: {
      enabled: { type: Boolean, default: false },
      gstRegistered: { type: Boolean, default: false },
      gstin: { type: String, default: '', trim: true, uppercase: true, maxlength: 15 },
      pricesIncludeTax: { type: Boolean, default: false },
      taxType: { type: String, enum: TAX_TYPES, default: 'CGST_SGST' },
      defaultRateBps: { type: Number, default: 500, min: 0, max: 10000 },
    },
    receipt: {
      askAfterPayment: { type: Boolean, default: true },
    },
    voice: {
      ownerAnnouncementsEnabled: { type: Boolean, default: false },
      rate: { type: Number, default: 0.92, min: 0.5, max: 1.5 },
      volume: { type: Number, default: 1, min: 0, max: 1 },
    },
    allowChefStockControl: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export const RestaurantSettings = mongoose.model('RestaurantSettings', restaurantSettingsSchema);
