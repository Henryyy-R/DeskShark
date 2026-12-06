const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// Same folder server.js serves from, whatever the working directory is
const uploadDir = path.join(__dirname, '..', 'uploads');

// Configure how and where Multer saves the files
const storage = multer.diskStorage({
  destination(req, file, cb) {
    // Auto-create the uploads folder if it doesn't exist yet
    fs.mkdirSync(uploadDir, { recursive: true });
    cb(null, uploadDir);
  },
  filename(req, file, cb) {
    // Random name: can't be guessed, and two uploads can never collide
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `TKT-${crypto.randomBytes(16).toString('hex')}${ext}`);
  }
});

const allowedTypes = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.pdf': 'application/pdf'
};

const checkFileType = (file, cb) => {
  const extname = path.extname(file.originalname).toLowerCase();
  if (allowedTypes[extname] === file.mimetype) return cb(null, true);
  cb(new Error('Error: You can only upload JPG, PNG, or PDF files!'));
};

const upload = multer({
  storage,
  limits: { fileSize: 5000000 }, // 5MB limit
  fileFilter: function (req, file, cb) {
    checkFileType(file, cb);
  }
});

module.exports = upload;
module.exports.checkFileType = checkFileType;
module.exports.allowedTypes = allowedTypes;