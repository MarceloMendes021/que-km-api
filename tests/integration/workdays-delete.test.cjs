const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, test } = require("node:test");
const { applyMigrations, createTestPool, createTestUser, deleteTestUser } = require("../helpers/testDatabase.cjs");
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

test("DELETE /api/workdays removes only finished journeys and linked expenses", async () => {
  const startResponse = await fetch(`${app.baseUrl}/api/workdays`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ start_odometer: 40 }),
  });
  const activeWorkday = await startResponse.json();
  const activeDeleteResponse = await fetch(`${app.baseUrl}/api/workdays/${activeWorkday.id}`, { method: "DELETE" });
  assert.equal(activeDeleteResponse.status, 404);

  const finishResponse = await fetch(`${app.baseUrl}/api/workdays/${activeWorkday.id}/finish`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      end_odometer: 50,
      earnings_uber: 20,
      earnings_99: 0,
      earnings_particular: 0,
      expenses_fuel: 5,
      expenses_food: 0,
      expenses_other: 0,
    }),
  });
  assert.equal(finishResponse.status, 200);

  const independentResponse = await fetch(`${app.baseUrl}/api/expenses`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ category: "food", amount: 9, date: activeWorkday.date }),
  });
  assert.equal(independentResponse.status, 201);

  const deleteAsOtherUser = await fetch(`${otherApp.baseUrl}/api/workdays/${activeWorkday.id}`, { method: "DELETE" });
  assert.equal(deleteAsOtherUser.status, 404);

  const detailResponse = await fetch(`${app.baseUrl}/api/workdays/${activeWorkday.id}`);
  const originalEtag = detailResponse.headers.get("etag");
  assert.ok(originalEtag);

  const missingVersionResponse = await fetch(`${app.baseUrl}/api/workdays/${activeWorkday.id}`, { method: "DELETE" });
  assert.equal(missingVersionResponse.status, 428);

  const updateResponse = await fetch(`${app.baseUrl}/api/workdays/${activeWorkday.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", "If-Match": originalEtag },
    body: JSON.stringify({ earnings_uber: 25 }),
  });
  assert.equal(updateResponse.status, 200);

  const staleDeleteResponse = await fetch(`${app.baseUrl}/api/workdays/${activeWorkday.id}`, {
    method: "DELETE",
    headers: { "If-Match": originalEtag },
  });
  assert.equal(staleDeleteResponse.status, 412);

  const currentDetailResponse = await fetch(`${app.baseUrl}/api/workdays/${activeWorkday.id}`);
  const currentEtag = currentDetailResponse.headers.get("etag");
  const deletedResponse = await fetch(`${app.baseUrl}/api/workdays/${activeWorkday.id}`, {
    method: "DELETE",
    headers: { "If-Match": currentEtag },
  });
  assert.equal(deletedResponse.status, 200);
  assert.deepEqual(await deletedResponse.json(), { deleted: true });

  const pool = createTestPool();
  try {
    const linked = await pool.query("SELECT id FROM expenses WHERE workday_id = $1", [activeWorkday.id]);
    const independent = await pool.query("SELECT id FROM expenses WHERE user_id = $1 AND workday_id IS NULL", [user.id]);
    const workday = await pool.query("SELECT id FROM workdays WHERE id = $1", [activeWorkday.id]);
    assert.equal(linked.rowCount, 0);
    assert.equal(independent.rowCount, 1);
    assert.equal(workday.rowCount, 0);
  } finally {
    await pool.end();
  }
});
