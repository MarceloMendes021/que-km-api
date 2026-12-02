const assert = require("node:assert/strict");
const { test } = require("node:test");
process.env.NODE_ENV = "test";
const { calculateDailySummary } = require("../../dist/services/insightsService.js");

test("daily goal uses combined completed workdays", async (t) => {
  await t.test("compares the weighted daily ratio, not the average of per-workday ratios", () => {
    const summary = calculateDailySummary([
      {
        status: "finished",
        start_odometer: 100,
        end_odometer: 101,
        earnings_uber: 10,
        earnings_99: 0,
        earnings_particular: 0,
      },
      {
        status: "finished",
        start_odometer: 200,
        end_odometer: 300,
        earnings_uber: 10,
        earnings_99: 0,
        earnings_particular: 0,
      },
      {
        status: "active",
        start_odometer: 500,
        end_odometer: null,
        earnings_uber: 1000,
        earnings_99: 0,
        earnings_particular: 0,
      },
    ], 1);

    assert.deepEqual(summary, {
      grossEarnings: 20,
      totalKm: 101,
      earningsPerKm: 20 / 101,
      minValuePerKm: 1,
      goalReached: false,
    });
  });

  await t.test("no configured goal produces no goal evaluation", () => {
    const workdays = [{
      status: "finished",
      start_odometer: 10,
      end_odometer: 20,
      earnings_uber: 20,
      earnings_99: 0,
      earnings_particular: 0,
    }];

    assert.equal(calculateDailySummary(workdays, null).goalReached, null);
    assert.equal(calculateDailySummary(workdays, 0).goalReached, null);
  });

  await t.test("no positive distance produces no ratio or evaluation", () => {
    const summary = calculateDailySummary([{
      status: "finished",
      start_odometer: 10,
      end_odometer: 10,
      earnings_uber: 20,
      earnings_99: 0,
      earnings_particular: 0,
    }], 1);

    assert.equal(summary.earningsPerKm, null);
    assert.equal(summary.goalReached, null);
  });
});
