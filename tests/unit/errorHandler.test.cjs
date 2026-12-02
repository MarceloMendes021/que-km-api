const assert = require("node:assert/strict");
const { test } = require("node:test");
const { z } = require("zod");
const { AppError, ConflictError, errorHandler } = require("../../dist/middleware/errorHandler.js");

function createResponse() {
  return {
    statusCode: 200,
    contentType: undefined,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    type(value) {
      this.contentType = value;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
  };
}

test("errorHandler returns RFC 9457 Problem Details", async (t) => {
  await t.test("validation errors return HTTP 400 and field details", () => {
    const result = z.object({ start_odometer: z.number() }).safeParse({ start_odometer: "invalid" });
    assert.equal(result.success, false);

    const response = createResponse();
    errorHandler(result.error, { originalUrl: "/api/workdays" }, response, () => {});

    assert.equal(response.statusCode, 400);
    assert.equal(response.contentType, "application/problem+json");
    assert.deepEqual(response.body, {
      type: "about:blank",
      title: "Dados inválidos",
      status: 400,
      detail: "Revise os campos informados.",
      instance: "/api/workdays",
      errors: [{ field: "start_odometer", message: "Tipo inválido: esperado número, recebido string" }],
    });
  });

  await t.test("application errors preserve their HTTP status without internal data", () => {
    const response = createResponse();
    errorHandler(new AppError(404, "Jornada não encontrada"), { originalUrl: "/api/workdays/123" }, response, () => {});

    assert.equal(response.statusCode, 404);
    assert.equal(response.contentType, "application/problem+json");
    assert.deepEqual(response.body, {
      type: "about:blank",
      title: "Recurso não encontrado",
      status: 404,
      detail: "Jornada não encontrada",
      instance: "/api/workdays/123",
    });
  });

  await t.test("conflict errors return HTTP 409 Problem Details", () => {
    const response = createResponse();
    errorHandler(new ConflictError("A chave já foi usada com outros dados."), { originalUrl: "/api/expenses" }, response, () => {});

    assert.equal(response.statusCode, 409);
    assert.equal(response.contentType, "application/problem+json");
    assert.equal(response.body.status, 409);
    assert.equal(response.body.detail, "A chave já foi usada com outros dados.");
  });

  await t.test("unexpected errors return a generic problem", () => {
    const originalError = console.error;
    console.error = () => {};
    try {
      const response = createResponse();
      errorHandler(new Error("private SQL and credentials"), { originalUrl: "/api/workdays" }, response, () => {});

      assert.equal(response.statusCode, 500);
      assert.equal(response.contentType, "application/problem+json");
      assert.equal(response.body.title, "Erro interno do servidor");
      assert.equal(response.body.status, 500);
      assert.equal(response.body.detail, "Ocorreu um erro inesperado.");
      assert.equal(response.body.instance, "/api/workdays");
      assert.equal(JSON.stringify(response.body).includes("private SQL"), false);
    } finally {
      console.error = originalError;
    }
  });
});
