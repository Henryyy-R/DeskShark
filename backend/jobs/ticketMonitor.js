const cron = require('node-cron');
const Ticket = require('../models/Ticket');
const Technician = require('../models/Technician');
const { detectSLABreach } = require('../utils/slaBreachDetector');
const { checkEscalationThreshold } = require('../utils/escalationCalculator');
const { createNotification } = require('../utils/notificationHelper');

const startTicketMonitor = () => {
  cron.schedule('*/5 * * * *', async () => {
    console.log('🔍 [Cron] Running background ticket sweep...');

    try {
      // Resolved and closed tickets are finished work, so they are not swept.
      const openTickets = await Ticket.find({
        resolvedAt: null,
        status: { $nin: ['Resolved', 'Closed'] }
      }).populate('assignedTechnicianId');

      if (openTickets.length === 0) {
        console.log('✅ [Cron] No open tickets to process.');
        return;
      }

      const now = new Date();
      let updatedCount = 0;

      for (const ticket of openTickets) {
        // One failing ticket must not stop the sweep for the tickets after it.
        try {
          // --- Algorithm 7.3: SLA Breach Detection ---
          const { isResponseBreached, isResolutionBreached } = detectSLABreach(ticket, now);

          if (isResponseBreached && !ticket.slaResponseBreached) {
            const claimed = await Ticket.findOneAndUpdate(
              { _id: ticket._id, slaResponseBreached: false, resolvedAt: null },
              { $set: { slaResponseBreached: true } },
              { new: true }
            );
            if (claimed) {
              await createNotification({
                recipientId: ticket.requesterId,
                ticketId: ticket._id,
                type: 'SLA_Breach',
                message: `Response SLA breached for ticket "${ticket.title}". Our team is working to resolve this.`,
                dedupeKey: `sla-response:${ticket._id}`
              });
              updatedCount++;
            }
          }

          if (isResolutionBreached && !ticket.slaResolutionBreached) {
            const claimed = await Ticket.findOneAndUpdate(
              { _id: ticket._id, slaResolutionBreached: false, resolvedAt: null },
              { $set: { slaResolutionBreached: true } },
              { new: true }
            );
            if (claimed) {
              await createNotification({
                recipientId: ticket.requesterId,
                ticketId: ticket._id,
                type: 'SLA_Breach',
                message: `Resolution SLA breached for ticket "${ticket.title}".`,
                dedupeKey: `sla-resolution:${ticket._id}`
              });
              updatedCount++;
            }
          }

          // --- Algorithm 7.7: Automatic Escalation (Near Breach Warning) ---
          if (!ticket.slaResolutionBreached) {
            const isNearBreach = checkEscalationThreshold(ticket, now);

            if (isNearBreach && ticket.status !== 'Escalated') {
              const claimed = await Ticket.findOneAndUpdate(
                {
                  _id: ticket._id,
                  resolvedAt: null,
                  status: { $nin: ['Resolved', 'Closed', 'Escalated'] }
                },
                { $set: { status: 'Escalated' } },
                { new: true }
              );
              if (claimed) {
                await createNotification({
                  recipientId: ticket.requesterId,
                  ticketId: ticket._id,
                  type: 'SLA_Warning',
                  message: `Your ticket "${ticket.title}" is approaching its SLA deadline. A technician has been alerted.`,
                  dedupeKey: `sla-escalation:${ticket._id}`
                });
                updatedCount++;
              }
            }
          }
        } catch (ticketError) {
          console.error(`❌ [Cron] Failed to process ticket ${ticket.ticketNumber}:`, ticketError.message);
        }
      }

      console.log(`⏱️ [Cron] Sweep complete. Updated statuses for ${updatedCount} tickets.`);

    } catch (error) {
      console.error('❌ [Cron] Error during ticket sweep:', error);
    }
  });
};

module.exports = { startTicketMonitor };