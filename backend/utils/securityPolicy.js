const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:5000',
  'http://127.0.0.1:5000',
  'https://staging.desksharkproject.me',
  'https://app.desksharkproject.me'
];

const getAllowedOrigins = (configuredOrigins) => {
  const origins = configuredOrigins
    ? configuredOrigins.split(',').map(origin => origin.trim()).filter(Boolean)
    : DEFAULT_ALLOWED_ORIGINS;
  return new Set(origins);
};

const isAllowedOrigin = (origin, allowedOrigins) =>
  !origin || allowedOrigins.has(origin);

module.exports = { DEFAULT_ALLOWED_ORIGINS, getAllowedOrigins, isAllowedOrigin };
