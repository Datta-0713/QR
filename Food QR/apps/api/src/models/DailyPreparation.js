import mongoose from 'mongoose';

const actorSchema = new mongoose.Schema(
  { actorType: String, actorId: mongoose.Schema.Types.ObjectId, name: String },
  { _id: false },
);

const dailyPreparationSchema = new mongoose.Schema(
  {
    businessDate: { type: String, required: true, index: true },
    menuItem: { type: mongoose.Schema.Types.ObjectId, ref: 'MenuItem', required: true },
    itemNameSnapshot: { type: String, required: true },
    preparedQuantity: { type: Number, required: true, min: 0, integer: true },
    reservedQuantity: { type: Number, default: 0, min: 0, integer: true },
    remainingQuantity: { type: Number, required: true, min: 0, integer: true },
    manualOutOfStock: { type: Boolean, default: false },
    outOfStockReason: { type: String, default: '', maxlength: 240 },
    updatedBy: { type: actorSchema, default: null },
    // Who last changed the prepared quantity / out-of-stock flag (reservations do not touch this).
    adjustedBy: { type: actorSchema, default: null },
    adjustedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

dailyPreparationSchema.index({ businessDate: 1, menuItem: 1 }, { unique: true });

export const DailyPreparation = mongoose.model('DailyPreparation', dailyPreparationSchema);
