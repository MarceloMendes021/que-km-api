const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, test } = require("node:test");
const {
  applyMigrations,
  createTestUser,
  deleteTestUser,
} = require("../helpers/testDatabase.cjs");
const { startTestApp } = require("../helpers/testApp.cjs");

const firstUserId = randomUUID();
const secondUserId = randomUUID();
let firstUser;
let secondUser;
let firstApp;
let secondApp;

before(async () => {
  if (!process.env.TEST_DATABASE_URL) {
    throw new Error("Set TEST_DATABASE_URL to a dedicated PostgreSQL database ending in _test.");
  }

  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  await applyMigrations();
  firstUser = await createTestUser({
    id: firstUserId,
    clerkId: `test_clerk_${firstUserId}`,
    email: `test-${firstUserId}@example.invalid`,
  });
  secondUser = await createTestUser({
    id: secondUserId,
    clerkId: `test_clerk_${secondUserId}`,
    email: `test-${secondUserId}@example.invalid`,
  });
  firstApp = await startTestApp({ userId: firstUser.id });
  secondApp = await startTestApp({ userId: secondUser.id });
});

after(async () => {
  if (firstApp) await firstApp.close();
  if (secondApp) await secondApp.close();
  if (firstUser) await deleteTestUser(firstUser.id);
  if (secondUser) await deleteTestUser(secondUser.id);
});

test("POST /api/workdays rejects a negative starting odometer", async () => {
  const response = await fetch(`${firstApp.baseUrl}/api/workdays`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ start_odometer: -1 }),
  });

  assert.equal(response.status, 400);
  assert.match(response.headers.get("content-type"), /application\/problem\+json/i);
});

test("POST /api/workdays and GET /api/workdays/active persist and isolate active workdays", async () => {
  const startResponses = await Promise.all([45230, 45230].map((start_odometer) =>
    fetch(`${firstApp.baseUrl}/api/workdays`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ start_odometer }),
    }),
  ));
  assert.deepEqual(startResponses.map((response) => response.status).sort(), [201, 400]);
  const rejectedStart = startResponses.find((response) => response.status === 400);
  assert.match(rejectedStart.headers.get("content-type"), /application\/problem\+json/i);
  const created = await startResponses.find((response) => response.status === 201).json();
  assert.equal(created.status, "active");
  assert.equal(Number(created.start_odometer), 45230);
  assert.match(created.date, /^\d{4}-\d{2}-\d{2}$/);

  const resumedResponse = await fetch(`${firstApp.baseUrl}/api/workdays/active`);
  assert.equal(resumedResponse.status, 200);
  const resumed = await resumedResponse.json();
  assert.equal(resumed.id, created.id);
  assert.equal(resumed.date, created.date);

  const duplicateResponse = await fetch(`${firstApp.baseUrl}/api/workdays`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ start_odometer: 50000 }),
  });
  assert.equal(duplicateResponse.status, 400);
  assert.match(duplicateResponse.headers.get("content-type"), /application\/problem\+json/i);

  const isolatedResponse = await fetch(`${secondApp.baseUrl}/api/workdays/active`);
  assert.equal(isolatedResponse.status, 200);
  assert.equal(await isolatedResponse.json(), null);

  const secondStartResponse = await fetch(`${secondApp.baseUrl}/api/workdays`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ start_odometer: 12 }),
  });
  assert.equal(secondStartResponse.status, 201);
});
