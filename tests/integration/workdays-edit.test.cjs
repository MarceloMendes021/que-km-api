const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, test } = require("node:test");
const { applyMigrations, createTestUser, deleteTestUser } = require("../helpers/testDatabase.cjs");
const { startTestApp } = require("../helpers/testApp.cjs");

const userId = randomUUID();
const otherUserId = randomUUID();
let user;
let otherUser;
let app;
let otherApp;

before(async () => {
  if (!process.env.TEST_DATABASE_URL) {
    throw new Error("Set TEST_DATABASE_URL to a dedicated PostgreSQL database ending in _test.");
  }
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  await applyMigrations();
  user = await createTestUser({ id: userId, clerkId: `test_clerk_${userId}`, email: `test-${userId}@example.invalid` });
  otherUser = await createTestUser({ id: otherUserId, clerkId: `test_clerk_${otherUserId}`, email: `test-${otherUserId}@example.invalid` });
  app = await startTestApp({ userId: user.id });
  otherApp = await startTestApp({ userId: otherUser.id });
});

after(async () => {
  if (app) await app.close();
  if (otherApp) await otherApp.close();
  if (user) await deleteTestUser(user.id);
  if (otherUser) await deleteTestUser(otherUser.id);
});

test("workday edit uses ETags, validates ownership and updates optimistically", async () => {
  const startResponse = await fetch(`${app.baseUrl}/api/workdays`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ start_odometer: 100 }),
  });
  assert.equal(startResponse.status, 201);
  const created = await startResponse.json();

  const finishResponse = await fetch(`${app.baseUrl}/api/workdays/${created.id}/finish`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      end_odometer: 150,
      earnings_uber: 20,
      earnings_99: 10,
      earnings_particular: 0,
      expenses_fuel: 5,
      expenses_food: 2,
      expenses_other: 0,
    }),
  });
  assert.equal(finishResponse.status, 200);

  const detailResponse = await fetch(`${app.baseUrl}/api/workdays/${created.id}`, {
    headers: { origin: "https://portfolio.example" },
  });
  assert.equal(detailResponse.status, 200);
  assert.match(detailResponse.headers.get("access-control-expose-headers"), /ETag/i);
  const etag = detailResponse.headers.get("etag");
  assert.match(etag, /^"workday-.+-v1"$/);
  assert.equal((await detailResponse.json()).version, 1);

  const missingHeaderResponse = await fetch(`${app.baseUrl}/api/workdays/${created.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ earnings_uber: 25 }),
  });
  assert.equal(missingHeaderResponse.status, 428);
  assert.match(missingHeaderResponse.headers.get("content-type"), /application\/problem\+json/i);

  const invalidResponse = await fetch(`${app.baseUrl}/api/workdays/${created.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", "If-Match": etag },
    body: JSON.stringify({ end_odometer: 100 }),
  });
  assert.equal(invalidResponse.status, 400);

  const notOwnerResponse = await fetch(`${otherApp.baseUrl}/api/workdays/${created.id}`);
  assert.equal(notOwnerResponse.status, 404);

  const updateResponse = await fetch(`${app.baseUrl}/api/workdays/${created.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", "If-Match": etag },
    body: JSON.stringify({ earnings_uber: 25, expenses_fuel: 0 }),
  });
  assert.equal(updateResponse.status, 200);
  assert.equal(updateResponse.headers.get("etag"), `"workday-${created.id}-v2"`);
  const updated = await updateResponse.json();
  assert.equal(Number(updated.workday.earnings_uber), 25);
  assert.equal(Number(updated.workday.expenses_fuel), 0);
  assert.equal(updated.workday.version, 2);

  const staleResponse = await fetch(`${app.baseUrl}/api/workdays/${created.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", "If-Match": etag },
    body: JSON.stringify({ earnings_uber: 50 }),
  });
  assert.equal(staleResponse.status, 412);
  assert.match(staleResponse.headers.get("content-type"), /application\/problem\+json/i);

  const unchangedResponse = await fetch(`${app.baseUrl}/api/workdays/${created.id}`);
  assert.equal(Number((await unchangedResponse.json()).earnings_uber), 25);
});
