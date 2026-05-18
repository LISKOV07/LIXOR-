const mongoose = require('mongoose');

const proposalSchema = new mongoose.Schema({
  proposalId: { type: String, required: true, unique: true },
  title: { type: String, required: true },
  lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead' },
  client: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', required: true },
  clientName: { type: String },
  items: [{
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    name: String,
    description: String,
    quantity: { type: Number, default: 1 },
    unitPrice: Number,
    discount: { type: Number, default: 0 },
    total: Number
  }],
  subtotal: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  tax: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  currency: { type: String, default: 'KZT' },
  status: {
    type: String,
    enum: ['Черновик', 'Отправлено', 'Просмотрено', 'Принято', 'Отклонено', 'Просрочено'],
    default: 'Черновик'
  },
  manager: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  validUntil: { type: Date },
  sentAt: { type: Date },
  viewedAt: { type: Date },
  acceptedAt: { type: Date },
  notes: { type: String },
  terms: { type: String },
  pdfUrl: { type: String },
  emailSent: { type: Boolean, default: false }
}, { timestamps: true });

proposalSchema.index({ status: 1, createdAt: -1 });
proposalSchema.index({ client: 1 });

module.exports = mongoose.model('Proposal', proposalSchema);
