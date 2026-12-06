const Notification = require('../models/Notification');

/**
 * Internal utility to create a notification.
 * Called by ticket controller and cron job — not an HTTP handler.
 */
const createNotification = async ({ recipientId, ticketId, type, message, dedupeKey }) => {
  try {
    const notification = {
      recipientId,
      ticketId,
      type,
      message,
      isRead: false
    };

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
    console.error('Failed to create notification:', error.message);
  }
};

module.exports = { createNotification };
