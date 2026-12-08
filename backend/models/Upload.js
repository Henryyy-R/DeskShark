const mongoose = require('mongoose');

const uploadSchema = new mongoose.Schema({
  filename: { type: String, required: true, unique: true },
  ticketId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ticket', required: true, index: true },
  uploadedBy: { type: String, required: true, index: true },
  contentType: { type: String, enum: ['image/jpeg', 'image/png', 'application/pdf'], required: true }
}, { timestamps: true });

module.exports = mongoose.model('Upload', uploadSchema);
