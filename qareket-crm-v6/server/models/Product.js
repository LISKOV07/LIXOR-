const mongoose = require('mongoose');

const productSchema = new mongoose.Schema({
  wooId: { type: Number, unique: true, sparse: true }, // ID из WooCommerce
  sku: { type: String, unique: true, sparse: true },
  name: { type: String, required: true },
  description: { type: String },
  category: { type: String, required: true },
  subcategory: { type: String },
  price: { type: Number, required: true, default: 0 },
  costPrice: { type: Number, default: 0 },
  stock: { type: Number, default: 0 },
  unit: { type: String, default: 'шт' },
  emoji: { type: String, default: '📦' },
  color: { type: String, default: '#dbeafe' },
  images: [String],
  specifications: mongoose.Schema.Types.Mixed,
  supplier: { type: String },
  isActive: { type: Boolean, default: true },
  isService: { type: Boolean, default: false },
  lastSynced: { type: Date }
}, { timestamps: true });

productSchema.index({ category: 1 });
productSchema.index({ name: 'text', description: 'text' });

module.exports = mongoose.model('Product', productSchema);
