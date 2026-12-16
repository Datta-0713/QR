import mongoose from 'mongoose';
import { LINE_STATES, ORDER_SOURCES, PAYMENT_METHODS, PAYMENT_STATUSES, STOCK_UNITS } from '../utils/constants.js';

const cancellationSchema = new mongoose.Schema(
  {
    originalQuantity: Number,
    removedQuantity: Number,
    remainingQuantity: Number,
    byStaffId: mongoose.Schema.Types.ObjectId,
    byName: String,
    at: Date,
    reason: { type: String, default: '', maxlength: 240 },
  },
  { _id: false },
);

const orderLineSchema = new mongoose.Schema({
  menuItemId: { type: mongoose.Schema.Types.ObjectId, ref: 'MenuItem', required: true },
  menuItemNameSnapshot: { type: String, required: true },
  variantId: { type: mongoose.Schema.Types.ObjectId, required: true },
  variantNameSnapshot: { type: String, required: true },
  quantity: { type: Number, required: true, min: 0, integer: true },
  consumptionAmount: { type: Number, default: 0, min: 0, integer: true },
  stockUnit: { type: String, enum: STOCK_UNITS, default: 'pcs' },
  unitPricePaise: { type: Number, required: true, min: 0, integer: true },
  taxRateBps: { type: Number, default: 0, min: 0, max: 10000, integer: true },
  taxCategory: { type: String, default: '' },
  taxablePaise: { type: Number, default: 0, min: 0, integer: true },
  taxPaise: { type: Number, default: 0, min: 0, integer: true },
  totalPaise: { type: Number, default: 0, min: 0, integer: true },
  state: { type: String, enum: LINE_STATES, default: 'NEW' },
  note: { type: String, default: '', maxlength: 240 },
  cancelledAt: { type: Date, default: null },
  cancellation: { type: cancellationSchema, default: null },
  statusChangedAt: { type: Date, default: null },
});

const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    table: { type: mongoose.Schema.Types.ObjectId, ref: 'Table', required: true, index: true },
    tableLabelSnapshot: { type: String, required: true },
    businessDate: { type: String, required: true, index: true },
    source: { type: String, enum: ORDER_SOURCES, required: true },
    idempotencyKey: { type: String, required: true, unique: true, maxlength: 120 },
    lines: { type: [orderLineSchema], default: [] },
    note: { type: String, default: '', maxlength: 400 },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: 'UNPAID' },
    paymentMethod: { type: String, enum: [...PAYMENT_METHODS, null], default: null },
    paidAt: { type: Date, default: null },
    paidBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Owner', default: null },
    totals: {
      subtotalPaise: { type: Number, default: 0, min: 0, integer: true },
      discountPaise: { type: Number, default: 0, min: 0, integer: true },
      taxablePaise: { type: Number, default: 0, min: 0, integer: true },
      taxPaise: { type: Number, default: 0, min: 0, integer: true },
      totalPaise: { type: Number, default: 0, min: 0, integer: true },
    },
    taxSnapshot: {
      enabled: { type: Boolean, default: false },
      gstRegistered: { type: Boolean, default: false },
      gstin: { type: String, default: '' },
      pricesIncludeTax: { type: Boolean, default: false },
      taxType: { type: String, default: 'CGST_SGST' },
      defaultRateBps: { type: Number, default: 0 },
      label: { type: String, default: 'GST not applicable' },
    },
    createdBy: {
      actorType: { type: String, enum: ['GUEST', 'STAFF', 'OWNER'], required: true },
      actorId: { type: mongoose.Schema.Types.ObjectId, default: null },
      name: { type: String, default: '' },
    },
  },
  { timestamps: true },
);

orderSchema.index({ businessDate: 1, table: 1, createdAt: 1 });
orderSchema.index({ businessDate: 1, paymentStatus: 1 });
orderSchema.index({ businessDate: 1, createdAt: -1 });

/** Overall kitchen status derived from non-cancelled lines. */
orderSchema.methods.derivedKitchenStatus = function derivedKitchenStatus() {
  const active = this.lines.filter((line) => line.state !== 'CANCELLED');
  if (!active.length) return 'CANCELLED';
  if (active.every((line) => line.state === 'SERVED')) return 'SERVED';
  if (active.every((line) => line.state === 'READY' || line.state === 'SERVED')) return 'READY';
  if (active.some((line) => line.state === 'PREPARING' || line.state === 'READY' || line.state === 'SERVED')) return 'PREPARING';
  return 'NEW';
};

export const Order = mongoose.model('Order', orderSchema);
