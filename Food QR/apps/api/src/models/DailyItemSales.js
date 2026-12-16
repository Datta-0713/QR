import mongoose from 'mongoose';

const dailyItemSalesSchema = new mongoose.Schema(
  {
    businessDate: { type: String, required: true, index: true },
    menuItemId: { type: mongoose.Schema.Types.ObjectId, ref: 'MenuItem', required: true },
    itemKey: { type: String, required: true },
    itemNameSnapshot: { type: String, required: true },
    quantitySold: { type: Number, default: 0, min: 0, integer: true },
    salesPaise: { type: Number, default: 0, min: 0, integer: true },
  },
  { timestamps: true },
);

dailyItemSalesSchema.index({ businessDate: 1, itemKey: 1 }, { unique: true });
dailyItemSalesSchema.index({ itemKey: 1, businessDate: 1 });

export const DailyItemSales = mongoose.model('DailyItemSales', dailyItemSalesSchema);
