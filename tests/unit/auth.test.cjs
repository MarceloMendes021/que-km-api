const assert = require("node:assert/strict");
const { test } = require("node:test");
const Module = require("node:module");
const path = require("node:path");

process.env.NODE_ENV = "production";
process.env.CLERK_ISSUER_URL = "https://clerk.example.test";
process.env.CLERK_SECRET_KEY = "test-secret";

let verifyToken;
let findInternalIdByClerkId;
let databaseCalls = 0;
let repositoryCalls = 0;
const clerkBackendStub = {
  verifyToken: (...args) => verifyToken(...args),
};
const databaseStub = {
  query: async () => {
    databaseCalls += 1;
    throw new Error("requireAuth must not query the database directly");
  },
};
const userRepositoryStub = {
  findInternalIdByClerkId: (...args) => {
    repositoryCalls += 1;
    return findInternalIdByClerkId(...args);
  },
};
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "@clerk/backend") return clerkBackendStub;
  if (request === "../db/client") return { db: databaseStub };
  if (request === "../repositories/userRepository") return userRepositoryStub;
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
    databaseCalls = 0;
    repositoryCalls = 0;
    verifyToken = async () => {
      throw new Error("Invalid token");
    };
    let nextError;
    await requireAuth(createRequest(), {}, (error) => {
      nextError = error;
    });

    assert.equal(nextError.statusCode, 401);
    assert.equal(databaseCalls, 0);
    assert.equal(repositoryCalls, 0);
  });

  await t.test("rejects a valid token without a matching user", async () => {
    databaseCalls = 0;
    repositoryCalls = 0;
    verifyToken = async () => ({ sub: "clerk-user-id" });
    findInternalIdByClerkId = async (clerkUserId) => {
      assert.equal(clerkUserId, "clerk-user-id");
      return null;
    };

    let nextError;
    await requireAuth(createRequest(), {}, (error) => {
      nextError = error;
    });

    assert.equal(nextError.statusCode, 401);
    assert.equal(databaseCalls, 0);
    assert.equal(repositoryCalls, 1);
  });

  await t.test("preserves database failures instead of returning unauthorized", async () => {
    databaseCalls = 0;
    repositoryCalls = 0;
    verifyToken = async () => ({ sub: "clerk-user-id" });
    const databaseError = new Error("Database unavailable");
    findInternalIdByClerkId = async () => {
      throw databaseError;
    };

    let nextError;
    await requireAuth(createRequest(), {}, (error) => {
      nextError = error;
    });

    assert.equal(nextError, databaseError);
    assert.equal(databaseCalls, 0);
    assert.equal(repositoryCalls, 1);
  });

  await t.test("sets the internal user ID for an authenticated user", async () => {
    databaseCalls = 0;
    repositoryCalls = 0;
    verifyToken = async () => ({ sub: "clerk-user-id" });
    findInternalIdByClerkId = async (clerkUserId) => {
      assert.equal(clerkUserId, "clerk-user-id");
      return { id: "internal-user-id" };
    };
    const request = createRequest();
    let nextCalled = false;

    await requireAuth(request, {}, (error) => {
      assert.equal(error, undefined);
      nextCalled = true;
    });

    assert.equal(request.userId, "internal-user-id");
    assert.equal(nextCalled, true);
    assert.equal(databaseCalls, 0);
    assert.equal(repositoryCalls, 1);
  });
});
