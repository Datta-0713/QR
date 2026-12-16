import mongoose from 'mongoose';

const ownerSchema = new mongoose.Schema(
  {
    // A single-restaurant installation allows exactly one owner account.
    singletonKey: { type: String, default: 'owner', unique: true, immutable: true, select: false },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    active: { type: Boolean, default: true },
    failedAttempts: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    tokenVersion: { type: Number, default: 1 },
  },
  { timestamps: true },
);

export const Owner = mongoose.model('Owner', ownerSchema);
