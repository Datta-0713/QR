import mongoose from 'mongoose';

const menuCategorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    sortOrder: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

menuCategorySchema.index({ active: 1, sortOrder: 1, name: 1 });

export const MenuCategory = mongoose.model('MenuCategory', menuCategorySchema);
