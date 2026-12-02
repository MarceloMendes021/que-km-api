const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, test } = require("node:test");
const { applyMigrations, createTestUser, deleteTestUser } = require("../helpers/testDatabase.cjs");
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

async function request(path, method, body) {
  return fetch(`${app.baseUrl}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("finishing a workday returns the daily summary and configured gross-per-kilometer goal", async () => {
  const configResponse = await request("/api/journey-config", "PUT", {
    car_model: null,
    fuel_type: null,
    avg_consumption: null,
    month_goal: 0,
    planned_days: 1,
    min_value_per_km: 2.5,
  });
  assert.equal(configResponse.status, 200);

  let summary;
  for (const [startOdometer, endOdometer, earnings] of [[100, 110, 20], [200, 210, 40]]) {
    const startResponse = await request("/api/workdays", "POST", { start_odometer: startOdometer });
    assert.equal(startResponse.status, 201);
    const started = await startResponse.json();
    const finishResponse = await request(`/api/workdays/${started.id}/finish`, "PATCH", {
      end_odometer: endOdometer,
      earnings_uber: earnings,
      earnings_99: 0,
      earnings_particular: 0,
      expenses_fuel: 0,
      expenses_food: 0,
      expenses_other: 0,
    });
    assert.equal(finishResponse.status, 200);
    summary = (await finishResponse.json()).daySummary;
  }

  assert.equal(Number(summary.grossEarnings), 60);
  assert.equal(Number(summary.totalKm), 20);
  assert.equal(Number(summary.earningsPerKm), 3);
  assert.equal(summary.goalReached, true);
});
