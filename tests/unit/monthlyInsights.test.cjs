const assert = require("node:assert/strict");
const { test } = require("node:test");
process.env.NODE_ENV = "test";
const { calculateDaysRemainingInMonth } = require("../../dist/services/insightsService.js");

test("remaining days use the requested month and the Brasilia calendar", () => {
  const now = new Date("2026-06-10T15:00:00.000Z");
  assert.equal(calculateDaysRemainingInMonth("2026-05", now), 0);
  assert.equal(calculateDaysRemainingInMonth("2026-07", now), 31);
  assert.equal(calculateDaysRemainingInMonth("2026-06", now), 20);
});

test("current month boundary uses the Sao Paulo date", () => {
  const beforeBrasiliaMidnight = new Date("2026-06-11T02:30:00.000Z");
  assert.equal(calculateDaysRemainingInMonth("2026-06", beforeBrasiliaMidnight), 20);
});
