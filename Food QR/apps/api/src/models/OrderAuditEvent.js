import mongoose from 'mongoose';

const orderAuditEventSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    orderNumber: { type: String, required: true },
    tableLabelSnapshot: { type: String, required: true },
    businessDate: { type: String, required: true, index: true },
    type: {
      type: String,
      required: true,
      enum: ['ORDER_CREATED', 'ITEM_QTY_CHANGED', 'ITEM_CANCELLED', 'ITEM_STATUS_CHANGED', 'ORDER_PAID'],
    },
    itemLineId: { type: mongoose.Schema.Types.ObjectId, default: null },
    menuItemNameSnapshot: { type: String, default: '' },
    variantNameSnapshot: { type: String, default: '' },
    oldQuantity: { type: Number, default: null },
    newQuantity: { type: Number, default: null },
    removedQuantity: { type: Number, default: null },
    originalQuantity: { type: Number, default: null },
    oldState: { type: String, default: null },
    newState: { type: String, default: null },
    actorType: { type: String, enum: ['GUEST', 'STAFF', 'OWNER', 'SYSTEM'], required: true },
    actorId: { type: mongoose.Schema.Types.ObjectId, default: null },
    actorName: { type: String, default: '' },
    reason: { type: String, default: '' },
    at: { type: Date, default: Date.now },
  },
  { timestamps: false },
);

orderAuditEventSchema.index({ order: 1, at: 1 });

export const OrderAuditEvent = mongoose.model('OrderAuditEvent', orderAuditEventSchema);
