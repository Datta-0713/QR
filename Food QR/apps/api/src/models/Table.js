import mongoose from 'mongoose';

const tableSchema = new mongoose.Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: 60 },
    sortOrder: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
    qrTokenHash: { type: String, required: true, unique: true, select: false },
    qrTokenEncrypted: { type: String, required: true, select: false },
    qrRotatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

tableSchema.index({ active: 1, sortOrder: 1, createdAt: 1 });

export const DiningTable = mongoose.model('Table', tableSchema);
