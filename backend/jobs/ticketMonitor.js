const cron = require('node-cron');
const Ticket = require('../models/Ticket');
const User = require('../models/User');
const { detectSLABreach } = require('../utils/slaBreachDetector');
const { checkEscalationThreshold } = require('../utils/escalationCalculator');
const { createNotification } = require('../utils/notificationHelper');
const { isMonitorHealthy } = require('../utils/monitorHealth');

const health = {
  lastRunAt: null,
  lastSuccessfulRunAt: null,
  failedTickets: 0,
  lastProcessedTickets: 0,
  lastUpdatedTickets: 0
};

const log = (level, event, details = {}) => {
  console[level](JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details }));
};

const getTicketMonitorHealth = (now = Date.now()) => ({
  ...health,
  healthy: isMonitorHealthy(health.lastSuccessfulRunAt, health.failedTickets, now)
});

const findAssignedTechnicianUser = (ticket) => {
  const email = ticket.assignedTechnicianId?.email;
  if (typeof email !== 'string' || !email.trim()) return null;

  const escapedEmail = email.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return User.findOne({
    email: new RegExp(`^${escapedEmail}$`, 'i'),
    role: 'technician'
  }).select('clerkId').lean();
};

const runTicketSweep = async () => {
  const startedAt = Date.now();
  let processedTickets = 0;
  let updatedTickets = 0;
  let failedTickets = 0;

  log('info', 'sla_sweep_started');

  try {
    const openTickets = await Ticket.find({
      resolvedAt: null,
      status: { $nin: ['Resolved', 'Closed'] }
    }).populate('assignedTechnicianId');
    const now = new Date();

    for (const ticket of openTickets) {
      processedTickets++;
      try {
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
            updatedTickets++;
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
            updatedTickets++;
          }
        }

        if (!ticket.slaResolutionBreached &&
          checkEscalationThreshold(ticket, now) &&
          ticket.status !== 'Escalated') {
          const technicianUser = await findAssignedTechnicianUser(ticket);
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
            if (technicianUser?.clerkId) {
              await createNotification({
                recipientId: technicianUser.clerkId,
                ticketId: ticket._id,
                type: 'Escalation',
                message: `Ticket "${ticket.title}" (${ticket.ticketNumber}) has been escalated and requires your attention.`,
                dedupeKey: `sla-escalation:${ticket._id}:technician:${technicianUser.clerkId}`
              });
            } else if (ticket.assignedTechnicianId) {
              log('warn', 'sla_escalation_technician_user_not_found', {
                ticketNumber: ticket.ticketNumber,
                technicianProfileId: String(
                  ticket.assignedTechnicianId._id || ticket.assignedTechnicianId
                )
              });
            }
            updatedTickets++;
          }
        }
      } catch (error) {
        failedTickets++;
        log('error', 'sla_ticket_processing_failed', {
          ticketNumber: ticket.ticketNumber,
          error: error.message
        });
      }
    }

    const finishedAt = new Date();
    health.lastRunAt = finishedAt.toISOString();
    health.failedTickets = failedTickets;
    health.lastProcessedTickets = processedTickets;
    health.lastUpdatedTickets = updatedTickets;
    if (failedTickets === 0) health.lastSuccessfulRunAt = health.lastRunAt;

    log(failedTickets === 0 ? 'info' : 'error', 'sla_sweep_completed', {
      processedTickets,
      updatedTickets,
      failedTickets,
      durationMs: Date.now() - startedAt
    });
  } catch (error) {
    health.lastRunAt = new Date().toISOString();
    health.failedTickets = 1;
    health.lastProcessedTickets = processedTickets;
    health.lastUpdatedTickets = updatedTickets;
    log('error', 'sla_sweep_failed', {
      processedTickets,
      updatedTickets,
      failedTickets: 1,
      durationMs: Date.now() - startedAt,
      error: error.message
    });
  }
};

const startTicketMonitor = () => {
  cron.schedule('*/5 * * * *', runTicketSweep);
  runTicketSweep();
};

module.exports = { startTicketMonitor, runTicketSweep, getTicketMonitorHealth };