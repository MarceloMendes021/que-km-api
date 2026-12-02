const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, test } = require("node:test");
const { applyMigrations, createTestPool, createTestUser, deleteTestUser } = require("../helpers/testDatabase.cjs");
const { startTestApp } = require("../helpers/testApp.cjs");

const userId = randomUUID();
const secondUserId = randomUUID();
let app;
let secondApp;
let testUser;
let secondTestUser;
let pool;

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
  secondTestUser = await createTestUser({
    id: secondUserId,
    clerkId: `test_clerk_${secondUserId}`,
    email: `test-${secondUserId}@example.invalid`,
  });
  app = await startTestApp({ userId: testUser.id });
  secondApp = await startTestApp({ userId: secondTestUser.id });
  pool = createTestPool();
});

after(async () => {
  if (secondApp) await secondApp.close();
  if (app) await app.close();
  if (pool) await pool.end();
  if (testUser) await deleteTestUser(testUser.id);
  if (secondTestUser) await deleteTestUser(secondTestUser.id);
});

async function postExpense(baseUrl, key, body) {
  return fetch(`${baseUrl}/api/expenses`, {
    method: "POST",
    headers: { "content-type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify(body),
  });
}

async function countExpenses(userIdToCount, description) {
  const result = await pool.query(
    "SELECT COUNT(*)::int AS count FROM expenses WHERE user_id = $1 AND description = $2",
    [userIdToCount, description],
  );
  return result.rows[0].count;
}

test("POST /api/expenses is idempotent per user and key", async (t) => {
  await t.test("returns the original response for an identical retry and stores one expense", async () => {
    const key = randomUUID();
    const description = `idempotent-${randomUUID()}`;
    const body = { category: "fuel", amount: 150, description, date: "2026-12-01", payment_method: "pix" };

    const firstResponse = await postExpense(app.baseUrl, key, body);
    const firstExpense = await firstResponse.json();
    const retryResponse = await postExpense(app.baseUrl, key, body);
    const retryExpense = await retryResponse.json();

    assert.equal(firstResponse.status, 201);
    assert.equal(retryResponse.status, 201);
    assert.deepEqual(retryExpense, firstExpense);
    assert.equal(await countExpenses(testUser.id, description), 1);
  });

  await t.test("rejects reuse of a key with a different body without creating another expense", async () => {
    const key = randomUUID();
    const description = `conflict-${randomUUID()}`;
    const body = { category: "fuel", amount: 150, description, date: "2026-12-01" };
    const firstResponse = await postExpense(app.baseUrl, key, body);
    const conflictResponse = await postExpense(app.baseUrl, key, { ...body, amount: 151 });
    const problem = await conflictResponse.json();

    assert.equal(firstResponse.status, 201);
    assert.equal(conflictResponse.status, 409);
    assert.equal(problem.status, 409);
    assert.match(conflictResponse.headers.get("content-type"), /application\/problem\+json/i);
    assert.equal(await countExpenses(testUser.id, description), 1);
  });

  await t.test("allows the same key for different users", async () => {
    const key = randomUUID();
    const description = `user-scope-${randomUUID()}`;
    const body = { category: "fuel", amount: 150, description, date: "2026-12-01" };
    const firstResponse = await postExpense(app.baseUrl, key, body);
    const secondResponse = await postExpense(secondApp.baseUrl, key, body);
    const firstExpense = await firstResponse.json();
    const secondExpense = await secondResponse.json();

    assert.equal(firstResponse.status, 201);
    assert.equal(secondResponse.status, 201);
    assert.notEqual(firstExpense.id, secondExpense.id);
    assert.equal(await countExpenses(testUser.id, description), 1);
    assert.equal(await countExpenses(secondTestUser.id, description), 1);
  });

  await t.test("concurrent requests with the same key and body create one expense", async () => {
    const key = randomUUID();
    const description = `concurrent-${randomUUID()}`;
    const body = { category: "fuel", amount: 150, description, date: "2026-12-01" };
    const responses = await Promise.all([
      postExpense(app.baseUrl, key, body),
      postExpense(app.baseUrl, key, body),
    ]);
    const results = await Promise.all(responses.map((response) => response.json()));

    assert.deepEqual(responses.map((response) => response.status), [201, 201]);
    assert.equal(results[0].id, results[1].id);
    assert.equal(await countExpenses(testUser.id, description), 1);
  });
});
