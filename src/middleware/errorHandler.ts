import { Request, Response, NextFunction } from "express";
import { z, ZodError } from "zod";

z.config(z.locales.pt());

export class AppError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Recurso não encontrado") {
    super(404, message);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Não autorizado") {
    super(401, message);
  }
}

export class BadRequestError extends AppError {
  constructor(message = "Dados inválidos") {
    super(400, message);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Conflito com o estado atual do recurso") {
    super(409, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Acesso negado") {
    super(403, message);
  }
}

export class PreconditionFailedError extends AppError {
  constructor(message = "A jornada foi alterada por outra operação. Atualize os dados e tente novamente.") {
    super(412, message);
  }
}

export class PreconditionRequiredError extends AppError {
  constructor(message = "Envie o ETag atual no cabeçalho If-Match.") {
    super(428, message);
  }
}

function titleForStatus(status: number): string {
  const titles: Record<number, string> = {
    400: "Dados inválidos",
    401: "Não autenticado",
    403: "Acesso negado",
    404: "Recurso não encontrado",
    409: "Conflito",
    412: "Pré-condição falhou",
    428: "Pré-condição necessária",
    500: "Erro interno do servidor",
  };

  return titles[status] ?? (status >= 500 ? "Erro interno do servidor" : "Erro na solicitação");
}

function sendProblem(
  req: Request,
  res: Response,
  status: number,
  detail: string,
  errors?: Array<{ field: string; message: string }>,
): void {
  const body: Record<string, unknown> = {
    type: "about:blank",
    title: titleForStatus(status),
    status,
    detail,
    instance: req.path || req.originalUrl.split("?")[0],
  };

  if (errors) body.errors = errors;

  res.status(status).type("application/problem+json").json(body);
}

export function errorHandler(err: Error, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ZodError) {
    sendProblem(req, res, 400, "Revise os campos informados.", err.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    })));
    return;
  }

  if (err instanceof AppError) {
    const detail = err.statusCode >= 500 ? "Ocorreu um erro inesperado." : err.message;
    sendProblem(req, res, err.statusCode, detail);
    return;
  }

  console.error("Erro inesperado:", err);
  sendProblem(req, res, 500, "Ocorreu um erro inesperado.");
}
