const assert = require("node:assert/strict");
const { test } = require("node:test");
process.env.NODE_ENV = "test";
const { calculateDailySummary } = require("../../dist/services/insightsService.js");

const workday = (start, end, uber, app99 = 0, particular = 0) => ({
  status: "finished",
  start_odometer: start,
  end_odometer: end,
  earnings_uber: uber,
  earnings_99: app99,
  earnings_particular: particular,
});

test("daily gross earnings per kilometer", async (t) => {
  await t.test("sums completed workdays before comparing the configured goal", () => {
    const result = calculateDailySummary([workday(100, 110, 20), workday(200, 210, 40)], 2.5);
    assert.equal(result.grossEarnings, 60);
    assert.equal(result.totalKm, 20);
    assert.equal(result.earningsPerKm, 3);
    assert.equal(result.goalReached, true);
  });

  await t.test("does not evaluate a missing or zero goal", () => {
    assert.equal(calculateDailySummary([workday(0, 10, 50)], null).goalReached, null);
    assert.equal(calculateDailySummary([workday(0, 10, 50)], 0).goalReached, null);
  });

  await t.test("does not evaluate the goal when no kilometers are available", () => {
    const result = calculateDailySummary([workday(100, 100, 50)], 1);
    assert.equal(result.earningsPerKm, null);
    assert.equal(result.goalReached, null);
  });
});
