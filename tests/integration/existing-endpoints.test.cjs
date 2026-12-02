const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { after, before, test } = require("node:test");
const { Webhook } = require("svix");
const {
  applyMigrations,
  createTestPool,
  createTestUser,
  deleteTestUser,
} = require("../helpers/testDatabase.cjs");
const { startTestApp } = require("../helpers/testApp.cjs");

function getBrazilDateParts() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  return Object.fromEntries(parts.filter((part) => part.type !== "literal").map(({ type, value }) => [type, value]));
}

const { year, month, day } = getBrazilDateParts();
const workDate = `${year}-${month}-${day}`;
const monthQuery = `${year}-${month}`;
const userId = randomUUID();
const webhookClerkId = `test_clerk_${randomUUID()}`;
const webhookSecret = `whsec_${Buffer.from("local-test-webhook-secret").toString("base64")}`;
let app;
let testUser;
let createdExpenseId;

before(async () => {
  if (!process.env.TEST_DATABASE_URL) {
    throw new Error("Set TEST_DATABASE_URL to a dedicated PostgreSQL database ending in _test.");
  }

  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.CLERK_WEBHOOK_SECRET = webhookSecret;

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

  if (!process.env.TEST_DATABASE_URL) return;
  if (testUser) await deleteTestUser(testUser.id);

  const pool = createTestPool();
  try {
    await pool.query("DELETE FROM users WHERE clerk_id = $1", [webhookClerkId]);
  } finally {
    await pool.end();
  }
});

test("every existing non-workday endpoint has a successful HTTP path", async (t) => {
  await t.test("GET /health", async () => {
    const response = await fetch(`${app.baseUrl}/health`);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, "ok");
  });

  await t.test("GET /docs", async () => {
    const response = await fetch(`${app.baseUrl}/docs/`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /text\/html/i);
  });

  await t.test("POST /webhooks/clerk", async () => {
    const payload = JSON.stringify({
      type: "user.created",
      data: {
        id: webhookClerkId,
        first_name: "Test",
        last_name: "Webhook",
        email_addresses: [{ email_address: `webhook-${userId}@example.invalid` }],
        image_url: "https://example.invalid/avatar.png",
      },
    });
    const svixId = randomUUID();
    const timestamp = new Date();
    const webhook = new Webhook(webhookSecret);
    const signature = webhook.sign(svixId, timestamp, payload);
    const response = await fetch(`${app.baseUrl}/webhooks/clerk`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "svix-id": svixId,
        "svix-timestamp": String(Math.floor(timestamp.getTime() / 1000)),
        "svix-signature": signature,
      },
      body: payload,
    });

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { received: true });
  });

  await t.test("GET and PATCH /api/profile", async () => {
    const getResponse = await fetch(`${app.baseUrl}/api/profile`);
    assert.equal(getResponse.status, 200);
    assert.equal((await getResponse.json()).id, testUser.id);

    const patchResponse = await fetch(`${app.baseUrl}/api/profile`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ display_name: "Test Driver" }),
    });
    assert.equal(patchResponse.status, 200);
    assert.equal((await patchResponse.json()).display_name, "Test Driver");
  });

  await t.test("GET and PUT /api/journey-config", async () => {
    const getResponse = await fetch(`${app.baseUrl}/api/journey-config`);
    assert.equal(getResponse.status, 200);
    assert.equal(await getResponse.json(), null);

    const putResponse = await fetch(`${app.baseUrl}/api/journey-config`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        car_model: "Test vehicle",
        fuel_type: "gasolina",
        avg_consumption: 10,
        month_goal: 3000,
        planned_days: 22,
        min_value_per_km: 1.3,
      }),
    });
    assert.equal(putResponse.status, 200);
    assert.equal((await putResponse.json()).car_model, "Test vehicle");

    const clearGoalResponse = await fetch(`${app.baseUrl}/api/journey-config`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ min_value_per_km: null }),
    });
    assert.equal(clearGoalResponse.status, 200);
    assert.equal((await clearGoalResponse.json()).min_value_per_km, null);

    const zeroGoalResponse = await fetch(`${app.baseUrl}/api/journey-config`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ min_value_per_km: 0 }),
    });
    assert.equal(zeroGoalResponse.status, 200);
    assert.equal((await zeroGoalResponse.json()).min_value_per_km, null);

    const negativeGoalResponse = await fetch(`${app.baseUrl}/api/journey-config`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ min_value_per_km: -1 }),
    });
    assert.equal(negativeGoalResponse.status, 400);
  });

  await t.test("GET, POST, PATCH and DELETE /api/expenses", async () => {
    const getResponse = await fetch(`${app.baseUrl}/api/expenses?month=${monthQuery}`);
    assert.equal(getResponse.status, 200);
    assert.ok(Array.isArray(await getResponse.json()));

    const createResponse = await fetch(`${app.baseUrl}/api/expenses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ category: "food", amount: 12.5, date: workDate }),
    });
    assert.equal(createResponse.status, 201);
    const createdExpense = await createResponse.json();
    createdExpenseId = createdExpense.id;
    assert.ok(createdExpenseId);

    const patchResponse = await fetch(`${app.baseUrl}/api/expenses/${createdExpenseId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ amount: 14 }),
    });
    assert.equal(patchResponse.status, 200);
    assert.equal(Number((await patchResponse.json()).amount), 14);

    const deleteResponse = await fetch(`${app.baseUrl}/api/expenses/${createdExpenseId}`, {
      method: "DELETE",
    });
    assert.equal(deleteResponse.status, 200);
    assert.deepEqual(await deleteResponse.json(), { deleted: true });
    createdExpenseId = undefined;
  });

  await t.test("GET /api/insights", async () => {
    const response = await fetch(`${app.baseUrl}/api/insights?month=${monthQuery}`);
    assert.equal(response.status, 200);
    assert.equal(typeof (await response.json()).totalEarnings, "number");
  });
});
