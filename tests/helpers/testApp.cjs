const { once } = require("node:events");
const http = require("node:http");

let databasePoolClosed = false;

function createTestAuthMiddleware(userId) {
  if (!userId) {
    throw new Error("A test user ID is required to create the test app.");
  }

  return (req, _res, next) => {
    req.userId = userId;
    next();
  };
}

async function startTestApp({ userId }) {
  if (!process.env.TEST_DATABASE_URL) {
    throw new Error("TEST_DATABASE_URL must be configured before starting the test app.");
  }

  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

  const { createApp } = require("../../dist/app.js");
  const { db } = require("../../dist/db/client.js");
  const server = http.createServer(
    createApp({ authMiddleware: createTestAuthMiddleware(userId) }),
  );

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("The test HTTP server did not expose a TCP address.");
  }

  let closed = false;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: async () => {
      if (closed) return;
      closed = true;
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
      if (!databasePoolClosed) {
        databasePoolClosed = true;
        await db.end();
      }
    },
  };
}

module.exports = { createTestAuthMiddleware, startTestApp };
