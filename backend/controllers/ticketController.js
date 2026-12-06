const { getAuth } = require('@clerk/express');
const Ticket = require('../models/Ticket');
const Technician = require('../models/Technician');
const { calculatePriority } = require('../utils/priorityCalculator');
const { getSLADates } = require('../utils/slaCalculator');
const { rankTechnicians } = require('../utils/assignmentEngine');
const { createNotification } = require('../utils/notificationHelper');
const { getRequester, canAccessTicket, canWorkOnTicket } = require('../utils/ticketAccess');
const { canTransitionTicket } = require('../utils/ticketLifecycle');
const { recalculateTechnicianPerformance, releaseTechnicianWorkload } = require('../utils/technicianPerformance');
const crypto = require('crypto');

const VALID_CATEGORIES = ['Hardware', 'Software', 'Network', 'Access'];

const validateTicketInput = ({ title, description, category, impact, urgency, affectedUsers }) => {
  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  const cleanDescription = typeof description === 'string' ? description.trim() : '';
  const cleanCategory = typeof category === 'string' ? category.trim() : '';
  const numericImpact = Number(impact);
  const numericUrgency = Number(urgency);
  const numericAffectedUsers = Number(affectedUsers);

  if (cleanTitle.length < 3 || cleanTitle.length > 120) {
    return { error: 'Title must be between 3 and 120 characters.' };
  }
  if (cleanDescription.length < 10 || cleanDescription.length > 5000) {
    return { error: 'Description must be between 10 and 5000 characters.' };
  }
  if (!VALID_CATEGORIES.includes(cleanCategory)) {
    return { error: 'Category must be Hardware, Software, Network, or Access.' };
  }
  if (!Number.isInteger(numericImpact) || numericImpact < 1 || numericImpact > 5) {
    return { error: 'Impact must be a whole number from 1 to 5.' };
  }
  if (!Number.isInteger(numericUrgency) || numericUrgency < 1 || numericUrgency > 5) {
    return { error: 'Urgency must be a whole number from 1 to 5.' };
  }
  if (!Number.isInteger(numericAffectedUsers) || numericAffectedUsers < 1 || numericAffectedUsers > 100000) {
    return { error: 'Affected users must be a whole number from 1 to 100000.' };
  }

  return {
    value: {
      title: cleanTitle,
      description: cleanDescription,
      category: cleanCategory,
      impact: numericImpact,
      urgency: numericUrgency,
      affectedUsers: numericAffectedUsers
    }
  };
};

