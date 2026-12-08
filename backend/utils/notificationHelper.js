const Notification = require('../models/Notification');

/**
 * Internal utility to create a notification.
 * Called by ticket controller and cron job — not an HTTP handler.
 */
const createNotification = async ({ recipientId, ticketId, type, message, dedupeKey }) => {
  const notification = {
    recipientId,
    ticketId,
    type,
    message,
    isRead: false
  };

  try {
    if (dedupeKey) {
      await Notification.findOneAndUpdate(
        { dedupeKey },
        { $setOnInsert: { ...notification, dedupeKey } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      return;
    }

    await new Notification(notification).save();
  } catch (error) {
    console.error(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      event: 'notification_persist_failed',
      type,
      ticketId: ticketId ? String(ticketId) : undefined,
      error: error.message
    }));
    throw error;
  }
};

module.exports = { createNotification };
