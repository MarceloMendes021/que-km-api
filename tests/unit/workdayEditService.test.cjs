const assert = require("node:assert/strict");
const { test } = require("node:test");
process.env.NODE_ENV = "test";
const {
  assertWorkdayVersion,
  prepareWorkdayUpdate,
} = require("../../dist/services/workdayService.js");

const currentWorkday = {
  id: "workday-1",
  date: "2026-11-30",
  start_odometer: "100",
  end_odometer: "150",
  earnings_uber: "20",
  earnings_99: "10",
  earnings_particular: "0",
  status: "finished",
  version: 3,
};

test("workday edits validate date, odometers, earnings and optimistic version", async (t) => {
  await t.test("accepts a past or current Brazil date and increments the version", () => {
    const update = prepareWorkdayUpdate(
      currentWorkday,
      { date: "2026-12-01", start_odometer: 110 },
      new Date("2026-12-02T02:00:00.000Z"),
    );

    assert.deepEqual(update, {
      update: { date: "2026-12-01", start_odometer: 110 },
      nextVersion: 4,
    });
  });

  await t.test("rejects a date after the current date in Brazil", () => {
    assert.throws(
      () => prepareWorkdayUpdate(currentWorkday, { date: "2026-12-02" }, new Date("2026-12-02T02:00:00.000Z")),
      {
        statusCode: 400,
        message: "A data da jornada deve ser válida e não pode estar no futuro.",
      },
    );
  });

  await t.test("validates the merged odometer range and nonnegative earnings", () => {
    assert.throws(
      () => prepareWorkdayUpdate(currentWorkday, { end_odometer: 100 }, new Date("2026-12-02T02:00:00.000Z")),
      { statusCode: 400 },
    );
    assert.throws(
      () => prepareWorkdayUpdate(currentWorkday, { start_odometer: -1 }, new Date("2026-12-02T02:00:00.000Z")),
      { statusCode: 400 },
    );
    assert.throws(
      () => prepareWorkdayUpdate(currentWorkday, { earnings_uber: -1 }, new Date("2026-12-02T02:00:00.000Z")),
      { statusCode: 400 },
    );
  });

  await t.test("requires a version and rejects stale versions", () => {
    assert.throws(() => assertWorkdayVersion(currentWorkday, undefined), { statusCode: 428 });
    assert.throws(() => assertWorkdayVersion(currentWorkday, 2), { statusCode: 412 });
    assert.equal(assertWorkdayVersion(currentWorkday, 3), true);
  });
});
