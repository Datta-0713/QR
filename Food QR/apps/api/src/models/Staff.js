import mongoose from 'mongoose';
import { STAFF_ROLES } from '../utils/constants.js';

const staffSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    employeeCode: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 24 },
    role: { type: String, required: true, enum: STAFF_ROLES },
    pinHash: { type: String, required: true, select: false },
    active: { type: Boolean, default: true },
    failedAttempts: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    tokenVersion: { type: Number, default: 1 },
  },
  { timestamps: true },
);

staffSchema.index({ role: 1, active: 1 });

export const Staff = mongoose.model('Staff', staffSchema);