// ==========================================
// CREATE TICKET
// ==========================================
const createTicket = async (req, res) => {
  try {
    const auth = getAuth(req);
    if (!auth.userId) return res.status(401).json({ message: 'Unauthorized request' });

    const validation = validateTicketInput(req.body);
    if (validation.error) return res.status(400).json({ message: validation.error });
    const { title, description, category, impact, urgency, affectedUsers } = validation.value;

    const { level, score } = calculatePriority(impact, urgency, affectedUsers);
    const { responseDue, resolutionDue } = await getSLADates(level);

    const availableTechnicians = await Technician.find().lean();
    const rankedCandidates = rankTechnicians(category, availableTechnicians);

    let assignedTechnicianId = null;

    for (const candidate of rankedCandidates) {
      const claimedTechnician = await Technician.findOneAndUpdate(
        {
          _id: candidate._id,
          skills: category,
          maximumCapacity: { $gt: 0 },
          $expr: { $lt: ['$activeTickets', '$maximumCapacity'] }
        },
        { $inc: { activeTickets: 1 } },
        { new: true }
      );

      if (claimedTechnician) {
        assignedTechnicianId = claimedTechnician._id;
        break;
      }
    }

    const generateTicketNumber = `TKT-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const newTicket = new Ticket({
      title,
      description,
      category,
      impact,
      urgency,
      priority: level,
      priorityScore: score,
      affectedUsers,
      assignedTechnicianId,
      ticketNumber: generateTicketNumber,
      requesterId: auth.userId,
      slaResponseDue: responseDue,
      slaResolutionDue: resolutionDue,
      status: assignedTechnicianId ? 'Assigned' : 'Open'
    });

    let savedTicket;
    try {
      savedTicket = await newTicket.save();
    } catch (saveError) {
      if (assignedTechnicianId) {
        await releaseTechnicianWorkload(assignedTechnicianId);
      }
      throw saveError;
    }

    // Notify employee their ticket was submitted
    await createNotification({
      recipientId: auth.userId,
      ticketId: savedTicket._id,
      type: 'Assignment',
      message: `Your ticket "${savedTicket.title}" (${savedTicket.ticketNumber}) has been submitted and ${assignedTechnicianId ? 'assigned to a technician.' : 'is pending assignment.'}`
    });

    res.status(201).json(savedTicket);
  } catch (error) {
    res.status(500).json({ message: 'Failed to create ticket', error: error.message });
  }
};

// ==========================================
// RESOLVE TICKET
// ==========================================
const resolveTicket = async (req, res) => {
  try {
    const ticketId = req.params.id;
    const resolutionNote = typeof req.body.resolutionNote === 'string'
      ? req.body.resolutionNote.trim()
      : '';

    const ticket = await Ticket.findById(ticketId);
    const who = await getRequester(req);
    // A ticket the requester may not see is reported as not found, so its existence is not revealed.
    if (!ticket || !canAccessTicket(who, ticket)) return res.status(404).json({ message: 'Ticket not found' });
    if (!canWorkOnTicket(who, ticket)) return res.status(403).json({ message: 'Access Denied: Only the assigned technician or an admin can resolve a ticket.' });
    if (ticket.status === 'Resolved') return res.status(400).json({ message: 'Ticket is already resolved.' });
    if (ticket.status === 'Closed') return res.status(400).json({ message: 'Cannot resolve a closed ticket.' });
    if (!canTransitionTicket(ticket.status, 'Resolved')) {
      return res.status(400).json({ message: `Cannot resolve a ticket in ${ticket.status} status.` });
    }
    if (!resolutionNote || resolutionNote.length > 5000) {
      return res.status(400).json({ message: 'A resolution note is required and must be 5000 characters or fewer.' });
    }

    ticket.status = 'Resolved';
    ticket.resolvedAt = new Date();

    // A ticket resolved without ever being moved to In Progress still counts as responded to,
    // at the moment it was resolved.
    if (!ticket.respondedAt) {
      ticket.respondedAt = ticket.resolvedAt;
      if (ticket.respondedAt > ticket.slaResponseDue) {
        ticket.slaResponseBreached = true;
      }
    }

    ticket.resolutionNote = resolutionNote;
    await ticket.save();

    // Notify employee ticket is resolved
    await createNotification({
      recipientId: ticket.requesterId,
      ticketId: ticket._id,
      type: 'Resolution',
      message: `Your ticket "${ticket.title}" (${ticket.ticketNumber}) has been resolved.${resolutionNote ? ' Note: ' + resolutionNote : ''}`
    });

    await releaseTechnicianWorkload(ticket.assignedTechnicianId);
    await recalculateTechnicianPerformance(ticket.assignedTechnicianId);

    res.status(200).json({ message: 'Ticket successfully resolved.', ticket });
  } catch (error) {
    res.status(500).json({ message: 'Server error while resolving ticket.', error: error.message });
  }
};

// ==========================================
// GET TICKETS (Employee - own only)
// ==========================================
const getTickets = async (req, res) => {
  try {
    const auth = getAuth(req);
    if (!auth.userId) return res.status(401).json({ message: 'Unauthorized request' });

    const tickets = await Ticket.find({ requesterId: auth.userId })
      .populate('assignedTechnicianId', 'name email')
      .sort({ createdAt: -1 });

    res.status(200).json(tickets);
  } catch (error) {
    res.status(500).json({ message: 'Server error while fetching tickets.', error: error.message });
  }
};

// ==========================================
// GET ALL TICKETS (Technician/Admin only)
// ==========================================
const getAllTickets = async (req, res) => {
  try {
    const auth = getAuth(req);
    const userRole = auth.sessionClaims?.metadata?.role;

    if (!userRole || !['technician', 'admin'].includes(userRole)) {
      return res.status(403).json({ message: 'Access Denied: Insufficient permissions.' });
    }

    let query = {};

    if (userRole === 'technician') {
      const username = auth.sessionClaims?.username;
      const technician = await Technician.findOne({ name: username });
      if (!technician) {
        return res.status(404).json({ message: `Technician profile not found for username: ${username}` });
      }
      query = { assignedTechnicianId: technician._id };
    }

    const tickets = await Ticket.find(query)
      .populate('assignedTechnicianId', 'name email')
      .sort({ createdAt: -1 });

    res.status(200).json(tickets);
  } catch (error) {
    res.status(500).json({ message: 'Server error while fetching all tickets.', error: error.message });
  }
};

// ==========================================
// GET SINGLE TICKET BY ID
// ==========================================
const getTicketById = async (req, res) => {
  try {
    const ticket = await Ticket.findById(req.params.id)
      .populate('assignedTechnicianId', 'name email');

    // A ticket the requester may not see is reported as not found, so its existence is not revealed.
    const who = await getRequester(req);
    if (!ticket || !canAccessTicket(who, ticket)) return res.status(404).json({ message: 'Ticket not found' });
    res.status(200).json(ticket);
  } catch (error) {
    res.status(500).json({ message: 'Server error while fetching ticket.', error: error.message });
  }
};

// ==========================================
// UPDATE TICKET STATUS
// ==========================================
const updateTicketStatus = async (req, res) => {
  try {
    const { status } = req.body;
    const validStatuses = ['Assigned', 'In Progress', 'Closed'];

    if (!validStatuses.includes(status)) {
      return res.status(400).json({ message: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
    }

    const ticket = await Ticket.findById(req.params.id);
    const who = await getRequester(req);
    if (!ticket || !canAccessTicket(who, ticket)) return res.status(404).json({ message: 'Ticket not found' });
    if (!canWorkOnTicket(who, ticket)) return res.status(403).json({ message: 'Access Denied: Only the assigned technician or an admin can update a ticket.' });
    if (!canTransitionTicket(ticket.status, status)) {
      return res.status(400).json({ message: `Cannot change ticket status from ${ticket.status} to ${status}.` });
    }

    if (status === 'In Progress' && !ticket.respondedAt) {
      ticket.respondedAt = new Date();
      if (ticket.respondedAt > ticket.slaResponseDue) {
        ticket.slaResponseBreached = true;
      }
    }

    if (status === 'Closed') {
      ticket.resolvedAt = ticket.resolvedAt || new Date();
      if (!ticket.respondedAt) {
        ticket.respondedAt = ticket.resolvedAt;
        if (ticket.respondedAt > ticket.slaResponseDue) {
          ticket.slaResponseBreached = true;
        }
      }
      if (!ticket.resolutionNote) {
        ticket.resolutionNote = 'Ticket closed.';
      }
    }

    ticket.status = status;
    await ticket.save();

    if (status === 'Closed') {
      await releaseTechnicianWorkload(ticket.assignedTechnicianId);
      await recalculateTechnicianPerformance(ticket.assignedTechnicianId);
    }

    // Notify employee of status change
    await createNotification({
      recipientId: ticket.requesterId,
      ticketId: ticket._id,
      type: 'StatusUpdate',
      message: `Your ticket "${ticket.title}" (${ticket.ticketNumber}) status has been updated to: ${status}.`
    });

    res.status(200).json({ message: 'Ticket status updated.', ticket });
  } catch (error) {
    res.status(500).json({ message: 'Server error while updating status.', error: error.message });
  }
};

module.exports = {
  createTicket,
  resolveTicket,
  getTickets,
  getAllTickets,
  getTicketById,
  updateTicketStatus,
  validateTicketInput
};