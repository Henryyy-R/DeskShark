const test = require('node:test');
const assert = require('node:assert/strict');
const { calculatePriority } = require('../utils/priorityCalculator');
const { calculateSLADates } = require('../utils/slaCalculator');
const { detectSLABreach } = require('../utils/slaBreachDetector');
const { checkEscalationThreshold } = require('../utils/escalationCalculator');

test('priority thresholds are evaluated correctly', () => {
  assert.equal(calculatePriority(1, 1, 1).level, 'Low');
  assert.equal(calculatePriority(3, 3, 2).level, 'Medium');
  assert.equal(calculatePriority(5, 5, 10).level, 'Critical');
});

test('critical SLA defaults are 15 minutes and 4 hours', () => {
  const now = Date.now();
  const dates = calculateSLADates('Critical');
  assert.ok(dates.responseDue.getTime() - now >= 14 * 60 * 1000);
  assert.ok(dates.responseDue.getTime() - now <= 16 * 60 * 1000);
  assert.ok(dates.resolutionDue.getTime() - now >= 239 * 60 * 1000);
});

test('breach detector catches passed response and resolution deadlines', () => {
  const ticket = {
    respondedAt: null,
    resolvedAt: null,
    slaResponseDue: new Date('2026-01-01T00:15:00Z'),
    slaResolutionDue: new Date('2026-01-01T04:00:00Z'),
    slaResponseBreached: false,
    slaResolutionBreached: false
  };
  const result = detectSLABreach(ticket, new Date('2026-01-01T05:00:00Z'));
  assert.equal(result.isResponseBreached, true);
  assert.equal(result.isResolutionBreached, true);
});

test('breach detector does not un-breach an existing flag', () => {
  const ticket = {
    respondedAt: new Date('2026-01-01T00:10:00Z'),
    resolvedAt: null,
    slaResponseDue: new Date('2026-01-01T00:15:00Z'),
    slaResolutionDue: new Date('2026-01-01T04:00:00Z'),
    slaResponseBreached: true,
    slaResolutionBreached: false
  };
  const result = detectSLABreach(ticket, new Date('2026-01-01T01:00:00Z'));
  assert.equal(result.isResponseBreached, true);
});

test('resolved tickets cannot cross escalation threshold', () => {
  const ticket = {
    createdAt: new Date('2026-01-01T00:00:00Z'),
    slaResolutionDue: new Date('2026-01-01T10:00:00Z'),
    resolvedAt: new Date('2026-01-01T02:00:00Z')
  };
  assert.equal(checkEscalationThreshold(ticket, new Date('2026-01-01T09:00:00Z')), false);
});

test('escalation threshold is crossed after 80 percent', () => {
  const ticket = {
    createdAt: new Date('2026-01-01T00:00:00Z'),
    slaResolutionDue: new Date('2026-01-01T10:00:00Z'),
    resolvedAt: null
  };
  assert.equal(checkEscalationThreshold(ticket, new Date('2026-01-01T07:59:59Z')), false);
  assert.equal(checkEscalationThreshold(ticket, new Date('2026-01-01T08:00:00Z')), true);
});
