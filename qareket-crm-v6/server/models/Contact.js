const mongoose = require('mongoose');

const contactSchema = new mongoose.Schema({
  owner:   { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name:    { type: String, required: true, trim: true, maxlength: 200 },
  phone:   { type: String, trim: true, maxlength: 50, default: '' },
  phone2:  { type: String, trim: true, maxlength: 50, default: '' },
  email:   { type: String, trim: true, lowercase: true, maxlength: 200, default: '' },
  company: { type: String, trim: true, maxlength: 200, default: '' },
  position:{ type: String, trim: true, maxlength: 200, default: '' },
  telegram:{ type: String, trim: true, maxlength: 100, default: '' },
  whatsapp:{ type: String, trim: true, maxlength: 50, default: '' },
  notes:   { type: String, trim: true, maxlength: 2000, default: '' },
  favorite:{ type: Boolean, default: false },
  tags:    [{ type: String, maxlength: 50 }]
}, { timestamps: true });

// Быстрый текстовый поиск
contactSchema.index({ owner: 1, name: 1 });
contactSchema.index({ owner: 1, phone: 1 });

module.exports = mongoose.model('Contact', contactSchema);
