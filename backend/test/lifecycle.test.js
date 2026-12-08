const test = require('node:test');
const assert = require('node:assert/strict');
const {
  canTransitionTicket,
  ALLOWED_TRANSITIONS,
  transitionTicketAtomically
} = require('../utils/ticketLifecycle');

test('allows the normal Open to Resolved lifecycle', () => {
  assert.equal(canTransitionTicket('Open', 'Assigned'), true);
  assert.equal(canTransitionTicket('Assigned', 'In Progress'), true);
  assert.equal(canTransitionTicket('In Progress', 'Resolved'), true);
});

test('allows escalated tickets to resume work or close', () => {
  assert.equal(canTransitionTicket('Escalated', 'In Progress'), true);
  assert.equal(canTransitionTicket('Escalated', 'Closed'), true);
});

test('blocks terminal state transitions', () => {
  assert.equal(canTransitionTicket('Resolved', 'Closed'), false);
  assert.equal(canTransitionTicket('Resolved', 'In Progress'), false);
  assert.equal(canTransitionTicket('Closed', 'Assigned'), false);
});

test('blocks reopening or moving progress backward', () => {
  assert.equal(canTransitionTicket('In Progress', 'Assigned'), false);
  assert.equal(canTransitionTicket('Closed', 'Resolved'), false);
});

test('exports no transition from unknown status', () => {
  assert.equal(canTransitionTicket('Unknown', 'Open'), false);
  assert.equal(ALLOWED_TRANSITIONS.Resolved.length, 0);
});

test('ticket transition uses compare-and-set on the previously read state', async () => {
  const ticket = { _id: 'ticket-1', status: 'Assigned' };
  let filter;
  const model = {
    findOneAndUpdate: async (query) => {
      filter = query;
      return null;
    }
  };
  await transitionTicketAtomically(model, ticket, 'In Progress');
  assert.deepEqual(filter, {
    _id: 'ticket-1',
    status: 'Assigned',
    resolvedAt: null
  });
});
