import { createClerkClient } from "@clerk/clerk-sdk-node";
import { verifyToken } from "@clerk/backend";
import { Request, Response, NextFunction } from "express";
import { UnauthorizedError } from "./errorHandler";
import { db } from "../db/client";

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

const clerk = createClerkClient({
  secretKey: process.env.CLERK_SECRET_KEY!,
});

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const testAuthMiddleware = req.app.locals.testAuthMiddleware;
  if (process.env.NODE_ENV === "test" && typeof testAuthMiddleware === "function") {
    testAuthMiddleware(req, res, next);
    return;
  }

  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return next(new UnauthorizedError());
  }

  const token = authHeader.split(" ")[1];

  try {
    const payload = await verifyToken(token, {
      issuer: process.env.CLERK_ISSUER_URL!,
      secretKey: process.env.CLERK_SECRET_KEY!,
      clockSkewInMs: 60000,
    });
    const result = await db.query("SELECT id FROM users WHERE clerk_id = $1", [payload.sub]);
    req.userId = result.rows[0]?.id;
    next();
  } catch (error) {
    next(new UnauthorizedError());
  }
}
