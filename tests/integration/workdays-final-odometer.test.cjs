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

test("PATCH /api/workdays/:id/finish rejects a final odometer equal to the starting value", async () => {
  const startResponse = await fetch(`${app.baseUrl}/api/workdays`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ start_odometer: 100 }),
  });
  assert.equal(startResponse.status, 201);
  const workday = await startResponse.json();

  const finishResponse = await fetch(`${app.baseUrl}/api/workdays/${workday.id}/finish`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ end_odometer: 100, earnings_uber: 0, earnings_99: 0, earnings_particular: 0 }),
  });
  assert.equal(finishResponse.status, 400);
  assert.match(finishResponse.headers.get("content-type"), /application\/problem\+json/i);

  const activeResponse = await fetch(`${app.baseUrl}/api/workdays/active`);
  assert.equal(activeResponse.status, 200);
  assert.equal((await activeResponse.json()).id, workday.id);
});
