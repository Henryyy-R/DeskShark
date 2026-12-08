const express = require('express');
const fs = require('fs').promises;
const path = require('path');
const mongoose = require('mongoose');
const multer = require('multer');
const { getAuth } = require('@clerk/express');
const upload = require('../middleware/uploadMiddleware');
const Upload = require('../models/Upload');
const Ticket = require('../models/Ticket');
const { getRequester, canAccessTicket } = require('../utils/ticketAccess');
const { hasValidFileSignature } = require('../utils/uploadValidation');

const router = express.Router();
const fileRouter = express.Router();
const uploadDir = path.join(__dirname, '..', 'uploads');

const authorizeTicketUpload = async (req, res, next) => {
  try {
    const ticketId = req.query.ticketId;
    if (typeof ticketId !== 'string' || !mongoose.isValidObjectId(ticketId)) {
      return res.status(400).json({ message: 'A valid ticketId query parameter is required.' });
    }

    const ticket = await Ticket.findById(ticketId);
    const who = await getRequester(req);
    if (!ticket || !canAccessTicket(who, ticket)) {
      return res.status(404).json({ message: 'Ticket not found.' });
    }

    req.uploadTicket = ticket;
    next();
  } catch (error) {
    next(error);
  }
};

const receiveUpload = (req, res, next) => {
  upload.single('attachment')(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ message: 'Uploaded files must be 5 MB or smaller.' });
    }
    if (error instanceof multer.MulterError) {
      return res.status(400).json({ message: 'Invalid upload request.' });
    }
    return res.status(400).json({ message: error.message });
  });
};

router.post('/', authorizeTicketUpload, receiveUpload, async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ message: 'No file uploaded.' });
  }

  try {
    const fileContents = await fs.readFile(req.file.path);
    if (!hasValidFileSignature(fileContents, req.file.mimetype)) {
      await fs.unlink(req.file.path);
      return res.status(400).json({ message: 'File contents do not match an allowed file type.' });
    }

    const auth = getAuth(req);
    const record = await Upload.create({
      filename: req.file.filename,
      ticketId: req.uploadTicket._id,
      uploadedBy: auth.userId,
      contentType: req.file.mimetype
    });

    res.status(201).json({
      message: 'File uploaded successfully.',
      url: `/uploads/${record.filename}`
    });
  } catch (error) {
    if (req.file) {
      await fs.unlink(req.file.path).catch(unlinkError => {
        console.error(JSON.stringify({
          level: 'error',
          event: 'upload_cleanup_failed',
          filename: req.file.filename,
          error: unlinkError.message
        }));
      });
    }
    console.error(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      event: 'upload_persist_failed',
      ticketId: String(req.uploadTicket._id),
      error: error.message
    }));
    res.status(500).json({ message: 'Failed to store upload metadata.' });
  }
});

fileRouter.get('/:filename', async (req, res) => {
  try {
    if (!/^TKT-[a-f0-9]{32}\.(jpg|jpeg|png|pdf)$/.test(req.params.filename)) {
      return res.status(404).json({ message: 'File not found.' });
    }

    const record = await Upload.findOne({ filename: req.params.filename }).lean();
    if (!record) return res.status(404).json({ message: 'File not found.' });

    const ticket = await Ticket.findById(record.ticketId);
    const who = await getRequester(req);
    if (!ticket || !canAccessTicket(who, ticket)) {
      return res.status(404).json({ message: 'File not found.' });
    }

    res.setHeader('Content-Type', record.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="attachment${path.extname(record.filename)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(path.join(uploadDir, record.filename));
  } catch (error) {
    console.error(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      event: 'upload_download_failed',
      filename: req.params.filename,
      error: error.message
    }));
    res.status(500).json({ message: 'Failed to retrieve upload.' });
  }
});

module.exports = router;
module.exports.fileRouter = fileRouter;
module.exports.authorizeTicketUpload = authorizeTicketUpload;
