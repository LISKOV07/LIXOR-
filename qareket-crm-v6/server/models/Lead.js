const mongoose = require('mongoose');

const leadSchema = new mongoose.Schema({
  leadId: { type: String, required: true, unique: true },
  title: { type: String, required: true },
  description: { type: String },
  client: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', required: true },
  clientName: { type: String }, // денормализация для быстрого отображения
  status: {
    type: String,
    enum: ['Новая', 'В работе', 'Ожидает КП', 'Завершена', 'Отклонена'],
    default: 'Новая'
  },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high', 'urgent'],
    default: 'medium'
  },
  source: {
    type: String,
    enum: ['Сайт', 'E-mail (IMAP)', 'Звонок', 'Вручную', 'Реферал', 'Выставка'],
    default: 'Вручную'
  },
  assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  manager: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  sum: { type: Number, default: 0 },
  currency: { type: String, default: 'KZT' },
  products: [{
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
    name: String,
    quantity: { type: Number, default: 1 },
    price: Number,
    total: Number
  }],
  timeline: [{
    action: String,
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    timestamp: { type: Date, default: Date.now },
    note: String
  }],
  emailRef: { type: mongoose.Schema.Types.ObjectId, ref: 'Email' },
  linkedEmails: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Email' }], // Привязанная переписка
  deadline: { type: Date },
  tags: [String],
  isDeleted: { type: Boolean, default: false }
}, { timestamps: true });

leadSchema.index({ status: 1, createdAt: -1 });
leadSchema.index({ assignee: 1, status: 1 });
leadSchema.index({ client: 1 });
leadSchema.index({ title: 'text', description: 'text' });

module.exports = mongoose.model('Lead', leadSchema);
