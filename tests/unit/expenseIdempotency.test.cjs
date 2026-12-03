const assert = require("node:assert/strict");
const { test } = require("node:test");
process.env.NODE_ENV = "test";
const { fingerprintExpenseRequest } = require("../../dist/services/expenseIdempotency.js");

test("expense idempotency fingerprints normalize optional empty values and preserve payload differences", async (t) => {
  await t.test("treats omitted optional values and explicit null values consistently", () => {
    const omitted = { category: "fuel", amount: 150, date: "2026-12-01" };
    const explicit = { category: "fuel", amount: 150, date: "2026-12-01", description: null, payment_method: null };

    assert.equal(fingerprintExpenseRequest(omitted), fingerprintExpenseRequest(explicit));
  });

  await t.test("changes when a meaningful expense value changes", () => {
    const first = { category: "fuel", amount: 150, date: "2026-12-01" };
    const changed = { ...first, amount: 151 };

    assert.notEqual(fingerprintExpenseRequest(first), fingerprintExpenseRequest(changed));
  });
});
