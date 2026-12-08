const ALLOWED_TRANSITIONS = {
  Open: ['Assigned', 'In Progress', 'Escalated', 'Resolved', 'Closed'],
  Assigned: ['In Progress', 'Escalated', 'Resolved', 'Closed'],
  'In Progress': ['Escalated', 'Resolved', 'Closed'],
  Escalated: ['Assigned', 'In Progress', 'Resolved', 'Closed'],
  Resolved: [],
  Closed: []
};

const canTransitionTicket = (fromStatus, toStatus) =>
  Boolean(ALLOWED_TRANSITIONS[fromStatus]?.includes(toStatus));

const buildTicketTransitionFields = (ticket, toStatus, now = new Date(), resolutionNote) => {
  const fields = { status: toStatus };

  if (toStatus === 'In Progress' && !ticket.respondedAt) {
    fields.respondedAt = now;
    if (now > ticket.slaResponseDue) fields.slaResponseBreached = true;
  }

  if (toStatus === 'Resolved' || toStatus === 'Closed') {
    fields.resolvedAt = now;
    if (!ticket.respondedAt) {
      fields.respondedAt = now;
      if (now > ticket.slaResponseDue) fields.slaResponseBreached = true;
    }
  }

  if (toStatus === 'Resolved') fields.resolutionNote = resolutionNote;
  if (toStatus === 'Closed' && !ticket.resolutionNote) {
    fields.resolutionNote = 'Ticket closed.';
  }

  return fields;
};

const transitionTicketAtomically = (Ticket, ticket, toStatus, now = new Date(), resolutionNote) =>
  Ticket.findOneAndUpdate(
    { _id: ticket._id, status: ticket.status, resolvedAt: null },
    { $set: buildTicketTransitionFields(ticket, toStatus, now, resolutionNote) },
    { new: true, runValidators: true }
  );

module.exports = {
  ALLOWED_TRANSITIONS,
  canTransitionTicket,
  buildTicketTransitionFields,
  transitionTicketAtomically
};
