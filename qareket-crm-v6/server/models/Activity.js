const mongoose = require('mongoose');

const activitySchema = new mongoose.Schema({
  type: {
    type: String,
    enum: ['lead_created', 'lead_updated', 'lead_assigned', 'proposal_created', 
           'proposal_sent', 'proposal_accepted', 'email_received', 'task_completed',
           'client_added', 'sync_completed', 'note_added'],
    required: true
  },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  userName: { type: String },
  targetType: { type: String, enum: ['lead', 'proposal', 'client', 'task', 'email', 'product'] },
  targetId: { type: mongoose.Schema.Types.ObjectId },
  targetName: { type: String },
  description: { type: String },
  metadata: mongoose.Schema.Types.Mixed,
  icon: { type: String, default: 'activity' },
  color: { type: String, default: '#8a98b3' }
}, { timestamps: true });

activitySchema.index({ createdAt: -1 });
activitySchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('Activity', activitySchema);
