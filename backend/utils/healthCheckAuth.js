const { timingSafeEqual } = require('crypto');

const isHealthCheckAuthorized = (providedToken, expectedToken) => {
  if (typeof providedToken !== 'string' || typeof expectedToken !== 'string' || !expectedToken) {
    return false;
  }

  const provided = Buffer.from(providedToken);
  const expected = Buffer.from(expectedToken);
  return provided.length === expected.length && timingSafeEqual(provided, expected);
};

module.exports = { isHealthCheckAuthorized };
