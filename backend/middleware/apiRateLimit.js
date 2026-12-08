const rateLimit = require('express-rate-limit');

const userKey = (req) => {
  const userId = typeof req.auth === 'function' ? req.auth().userId : null;
  if (!userId) throw new Error('Authenticated user is required for API rate limiting.');
  return userId;
};

const createUserRateLimiter = ({ windowMs, limit, message }) => rateLimit({
  windowMs,
  limit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: userKey,
  message: { message }
});

const apiRateLimiter = createUserRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 600,
  message: 'Too many requests. Please try again later.'
});

const ticketWriteRateLimiter = createUserRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  message: 'Too many ticket changes. Please try again later.'
});

const uploadRateLimiter = createUserRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: 'Too many uploads. Please try again later.'
});

module.exports = {
  apiRateLimiter,
  ticketWriteRateLimiter,
  uploadRateLimiter,
  createUserRateLimiter,
  userKey
};
