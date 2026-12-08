require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const { startTicketMonitor, getTicketMonitorHealth } = require('./jobs/ticketMonitor');
const { clerkMiddleware, getAuth } = require('@clerk/express');
const { apiRateLimiter, uploadRateLimiter } = require('./middleware/apiRateLimit');
const { getAllowedOrigins, isAllowedOrigin } = require('./utils/securityPolicy');
const { isHealthCheckAuthorized } = require('./utils/healthCheckAuth');

const app = express();

const allowedOrigins = getAllowedOrigins(process.env.CORS_ALLOWED_ORIGINS);

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://cdn.jsdelivr.net', 'https://*.clerk.accounts.dev', 'https://*.clerk.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
      imgSrc: ["'self'", 'data:', 'https:'],
      connectSrc: ["'self'", 'https:', 'wss:'],
      workerSrc: ["'self'", 'blob:'],
      fontSrc: ["'self'", 'data:', 'https://cdn.jsdelivr.net'],
      frameSrc: ["'self'", 'https:'],
      formAction: ["'self'", 'https:'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"]
    }
  },
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  hsts: process.env.NODE_ENV === 'production'
    ? { maxAge: 15552000, includeSubDomains: true }
    : false
}));
app.use((req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});
app.use((req, res, next) => {
  const origin = req.get('Origin');
  if (!isAllowedOrigin(origin, allowedOrigins)) {
    return res.status(403).json({ message: 'Origin not allowed.' });
  }
  return cors({
    origin: origin || false,
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']
  })(req, res, next);
});
app.use(express.json());
app.use(clerkMiddleware());

// Config route
app.get('/api/config', (req, res) => {
  res.json({ clerkPublishableKey: process.env.CLERK_PUBLISHABLE_KEY });
});

// Auth guard middleware
const requireLogin = (req, res, next) => {
  const auth = getAuth(req);
  if (!auth.userId) {
    return res.status(401).json({ message: 'Access Denied: No Clerk Token Provided!' });
  }
  next();
};

// Pre-load routes
const userRoutes = require('./routes/userRoutes');
const ticketRoutes = require('./routes/ticketRoutes');
const reportRoutes = require('./routes/reportRoutes');
const technicianRoutes = require('./routes/technicianRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const uploadRoutes = require('./routes/uploadRoutes');
const adminRoutes = require('./routes/adminRoutes');
const slaRoutes = require('./routes/slaRoutes');

// Routes
app.use('/api/users', requireLogin, apiRateLimiter, userRoutes);
app.use('/api/tickets', requireLogin, apiRateLimiter, ticketRoutes);
app.use('/api/reports', requireLogin, apiRateLimiter, reportRoutes);
app.use('/api/technicians', requireLogin, apiRateLimiter, technicianRoutes);
app.use('/api/notifications', requireLogin, apiRateLimiter, notificationRoutes);
app.use('/api/uploads', requireLogin, apiRateLimiter, uploadRateLimiter, uploadRoutes);
app.use('/api/admin', requireLogin, apiRateLimiter, adminRoutes);
app.use('/api/sla', requireLogin, apiRateLimiter, slaRoutes);

app.use('/uploads', requireLogin, apiRateLimiter, uploadRoutes.fileRouter);

// Serve the frontend. The pages expect to live under /frontend/...
app.use('/frontend', express.static(path.join(__dirname, '..', 'frontend')));

// Send visitors at the root to the login page
app.get('/', (req, res) => res.redirect('/frontend/index.html'));

// Health check
app.get('/api/health', (req, res) => {
  if (!isHealthCheckAuthorized(req.get('X-Health-Check-Token'), process.env.HEALTH_CHECK_TOKEN)) {
    return res.status(401).json({ message: 'Unauthorized.' });
  }

  const databaseReady = mongoose.connection.readyState === 1;
  const monitor = getTicketMonitorHealth();
  const healthy = databaseReady && monitor.healthy;
  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'healthy' : 'degraded'
  });
});

// MongoDB + background jobs
const startServer = async () => {
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is required.');
    process.exit(1);
  }

  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to DeskShark MongoDB');
  } catch (error) {
    console.error('Failed to connect to DeskShark MongoDB:', error.message);
    process.exit(1);
  }

  startTicketMonitor();
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => {
    console.log(`🚀 Server initialized and running on port ${PORT}`);
  });
};

startServer();
