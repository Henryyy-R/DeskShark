const test = require('node:test');
const assert = require('node:assert/strict');
const Notification = require('../models/Notification');
const { createNotification } = require('../utils/notificationHelper');

test('deduplicated notification performs an upsert with a stable key', async () => {
  const original = Notification.findOneAndUpdate;
  let receivedFilter;
  let receivedUpdate;
  let receivedOptions;

  Notification.findOneAndUpdate = async (filter, update, options) => {
    receivedFilter = filter;
    receivedUpdate = update;
    receivedOptions = options;
  };

  try {
    await createNotification({
      recipientId: 'user_1',
      ticketId: 'ticket_1',
      type: 'SLA_Breach',
      message: 'Resolution breach',
      dedupeKey: 'sla-resolution:ticket_1'
    });
  } finally {
    Notification.findOneAndUpdate = original;
  }

  assert.equal(receivedFilter.dedupeKey, 'sla-resolution:ticket_1');
  assert.equal(receivedUpdate.$setOnInsert.dedupeKey, 'sla-resolution:ticket_1');
  assert.equal(receivedOptions.upsert, true);
});
