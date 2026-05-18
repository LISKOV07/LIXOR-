const mongoose = require('mongoose');

const emailSchema = new mongoose.Schema({
  messageId: { type: String, unique: true },
  mailbox: { type: String, default: 'INBOX' },
  from: { type: String, required: true },
  fromName: { type: String },
  to: [String],
  cc: [String],
  subject: { type: String },
  body: { type: String },
  bodyText: { type: String },
  attachments: [{
    filename: String,
    contentType: String,
    size: Number,
    path: String
  }],
  date: { type: Date },
  isRead: { type: Boolean, default: false },
  isFlagged: { type: Boolean, default: false },
  isAutoLead: { type: Boolean, default: false },
  lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead' },
  leadId: { type: String },
  labels: [String],
  threadId: { type: String },
  imapConfigId: { type: mongoose.Schema.Types.ObjectId, ref: 'ImapConfig' }
}, { timestamps: true });

emailSchema.index({ from: 1, date: -1 });
emailSchema.index({ isRead: 1 });
emailSchema.index({ isAutoLead: 1 });

module.exports = mongoose.model('Email', emailSchema);
