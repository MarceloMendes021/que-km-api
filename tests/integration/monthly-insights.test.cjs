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
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test("GET /api/insights returns monthly earnings, expenses and kilometers", async () => {
  const startResponse = await request("/api/workdays", "POST", { start_odometer: 100 });
  assert.equal(startResponse.status, 201);
  const started = await startResponse.json();
  const finishResponse = await request(`/api/workdays/${started.id}/finish`, "PATCH", {
    end_odometer: 110,
    earnings_uber: 100,
    earnings_99: 0,
    earnings_particular: 0,
    expenses_fuel: 20,
    expenses_food: 0,
    expenses_other: 0,
  });
  assert.equal(finishResponse.status, 200);

  const response = await request(`/api/insights?month=${started.date.slice(0, 7)}`, "GET");
  assert.equal(response.status, 200);
  const insights = await response.json();
  assert.equal(insights.totalEarnings, 100);
  assert.equal(insights.totalExpenses, 20);
  assert.equal(insights.netProfit, 80);
  assert.equal(insights.totalKm, 10);
  assert.equal(insights.workedDays, 1);
});

test("GET /api/insights rejects missing or invalid month filters", async (t) => {
  const cases = [
    ["missing month", "/api/insights"],
    ["malformed month", "/api/insights?month=2026-1"],
    ["out-of-range month", "/api/insights?month=2026-13"],
  ];

  for (const [name, path] of cases) {
    await t.test(name, async () => {
      const response = await request(path, "GET");
      assert.equal(response.status, 400);
      assert.match(response.headers.get("content-type"), /application\/problem\+json/);
    });
  }
});
