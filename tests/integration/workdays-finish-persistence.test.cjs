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

test("PATCH /api/workdays/:id/finish rejects negative platform earnings", async () => {
  const startResponse = await fetch(`${app.baseUrl}/api/workdays`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ start_odometer: 100 }),
  });
  assert.equal(startResponse.status, 201);
  const started = await startResponse.json();

  for (const field of ["earnings_uber", "earnings_99", "earnings_particular"]) {
    const body = {
      end_odometer: 110,
      earnings_uber: 0,
      earnings_99: 0,
      earnings_particular: 0,
    };
    body[field] = -1;

    const response = await fetch(`${app.baseUrl}/api/workdays/${started.id}/finish`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 400, field);
    assert.match(response.headers.get("content-type"), /application\/problem\+json/i);
  }

  const validFinish = await fetch(`${app.baseUrl}/api/workdays/${started.id}/finish`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      end_odometer: 110,
      earnings_uber: 0,
      earnings_99: 0,
      earnings_particular: 0,
    }),
  });
  assert.equal(validFinish.status, 200);
});

test("finishing a workday saves its state and grouped expenses", async () => {
  const startResponse = await fetch(`${app.baseUrl}/api/workdays`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ start_odometer: 100 }),
  });
  assert.equal(startResponse.status, 201);
  const started = await startResponse.json();

  const finishResponse = await fetch(`${app.baseUrl}/api/workdays/${started.id}/finish`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      end_odometer: 110,
      earnings_uber: 50,
      earnings_99: 20,
      earnings_particular: 0,
      expenses_fuel: 5,
      expenses_food: 0,
      expenses_other: 2,
    }),
  });
  assert.equal(finishResponse.status, 200);
  const finished = await finishResponse.json();
  assert.equal(finished.id, started.id);
  assert.equal(finished.status, "finished");
  assert.equal(Number(finished.start_odometer), 100);
  assert.equal(Number(finished.end_odometer), 110);
  assert.equal(Number(finished.earnings_uber), 50);
  assert.equal(Number(finished.expenses_fuel), 5);
  assert.equal(finished.workday.id, started.id);
  assert.equal(finished.workday.status, "finished");
  assert.equal(Number(finished.workday.expenses_fuel), 5);
  assert.equal(Number(finished.workday.expenses_other), 2);

  const detailResponse = await fetch(`${app.baseUrl}/api/workdays/${started.id}`);
  assert.equal(detailResponse.status, 200);
  const detail = await detailResponse.json();
  assert.deepEqual(detail.daySummary, finished.daySummary);

  const historyResponse = await fetch(`${app.baseUrl}/api/workdays?month=${started.date.slice(0, 7)}`);
  assert.equal(historyResponse.status, 200);
  const history = await historyResponse.json();
  const saved = history.find((workday) => workday.id === started.id);
  assert.equal(Number(saved.expenses_fuel), 5);
  assert.equal(Number(saved.expenses_other), 2);
});
