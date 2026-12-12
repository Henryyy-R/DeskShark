const test = require('node:test');
const assert = require('node:assert/strict');
const Ticket = require('../models/Ticket');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { runTicketSweep } = require('../jobs/ticketMonitor');

const createTicket = () => {
  const now = Date.now();
  return {
    _id: 'ticket-1',
    ticketNumber: 'TKT-1',
    title: 'Network issue',
    status: 'In Progress',
    resolvedAt: null,
    requesterId: 'user_requester',
    assignedTechnicianId: { _id: 'technician-1', email: 'tech@example.com' },
    createdAt: new Date(now - 10 * 60 * 60 * 1000),
    slaResponseDue: new Date(now + 60 * 60 * 1000),
    slaResolutionDue: new Date(now + 2 * 60 * 60 * 1000),
    slaResponseBreached: false,
    slaResolutionBreached: false
  };
};

const stubMonitorModels = (t, ticket, technicianUser) => {
  const originals = {
    ticketFind: Ticket.find,
    ticketFindOneAndUpdate: Ticket.findOneAndUpdate,
    userFindOne: User.findOne,
    notificationFindOneAndUpdate: Notification.findOneAndUpdate,
    consoleInfo: console.info,
    consoleWarn: console.warn,
    consoleError: console.error
  };
  const notifications = [];
  const warnings = [];
  let userQuery;

  Ticket.find = () => ({ populate: async () => [ticket] });
  Ticket.findOneAndUpdate = async (filter, update) =>
    update.$set.status === 'Escalated' ? { _id: filter._id } : null;
  User.findOne = (filter) => {
    userQuery = filter;
    return {
      select() { return this; },
      lean: async () => technicianUser
    };
  };
  Notification.findOneAndUpdate = async (filter, update) => {
    notifications.push(update.$setOnInsert);
    return update.$setOnInsert;
  };
  console.info = () => {};
  console.warn = (message) => warnings.push(message);
  console.error = () => {};

  t.after(() => {
    Ticket.find = originals.ticketFind;
    Ticket.findOneAndUpdate = originals.ticketFindOneAndUpdate;
    User.findOne = originals.userFindOne;
    Notification.findOneAndUpdate = originals.notificationFindOneAndUpdate;
    console.info = originals.consoleInfo;
    console.warn = originals.consoleWarn;
    console.error = originals.consoleError;
  });

  return { notifications, warnings, getUserQuery: () => userQuery };
};

test('SLA escalation notifies both the requester and assigned technician', async (t) => {
  const ticket = createTicket();
  const { notifications, getUserQuery } = stubMonitorModels(t, ticket, {
    clerkId: 'user_technician'
  });

  await runTicketSweep();

  assert.equal(getUserQuery().role, 'technician');
  assert.equal(getUserQuery().email.test('TECH@example.com'), true);
  assert.deepEqual(
    notifications.map(notification => notification.recipientId),
    ['user_requester', 'user_technician']
  );
  assert.equal(notifications[0].type, 'SLA_Warning');
  assert.equal(notifications[1].type, 'Escalation');
  assert.notEqual(notifications[0].dedupeKey, notifications[1].dedupeKey);
});

test('SLA escalation proceeds and logs a warning if the technician user is not linked', async (t) => {
  const ticket = createTicket();
  const { notifications, warnings } = stubMonitorModels(t, ticket, null);

  await runTicketSweep();

  assert.deepEqual(
    notifications.map(notification => notification.recipientId),
    ['user_requester']
  );
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /sla_escalation_technician_user_not_found/);
});
