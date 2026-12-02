const fs = require("node:fs/promises");
const path = require("node:path");
const { Pool } = require("pg");

function getTestDatabaseUrl() {
  const value = process.env.TEST_DATABASE_URL;
  if (!value) {
    throw new Error("TEST_DATABASE_URL is required; refusing to use DATABASE_URL as a fallback.");
  }

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("TEST_DATABASE_URL must be a valid PostgreSQL connection URL.");
  }

  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, "")).toLowerCase();
  if (!databaseName.endsWith("_test")) {
    throw new Error("The database name in TEST_DATABASE_URL must end with _test.");
  }

  return value;
}

function createTestPool() {
  return new Pool({ connectionString: getTestDatabaseUrl(), ssl: false });
}

async function applyMigrations(pool = createTestPool()) {
  const migrationDirectory = path.resolve(__dirname, "../../src/db/migrations");
  const migrationFiles = (await fs.readdir(migrationDirectory))
    .filter((file) => /^\d+_.+\.sql$/.test(file))
    .sort();

  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", ["que-km-api-test-migrations"]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS test_schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    for (const name of migrationFiles) {
      const alreadyApplied = await client.query(
        "SELECT 1 FROM test_schema_migrations WHERE name = $1",
        [name],
      );
      if (alreadyApplied.rowCount) continue;

      const sql = await fs.readFile(path.join(migrationDirectory, name), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO test_schema_migrations (name) VALUES ($1)", [name]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", ["que-km-api-test-migrations"]);
    client.release();
    if (arguments.length === 0) await pool.end();
  }
}

async function createTestUser({ id, clerkId, displayName = "Test User", email } = {}) {
  if (!id || !clerkId || !email) {
    throw new Error("id, clerkId and email are required to create a test user.");
  }

  const pool = createTestPool();
  try {
    const result = await pool.query(
      `INSERT INTO users (id, clerk_id, display_name, email)
       VALUES ($1, $2, $3, $4)
       RETURNING id, clerk_id, display_name, email`,
      [id, clerkId, displayName, email],
    );
    return result.rows[0];
  } finally {
    await pool.end();
  }
}

async function deleteTestUser(id) {
  if (!id) return;

  const pool = createTestPool();
  try {
    await pool.query("DELETE FROM users WHERE id = $1", [id]);
  } finally {
    await pool.end();
  }
}

module.exports = {
  applyMigrations,
  createTestPool,
  createTestUser,
  deleteTestUser,
  getTestDatabaseUrl,
};
