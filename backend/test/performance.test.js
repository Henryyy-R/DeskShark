const test = require('node:test');
const assert = require('node:assert/strict');
const {
  calculatePerformanceScore,
  normalizeResolvedCount
} = require('../utils/performanceCalculator');

test('normalizes resolved count to the 20-ticket target', () => {
  assert.equal(normalizeResolvedCount(10), 50);
  assert.equal(normalizeResolvedCount(20), 100);
  assert.equal(normalizeResolvedCount(40), 100);
});

test('calculates the documented performance example', () => {
  assert.equal(calculatePerformanceScore(80, 4.7, 95), 89);
});

test('perfect technician receives the maximum score', () => {
  assert.equal(calculatePerformanceScore(100, 5, 100), 100);
});

test('struggling technician receives the calculated score', () => {
  assert.equal(calculatePerformanceScore(40, 2.5, 60), 49);
});
