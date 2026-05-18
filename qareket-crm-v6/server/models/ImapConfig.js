const mongoose = require('mongoose');

const imapConfigSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  host: { type: String, required: true },
  port: { type: Number, default: 993 },
  tls: { type: Boolean, default: true },
  username: { type: String, required: true },
  password: { type: String, required: true }, // зашифровать в production!
  autoCreateLeads: { type: Boolean, default: true },
  isActive: { type: Boolean, default: true },
  lastSync: { type: Date },
  lastError: { type: String },
  status: { 
    type: String, 
    enum: ['connected', 'error', 'syncing', 'disabled'],
    default: 'connected'
  },
  smtpHost: String,
  smtpPort: { type: Number, default: 587 },
  smtpSecure: { type: Boolean, default: false },
  smtpUser: String,
  smtpPass: String,
  signature: String,
  // assignedTo — старое поле, оставляем для совместимости
  assignedTo: [{ type: require('mongoose').Schema.Types.ObjectId, ref: 'User' }],
  // owner — владелец ящика (кто создал). Если null — общий ящик (виден всем)
  owner: { type: require('mongoose').Schema.Types.ObjectId, ref: 'User', default: null },
  // isShared — если true, виден всем пользователям (только owner или admin может менять)
  isShared: { type: Boolean, default: false }
}, { timestamps: true });

module.exports = mongoose.model('ImapConfig', imapConfigSchema);
