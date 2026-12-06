const Ticket = require('../models/Ticket');
const Technician = require('../models/Technician');
const { calculatePerformanceScore, normalizeResolvedCount } = require('./performanceCalculator');

const recalculateTechnicianPerformance = async (technicianId) => {
  if (!technicianId) return null;

  const technician = await Technician.findById(technicianId);
  if (!technician) return null;

  const terminalStatuses = ['Resolved', 'Closed'];
  const [resolvedCount, totalTickets, compliantTickets] = await Promise.all([
    Ticket.countDocuments({ assignedTechnicianId: technicianId, status: 'Resolved' }),
    Ticket.countDocuments({ assignedTechnicianId: technicianId, status: { $in: terminalStatuses } }),
    Ticket.countDocuments({
      assignedTechnicianId: technicianId,
      status: { $in: terminalStatuses },
      slaResolutionBreached: false
    })
  ]);

  const slaCompliancePercent = totalTickets > 0
    ? (compliantTickets / totalTickets) * 100
    : 100;

  technician.performanceScore = calculatePerformanceScore(
    normalizeResolvedCount(resolvedCount),
    technician.averageCustomerRating || 4,
    slaCompliancePercent
  );
  await technician.save();
  return technician;
};

const releaseTechnicianWorkload = async (technicianId) => {
  if (!technicianId) return null;
  return Technician.findOneAndUpdate(
    { _id: technicianId, activeTickets: { $gt: 0 } },
    { $inc: { activeTickets: -1 } },
    { new: true }
  );
};

module.exports = { recalculateTechnicianPerformance, releaseTechnicianWorkload };
