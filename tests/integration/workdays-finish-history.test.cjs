const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, test } = require("node:test");
const {
  applyMigrations,
  createTestUser,
  deleteTestUser,
} = require("../helpers/testDatabase.cjs");
const { startTestApp } = require("../helpers/testApp.cjs");

const userId = randomUUID();
let testUser;
let app;

before(async () => {
  if (!process.env.TEST_DATABASE_URL) {
    throw new Error("Set TEST_DATABASE_URL to a dedicated PostgreSQL database ending in _test.");
  }

  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  await applyMigrations();
  testUser = await createTestUser({
    id: userId,
    clerkId: `test_clerk_${userId}`,
    email: `test-${userId}@example.invalid`,
  });
  app = await startTestApp({ userId: testUser.id });
});

after(async () => {
  if (app) await app.close();
  if (testUser) await deleteTestUser(testUser.id);
});

async function startWorkday(startOdometer) {
  const response = await fetch(`${app.baseUrl}/api/workdays`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ start_odometer: startOdometer }),
  });
  assert.equal(response.status, 201);
  return response.json();
}

test("GET /api/workdays rejects missing or invalid month filters", async (t) => {
  const cases = [
    ["missing month", "/api/workdays"],
    ["malformed month", "/api/workdays?month=2026-1"],
    ["out-of-range month", "/api/workdays?month=2026-13"],
  ];

  for (const [name, path] of cases) {
    await t.test(name, async () => {
      const response = await fetch(`${app.baseUrl}${path}`);
      assert.equal(response.status, 400);
      assert.match(response.headers.get("content-type"), /application\/problem\+json/i);
    });
  }
});

test("finishing workdays validates odometers, persists grouped expenses and returns daily totals", async () => {
  const first = await startWorkday(100);
  const invalidFinish = await fetch(`${app.baseUrl}/api/workdays/${first.id}/finish`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ end_odometer: 100, earnings_uber: 0 }),
  });
  assert.equal(invalidFinish.status, 400);
  assert.match(invalidFinish.headers.get("content-type"), /application\/problem\+json/i);

  const finishFirst = await fetch(`${app.baseUrl}/api/workdays/${first.id}/finish`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      end_odometer: 110,
      earnings_uber: 0,
      earnings_99: 0,
      earnings_particular: 0,
      expenses_fuel: 5,
      expenses_food: 0,
      expenses_other: 2,
    }),
  });
  assert.equal(finishFirst.status, 200);
  const firstResult = await finishFirst.json();
  assert.equal(firstResult.workday.status, "finished");
  assert.equal(firstResult.daySummary.goalReached, null);

  const second = await startWorkday(200);
  const finishSecond = await fetch(`${app.baseUrl}/api/workdays/${second.id}/finish`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      end_odometer: 220,
      earnings_uber: 60,
      earnings_99: 40,
      earnings_particular: 0,
      expenses_fuel: 0,
      expenses_food: 0,
      expenses_other: 0,
    }),
  });
  assert.equal(finishSecond.status, 200);
  const secondResult = await finishSecond.json();
  assert.equal(Number(secondResult.daySummary.grossEarnings), 100);
  assert.equal(Number(secondResult.daySummary.totalKm), 30);

  const history = await fetch(`${app.baseUrl}/api/workdays?month=${first.date.slice(0, 7)}`);
  assert.equal(history.status, 200);
  const records = await history.json();
  const sameDayRecords = records.filter((record) => record.date === first.date);
  assert.equal(sameDayRecords.length, 2);
  assert.ok(sameDayRecords.every((record) => record.status === "finished"));
  assert.ok(sameDayRecords.some((record) => Number(record.expenses_fuel) === 5));
  assert.ok(sameDayRecords.some((record) => Number(record.expenses_other) === 2));
});
