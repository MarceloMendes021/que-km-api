const assert = require("node:assert/strict");
const { test } = require("node:test");
const Module = require("node:module");
const path = require("node:path");

process.env.NODE_ENV = "production";
process.env.CLERK_ISSUER_URL = "https://clerk.example.test";
process.env.CLERK_SECRET_KEY = "test-secret";

let verifyToken;
let queryDatabase;
const clerkBackendStub = {
  verifyToken: (...args) => verifyToken(...args),
};
const databaseStub = {
  query: (...args) => queryDatabase(...args),
};
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "@clerk/backend") return clerkBackendStub;
  if (request === "../db/client") return { db: databaseStub };
  return originalLoad.call(this, request, parent, isMain);
};

const { requireAuth } = require("../../dist/middleware/auth.js");
Module._load = originalLoad;

function createRequest(authorization = "Bearer test-token") {
  return {
    app: { locals: {} },
    headers: authorization ? { authorization } : {},
  };
}

test("requireAuth separates token and user lookup failures", async (t) => {
  await t.test("rejects an invalid token as unauthorized", async () => {
    verifyToken = async () => {
      throw new Error("Invalid token");
    };
    queryDatabase = async () => {
      throw new Error("The database must not be queried for an invalid token");
    };

    let nextError;
    await requireAuth(createRequest(), {}, (error) => {
      nextError = error;
    });

    assert.equal(nextError.statusCode, 401);
  });

  await t.test("rejects a valid token without a matching user", async () => {
    verifyToken = async () => ({ sub: "clerk-user-id" });
    queryDatabase = async () => ({ rows: [] });

    let nextError;
    await requireAuth(createRequest(), {}, (error) => {
      nextError = error;
    });

    assert.equal(nextError.statusCode, 401);
  });

  await t.test("preserves database failures instead of returning unauthorized", async () => {
    verifyToken = async () => ({ sub: "clerk-user-id" });
    const databaseError = new Error("Database unavailable");
    queryDatabase = async () => {
      throw databaseError;
    };

    let nextError;
    await requireAuth(createRequest(), {}, (error) => {
      nextError = error;
    });

    assert.equal(nextError, databaseError);
  });

  await t.test("sets the internal user ID for an authenticated user", async () => {
    verifyToken = async () => ({ sub: "clerk-user-id" });
    queryDatabase = async () => ({ rows: [{ id: "internal-user-id" }] });
    const request = createRequest();
    let nextCalled = false;

    await requireAuth(request, {}, (error) => {
      assert.equal(error, undefined);
      nextCalled = true;
    });

    assert.equal(request.userId, "internal-user-id");
    assert.equal(nextCalled, true);
  });
});
