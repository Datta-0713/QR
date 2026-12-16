import mongoose from 'mongoose';

const dailySalesSummarySchema = new mongoose.Schema(
  {
    businessDate: { type: String, required: true, unique: true },
    collectedTotalPaise: { type: Number, default: 0, min: 0, integer: true },
    paidOrderCount: { type: Number, default: 0, min: 0, integer: true },
    taxCollectedPaise: { type: Number, default: 0, min: 0, integer: true },
    discountTotalPaise: { type: Number, default: 0, min: 0, integer: true },
    paymentTotals: {
      CASH: { type: Number, default: 0, min: 0, integer: true },
      UPI: { type: Number, default: 0, min: 0, integer: true },
      CARD: { type: Number, default: 0, min: 0, integer: true },
      OTHER: { type: Number, default: 0, min: 0, integer: true },
    },
  },
  { timestamps: true },
);

export const DailySalesSummary = mongoose.model('DailySalesSummary', dailySalesSummarySchema);
