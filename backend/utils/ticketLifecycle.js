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

module.exports = { ALLOWED_TRANSITIONS, canTransitionTicket };
