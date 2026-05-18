const mongoose = require('mongoose');

const clientSchema = new mongoose.Schema({
  name: { type: String, required: true },
  shortName: { type: String },
  bin: { type: String, unique: true, sparse: true },
  color: { type: String, default: '#60a5fa' },
  industry: { type: String, default: '' },

  // Контактная информация
  email: { type: String, lowercase: true },
  phone: { type: String },
  website: { type: String },

  // Адрес
  address: {
    country: { type: String, default: 'Казахстан' },
    city: { type: String },
    street: { type: String },
    zip: { type: String }
  },

  // Юридические данные
  legal: {
    kpp: { type: String },
    ogrn: { type: String },
    okpo: { type: String },
    bank: { type: String },
    bik: { type: String },
    account: { type: String },
    kbe: { type: String }
  },

  // Контактные лица
  contacts: [{
    name: { type: String, required: true },
    position: { type: String },
    email: { type: String },
    phone: { type: String },
    isPrimary: { type: Boolean, default: false },
    notes: { type: String }
  }],

  // Дополнительно
  notes: { type: String },
  tags: [String],
  status: { 
    type: String, 
    enum: ['active', 'inactive', 'potential', 'vip', 'blacklist'],
    default: 'active'
  },

  // История взаимодействия
  history: [{
    date: { type: Date, default: Date.now },
    type: { type: String, enum: ['call', 'email', 'meeting', 'note'] },
    description: { type: String },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
  }],

  // Статистика
  stats: {
    totalLeads: { type: Number, default: 0 },
    totalProposals: { type: Number, default: 0 },
    totalRevenue: { type: Number, default: 0 },
    lastContact: { type: Date },
    lastLeadDate: { type: Date }
  }
}, { timestamps: true });

clientSchema.index({ name: 'text', bin: 'text', email: 'text' });
clientSchema.index({ status: 1 });
clientSchema.index({ industry: 1 });

module.exports = mongoose.model('Client', clientSchema);
