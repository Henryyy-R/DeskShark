const test = require('node:test');
const assert = require('node:assert/strict');
const { escapeCsvCell } = require('../utils/csv');
const { canAccessTicket } = require('../utils/ticketAccess');
const { buildTicketTransitionFields } = require('../utils/ticketLifecycle');
const { hasValidFileSignature } = require('../utils/uploadValidation');
const { getAllowedOrigins, isAllowedOrigin } = require('../utils/securityPolicy');
const { isHealthCheckAuthorized } = require('../utils/healthCheckAuth');
const { isMonitorHealthy, MONITOR_MAX_AGE_MS } = require('../utils/monitorHealth');
const { userKey } = require('../middleware/apiRateLimit');
const express = require('express');
const { createUserRateLimiter } = require('../middleware/apiRateLimit');

test('CSV cells neutralize spreadsheet formulas and preserve CSV escaping', () => {
  for (const prefix of ['=', '+', '-', '@', '\t=']) {
    assert.ok(escapeCsvCell(`${prefix}1+1`).startsWith("'"));
  }
  assert.equal(escapeCsvCell('a,"b"\nc'), '"a,""b""\nc"');
  assert.equal(escapeCsvCell(-12), '-12');
});

test('CSV formula neutralization is applied before CSV quoting', () => {
  assert.equal(escapeCsvCell('=SUM(1,2)'), '"\'=SUM(1,2)"');
});

test('ticket access rules authorize only requester, assigned technician, or admin', () => {
  const ticket = { requesterId: 'emp-1', assignedTechnicianId: 'tech-id-1' };
  assert.equal(canAccessTicket({ role: 'employee', userId: 'emp-1' }, ticket), true);
  assert.equal(canAccessTicket({ role: 'employee', userId: 'emp-2' }, ticket), false);
  assert.equal(canAccessTicket({ role: 'technician', technicianId: 'tech-id-1' }, ticket), true);
  assert.equal(canAccessTicket({ role: 'technician', technicianId: 'tech-id-2' }, ticket), false);
  assert.equal(canAccessTicket({ role: 'admin' }, ticket), true);
});

test('file signature validation rejects MIME-spoofed and truncated uploads', () => {
  assert.equal(hasValidFileSignature(Buffer.from([0xff, 0xd8, 0xff, 0x00]), 'image/jpeg'), true);
  assert.equal(hasValidFileSignature(Buffer.from([0xff, 0xd8, 0xff]), 'image/png'), false);
  assert.equal(hasValidFileSignature(Buffer.from('%PDF-1.7'), 'application/pdf'), true);
  assert.equal(hasValidFileSignature(Buffer.from('%PD'), 'application/pdf'), false);
  assert.equal(
    hasValidFileSignature(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png'),
    true
  );
});

test('terminal ticket transition fields include resolution and response timestamps', () => {
  const now = new Date('2026-12-07T08:00:00Z');
  const ticket = {
    respondedAt: null,
    resolutionNote: '',
    slaResponseDue: new Date('2026-12-07T07:00:00Z')
  };
  const fields = buildTicketTransitionFields(ticket, 'Closed', now);
  assert.equal(fields.status, 'Closed');
  assert.equal(fields.resolvedAt, now);
  assert.equal(fields.respondedAt, now);
  assert.equal(fields.slaResponseBreached, true);
  assert.equal(fields.resolutionNote, 'Ticket closed.');
});

test('allowed origins reject unexpected browser origins', () => {
  const origins = getAllowedOrigins('https://staging.example.test, https://prod.example.test ');
  assert.equal(isAllowedOrigin('https://staging.example.test', origins), true);
  assert.equal(isAllowedOrigin('https://attacker.example.test', origins), false);
  assert.equal(isAllowedOrigin(undefined, origins), true);
});

test('health check authorization requires a matching configured token', () => {
  assert.equal(isHealthCheckAuthorized('secret-token', 'secret-token'), true);
  assert.equal(isHealthCheckAuthorized('wrong-token', 'secret-token'), false);
  assert.equal(isHealthCheckAuthorized('secret-token', ''), false);
  assert.equal(isHealthCheckAuthorized(undefined, 'secret-token'), false);
  assert.equal(isHealthCheckAuthorized('short', 'longer-token'), false);
});

test('rate-limit key is the authenticated Clerk user ID', () => {
  assert.equal(userKey({ auth: () => ({ userId: 'user_123' }) }), 'user_123');
});

test('rate limiter isolates users and rejects requests over the configured limit', async (t) => {
  const app = express();
  app.use((req, res, next) => {
    req.auth = () => ({ userId: req.get('x-test-user') });
    next();
  });
  app.use(createUserRateLimiter({
    windowMs: 60_000,
    limit: 2,
    message: 'limited'
  }));
  app.get('/', (req, res) => res.status(200).send('ok'));

  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const request = (userId) => fetch(url, { headers: { 'x-test-user': userId } });

  assert.equal((await request('user-a')).status, 200);
  assert.equal((await request('user-a')).status, 200);
  assert.equal((await request('user-a')).status, 429);
  assert.equal((await request('user-b')).status, 200);
});

test('SLA monitor health detects missing, stale, and failed sweeps', () => {
  const now = Date.now();
  assert.equal(isMonitorHealthy(null, 0, now), false);
  assert.equal(isMonitorHealthy(new Date(now - MONITOR_MAX_AGE_MS - 1), 0, now), false);
  assert.equal(isMonitorHealthy(new Date(now - 1000), 1, now), false);
  assert.equal(isMonitorHealthy(new Date(now - 1000), 0, now), true);
});
