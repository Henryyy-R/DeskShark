/**
 * DeskShark Two-Stage Technician Assignment Pipeline.
 */
const rankTechnicians = (ticketCategory, availableTechnicians) => {
  if (!availableTechnicians || availableTechnicians.length === 0) return [];

  const eligibleCandidates = availableTechnicians.filter(tech => {
    const maximumCapacity = Number.isFinite(tech.maximumCapacity) ? tech.maximumCapacity : 10;
    const activeTickets = Number.isFinite(tech.activeTickets) ? tech.activeTickets : 0;
    return Array.isArray(tech.skills) &&
      tech.skills.includes(ticketCategory) &&
      maximumCapacity > 0 &&
      activeTickets < maximumCapacity;
  });

  const scoredCandidates = eligibleCandidates.map(tech => {
    const maximumCapacity = Number.isFinite(tech.maximumCapacity) ? tech.maximumCapacity : 10;
    const activeTickets = Number.isFinite(tech.activeTickets) ? tech.activeTickets : 0;
    const perfRating = (tech.performanceScore || 0) / 20;
    const workloadRatio = activeTickets / maximumCapacity;
    const assignmentScore = 50 - (activeTickets * 5) + (perfRating * 10);
    return { ...tech, assignmentScore, workloadRatio };
  });

  scoredCandidates.sort((a, b) => {
    if (b.assignmentScore !== a.assignmentScore) return b.assignmentScore - a.assignmentScore;
    return a.workloadRatio - b.workloadRatio;
  });

  return scoredCandidates;
};

const assignTechnician = (ticketCategory, availableTechnicians) => {
  const rankedCandidates = rankTechnicians(ticketCategory, availableTechnicians);
  if (rankedCandidates.length === 0) {
    return { technicianId: null, flag: 'Manual Admin Assignment' };
  }

  const winner = rankedCandidates[0];
  return {
    technicianId: winner._id,
    flag: 'Auto-Assigned',
    scoreCalculated: winner.assignmentScore
  };
};

module.exports = { assignTechnician, rankTechnicians };