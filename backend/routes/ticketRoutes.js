const express = require('express');
const router = express.Router();

const {
  createTicket,
  resolveTicket,
  getTickets,
  getAllTickets,
  getTicketById,
  updateTicketStatus
} = require('../controllers/ticketController');

const { addComment, getTicketComments } = require('../controllers/commentController');
const { ticketWriteRateLimiter } = require('../middleware/apiRateLimit');

// Employee: their own tickets
router.get('/', getTickets);
router.post('/', ticketWriteRateLimiter, createTicket);

// Technician/Admin: all tickets
router.get('/all', getAllTickets);

// Single ticket
router.get('/:id', getTicketById);

// Actions
router.put('/:id/resolve', ticketWriteRateLimiter, resolveTicket);
router.put('/:id/status', ticketWriteRateLimiter, updateTicketStatus);

// Comments
router.post('/:id/comments', ticketWriteRateLimiter, addComment);
router.get('/:id/comments', getTicketComments);

module.exports = router;
