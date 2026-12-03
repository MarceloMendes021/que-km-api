const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, test } = require("node:test");
const { applyMigrations, createTestUser, deleteTestUser } = require("../helpers/testDatabase.cjs");
const { startTestApp } = require("../helpers/testApp.cjs");

const userId = randomUUID();
let user;
let app;

function previousMonthDate() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "numeric",
  }).formatToParts(now).reduce((values, part) => {
    if (part.type !== "literal") values[part.type] = Number(part.value);
    return values;
  }, {});
  const previousMonth = new Date(Date.UTC(parts.year, parts.month - 2, 1));
  const year = previousMonth.getUTCFullYear();
  const month = String(previousMonth.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}-15`;
}

before(async () => {
  if (!process.env.TEST_DATABASE_URL) {
    throw new Error("Set TEST_DATABASE_URL to a dedicated PostgreSQL database ending in _test.");
  }
  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  await applyMigrations();
  user = await createTestUser({ id: userId, clerkId: `test_clerk_${userId}`, email: `test-${userId}@example.invalid` });
  app = await startTestApp({ userId: user.id });
});

after(async () => {
  if (app) await app.close();
  if (user) await deleteTestUser(user.id);
});

test("editing a workday date and expense groups moves reports without duplicating independent expenses", async () => {
  const targetDate = previousMonthDate();
  const targetMonth = targetDate.slice(0, 7);
  const startResponse = await fetch(`${app.baseUrl}/api/workdays`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ start_odometer: 10 }),
  });
  const started = await startResponse.json();

  const finishResponse = await fetch(`${app.baseUrl}/api/workdays/${started.id}/finish`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      end_odometer: 30,
      earnings_uber: 80,
      earnings_99: 0,
      earnings_particular: 0,
      expenses_fuel: 10,
      expenses_food: 0,
      expenses_other: 0,
    }),
  });
  assert.equal(finishResponse.status, 200);

  const independentResponse = await fetch(`${app.baseUrl}/api/expenses`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ category: "food", amount: 3, date: targetDate }),
  });
  assert.equal(independentResponse.status, 201);

  const detailResponse = await fetch(`${app.baseUrl}/api/workdays/${started.id}`);
  const etag = detailResponse.headers.get("etag");
  const updateResponse = await fetch(`${app.baseUrl}/api/workdays/${started.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", "If-Match": etag },
    body: JSON.stringify({ date: targetDate, expenses_fuel: 15 }),
  });
  assert.equal(updateResponse.status, 200);

  const expensesResponse = await fetch(`${app.baseUrl}/api/expenses?month=${targetMonth}`);
  assert.equal(expensesResponse.status, 200);
  const expenses = await expensesResponse.json();
  const linkedExpenses = expenses.filter((expense) => expense.workday_id === started.id);
  assert.equal(linkedExpenses.length, 1);
  assert.equal(expenses.filter((expense) => expense.workday_id === null).length, 1);
  assert.equal(expenses.reduce((total, expense) => total + Number(expense.amount), 0), 18);

  const linkedPatchResponse = await fetch(`${app.baseUrl}/api/expenses/${linkedExpenses[0].id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ amount: 1 }),
  });
  assert.equal(linkedPatchResponse.status, 404);
  const linkedDeleteResponse = await fetch(`${app.baseUrl}/api/expenses/${linkedExpenses[0].id}`, {
    method: "DELETE",
  });
  assert.equal(linkedDeleteResponse.status, 404);

  const insightsResponse = await fetch(`${app.baseUrl}/api/insights?month=${targetMonth}`);
  assert.equal(insightsResponse.status, 200);
  const insights = await insightsResponse.json();
  assert.equal(insights.totalEarnings, 80);
  assert.equal(insights.totalExpenses, 18);
});
