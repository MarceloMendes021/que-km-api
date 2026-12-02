import express from "express";
import { RequestHandler } from "express";
import cors from "cors";
import { apiRouter, webhooksRouter } from "./routes/index";
import { errorHandler } from "./middleware/errorHandler";
import swaggerUi from "swagger-ui-express";
import { swaggerSpec } from "./config/swagger";

type AppOptions = {
  authMiddleware?: RequestHandler;
};

export function createApp({ authMiddleware }: AppOptions = {}) {
  if (authMiddleware && process.env.NODE_ENV !== "test") {
    throw new Error("A custom authentication middleware can only be injected in test mode.");
  }

  const app = express();

  if (authMiddleware) {
    app.locals.testAuthMiddleware = authMiddleware;
  }

  app.use(
    cors({
      origin: process.env.ALLOWED_ORIGINS?.split(",") || "*",
      exposedHeaders: ["ETag"],
    }),
  );

  app.use("/webhooks", express.raw({ type: "application/json" }));
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", project: "que-km-api" });
  });

  app.use("/docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));

  app.use("/webhooks", webhooksRouter);
  app.use("/api", apiRouter);

  app.use(errorHandler);

  return app;
}

const app = createApp();
export default app;
