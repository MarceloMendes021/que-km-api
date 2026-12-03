const assert = require("node:assert/strict");
const { test } = require("node:test");
process.env.NODE_ENV = "test";
const {
  getBrazilBusinessDate,
  assertNoActiveWorkday,
  validateWorkdayStart,
  validateFinalOdometer,
  validateWorkdayFinish,
  assertWorkdayCanFinish,
} = require("../../dist/services/workdayService.js");

test("active workday rules", async (t) => {
  await t.test("start date follows the Sao Paulo calendar", () => {
    assert.equal(getBrazilBusinessDate(new Date("2026-03-01T02:30:00.000Z")), "2026-02-28");
    assert.equal(getBrazilBusinessDate(new Date("2026-03-01T03:30:00.000Z")), "2026-03-01");
  });

  await t.test("a user cannot start a second active workday", () => {
    assert.equal(assertNoActiveWorkday(null), true);
    assert.throws(() => assertNoActiveWorkday({ status: "active" }), { statusCode: 400 });
    assert.equal(assertNoActiveWorkday({ status: "finished" }), true);
  });

  await t.test("the starting odometer cannot be negative", () => {
    assert.equal(validateWorkdayStart(0), true);
    assert.throws(() => validateWorkdayStart(-1), { statusCode: 400 });
  });
});

test("the final odometer must be greater than the starting odometer", () => {
  assert.equal(validateFinalOdometer(100, 101), true);
  assert.throws(() => validateFinalOdometer(100, 100), { statusCode: 400 });
  assert.throws(() => validateFinalOdometer(100, 99), { statusCode: 400 });
});

test("workday finish validation rejects invalid odometers and negative earnings", () => {
  const validInput = {
    start_odometer: 100,
    end_odometer: 110,
    earnings_uber: 0,
    earnings_99: 0,
    earnings_particular: 0,
  };

  assert.equal(validateWorkdayFinish(validInput), true);
  assert.throws(() => validateWorkdayFinish({ ...validInput, start_odometer: Number.NaN }), { statusCode: 400 });
  assert.throws(() => validateWorkdayFinish({ ...validInput, end_odometer: 100 }), { statusCode: 400 });

  for (const field of ["earnings_uber", "earnings_99", "earnings_particular"]) {
    assert.throws(() => validateWorkdayFinish({ ...validInput, [field]: -1 }), { statusCode: 400 });
  }
});

test("only an active workday can be completed", () => {
  assert.doesNotThrow(() => assertWorkdayCanFinish({ status: "active" }));
  assert.throws(() => assertWorkdayCanFinish({ status: "finished" }), { statusCode: 404 });
  assert.throws(() => assertWorkdayCanFinish(null), { statusCode: 404 });
});
