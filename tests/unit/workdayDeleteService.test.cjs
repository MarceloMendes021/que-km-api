const assert = require("node:assert/strict");
const { test } = require("node:test");
process.env.NODE_ENV = "test";
const { assertDeletableWorkday, assertWorkdayVersion } = require("../../dist/services/workdayService.js");

test("only an existing finished workday can be deleted", () => {
  assert.equal(assertDeletableWorkday({ id: "finished-1", status: "finished" }), true);
  assert.throws(() => assertDeletableWorkday({ id: "active-1", status: "active" }), { statusCode: 404 });
  assert.throws(() => assertDeletableWorkday(null), { statusCode: 404 });
});

test("deleting a workday requires its current version", () => {
  const workday = { id: "finished-1", status: "finished", version: 3 };
  assert.equal(assertWorkdayVersion(workday, 3), true);
  assert.throws(() => assertWorkdayVersion(workday, undefined), { statusCode: 428 });
  assert.throws(() => assertWorkdayVersion(workday, 2), { statusCode: 412 });
});
