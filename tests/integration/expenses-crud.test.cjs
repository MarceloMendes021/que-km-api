const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, test } = require("node:test");
const { applyMigrations, createTestUser, deleteTestUser } = require("../helpers/testDatabase.cjs");
const { startTestApp } = require("../helpers/testApp.cjs");

const userId = randomUUID();
let app;
let testUser;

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

test("independent expenses can be listed, updated, and deleted without changing journey expenses", async () => {
  const startResponse = await fetch(`${app.baseUrl}/api/workdays`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ start_odometer: 100 }),
  });
  const workday = await startResponse.json();
  assert.equal(startResponse.status, 201);

  const finishResponse = await fetch(`${app.baseUrl}/api/workdays/${workday.id}/finish`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ end_odometer: 110, earnings_uber: 0, earnings_99: 0, earnings_particular: 0, expenses_fuel: 20 }),
  });
  assert.equal(finishResponse.status, 200);

  const description = `crud-${randomUUID()}`;
  const linkedQuery = await fetch(`${app.baseUrl}/api/expenses?month=${workday.date.slice(0, 7)}`);
  const linkedExpenses = await linkedQuery.json();
  const linkedExpense = linkedExpenses.find((expense) => expense.workday_id === workday.id);
  assert.ok(linkedExpense);

  const linkedUpdateResponse = await fetch(`${app.baseUrl}/api/expenses/${linkedExpense.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ amount: 25 }),
  });
  assert.equal(linkedUpdateResponse.status, 404);
  const linkedDeleteResponse = await fetch(`${app.baseUrl}/api/expenses/${linkedExpense.id}`, { method: "DELETE" });
  assert.equal(linkedDeleteResponse.status, 404);

  const createResponse = await fetch(`${app.baseUrl}/api/expenses`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ category: "fuel", amount: 120, description, date: workday.date }),
  });
  const created = await createResponse.json();

  assert.equal(createResponse.status, 201);
  assert.equal(created.description, description);

  const listResponse = await fetch(`${app.baseUrl}/api/expenses?month=${workday.date.slice(0, 7)}`);
  const listed = await listResponse.json();
  assert.equal(listResponse.status, 200);
  assert.ok(listed.some((expense) => expense.id === created.id));

  const updateResponse = await fetch(`${app.baseUrl}/api/expenses/${created.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ amount: 145, description: `${description}-edited` }),
  });
  const updated = await updateResponse.json();
  assert.equal(updateResponse.status, 200);
  assert.equal(Number(updated.amount), 145);
  assert.equal(updated.description, `${description}-edited`);

  const deleteResponse = await fetch(`${app.baseUrl}/api/expenses/${created.id}`, { method: "DELETE" });
  assert.equal(deleteResponse.status, 200);

  const missingResponse = await fetch(`${app.baseUrl}/api/expenses/${created.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ amount: 200 }),
  });
  assert.equal(missingResponse.status, 404);
});
