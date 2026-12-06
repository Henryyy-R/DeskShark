const test = require('node:test');
const assert = require('node:assert/strict');
const { assignTechnician, rankTechnicians } = require('../utils/assignmentEngine');

const technician = (id, skills, activeTickets, maximumCapacity, performanceScore = 100) => ({
  _id: id,
  name: id,
  skills,
  activeTickets,
  maximumCapacity,
  performanceScore
});

test('assigns the highest-ranked eligible technician', () => {
  const techs = [
    technician('busy', ['Network'], 1, 5, 100),
    technician('excellent', ['Network'], 0, 5, 100)
  ];
  const result = assignTechnician('Network', techs);
  assert.equal(result.technicianId, 'excellent');
  assert.equal(result.flag, 'Auto-Assigned');
});

test('excludes overloaded technicians', () => {
  const techs = [technician('full', ['Network'], 5, 5, 100)];
  assert.equal(assignTechnician('Network', techs).technicianId, null);
});

test('excludes technicians without the required skill', () => {
  const techs = [technician('hardware', ['Hardware'], 0, 5, 100)];
  assert.equal(assignTechnician('Network', techs).technicianId, null);
});

test('returns manual assignment when no technicians exist', () => {
  assert.deepEqual(assignTechnician('Network', []), {
    technicianId: null,
    flag: 'Manual Admin Assignment'
  });
});

test('tie-breaking uses the lowest workload ratio', () => {
  const techs = [
    technician('high-workload', ['Network'], 4, 10, 100),
    technician('low-workload', ['Network'], 1, 10, 100)
  ];
  const ranked = rankTechnicians('Network', techs);
  assert.equal(ranked[0]._id, 'low-workload');
});
