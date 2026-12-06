const test = require('node:test');
const assert = require('node:assert/strict');
const { validateTicketInput } = require('../controllers/ticketController');
const upload = require('../middleware/uploadMiddleware');

const validTicket = {
  title: 'Cannot print',
  description: 'The office printer will not print documents.',
  category: 'Hardware',
  impact: 3,
  urgency: 4,
  affectedUsers: 2
};

test('accepts valid ticket input', () => {
  assert.equal(validateTicketInput(validTicket).error, undefined);
});

test('rejects short ticket titles', () => {
  assert.match(validateTicketInput({ ...validTicket, title: 'No' }).error, /Title/);
});

test('rejects invalid ticket categories', () => {
  assert.match(validateTicketInput({ ...validTicket, category: 'Database' }).error, /Category/);
});

test('rejects out-of-range impact', () => {
  assert.match(validateTicketInput({ ...validTicket, impact: 6 }).error, /Impact/);
  assert.match(validateTicketInput({ ...validTicket, impact: 2.5 }).error, /Impact/);
});

test('rejects invalid affected-user counts', () => {
  assert.match(validateTicketInput({ ...validTicket, affectedUsers: 0 }).error, /Affected users/);
  assert.match(validateTicketInput({ ...validTicket, affectedUsers: 1.5 }).error, /Affected users/);
});

test('accepts matching JPG and PNG upload types', () => {
  for (const [filename, mimetype] of [
    ['photo.jpg', 'image/jpeg'],
    ['photo.jpeg', 'image/jpeg'],
    ['photo.png', 'image/png'],
    ['file.pdf', 'application/pdf']
  ]) {
    upload.checkFileType({ originalname: filename, mimetype }, (error, accepted) => {
      assert.equal(error, null);
      assert.equal(accepted, true);
    });
  }
});

test('rejects unsupported upload extensions', () => {
  upload.checkFileType({ originalname: 'malware.exe', mimetype: 'application/octet-stream' }, error => {
    assert.ok(error instanceof Error);
  });
});

test('rejects mismatched upload MIME types', () => {
  upload.checkFileType({ originalname: 'photo.png', mimetype: 'application/pdf' }, error => {
    assert.ok(error instanceof Error);
  });
});
