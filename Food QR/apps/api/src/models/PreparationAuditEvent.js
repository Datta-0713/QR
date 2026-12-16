import mongoose from 'mongoose';

const preparationAuditSchema = new mongoose.Schema(
  {
    businessDate: { type: String, required: true, index: true },
    menuItem: { type: mongoose.Schema.Types.ObjectId, ref: 'MenuItem', required: true },
    itemNameSnapshot: { type: String, required: true },
    type: {
      type: String,
      required: true,
      enum: ['PREPARED_QTY_OVERRIDE', 'OUT_OF_STOCK_SET', 'OUT_OF_STOCK_CLEARED'],
    },
    oldPreparedQuantity: { type: Number, default: null },
    newPreparedQuantity: { type: Number, default: null },
    reservedQuantity: { type: Number, default: null },
    oldManualOutOfStock: { type: Boolean, default: null },
    newManualOutOfStock: { type: Boolean, default: null },
    reason: { type: String, default: '' },
    actorType: { type: String, enum: ['OWNER', 'STAFF'], required: true },
    actorId: { type: mongoose.Schema.Types.ObjectId, default: null },
    actorName: { type: String, default: '' },
    at: { type: Date, default: Date.now },
  },
  { timestamps: false },
);

export const PreparationAuditEvent = mongoose.model('PreparationAuditEvent', preparationAuditSchema);
