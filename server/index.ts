import "dotenv/config";
import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { registerDeploymentAutomationRoutes } from "./deployment-automation";
import { serveStatic } from "./static";
import { createServer } from "http";

process.on("uncaughtException", (err) => {
  console.error("Uncaught Exception:", err);
});
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled Rejection:", reason);
});

const app = express();
const httpServer = createServer(app);

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

app.use(
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false }));

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      log(`${req.method} ${path} ${res.statusCode} in ${duration}ms`);
    }
  });

  next();
});

import { setupDbSchema } from "./db";
import { syncDatabaseSchema } from "./sync";
import { seedIfEmpty } from "./seed";

function envFlag(name: string, defaultValue: boolean) {
  const value = process.env[name];
  if (value == null) return defaultValue;
  return value.toLowerCase() === "true";
}

(async () => {
  // 1. Ensure the schema exists
  await setupDbSchema();

  // 2. Sync the schema with Drizzle only when explicitly enabled.
  if (envFlag("ENABLE_DB_SYNC", false)) {
    await syncDatabaseSchema();
  } else {
    log("Skipping database schema synchronization (ENABLE_DB_SYNC=false)", "database");
  }

  await registerRoutes(httpServer, app);
  registerDeploymentAutomationRoutes(app);

  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    console.error("Internal Server Error:", err);

    if (res.headersSent) {
      return next(err);
    }

    return res.status(status).json({ message });
  });

  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  const port = Number(process.env.PORT) || 5000;
  httpServer.listen(
    {
      port,
      host: "0.0.0.0",
    },
    () => {
      log(`serving on port ${port}`);
      if (envFlag("AUTO_SEED_ON_STARTUP", process.env.NODE_ENV !== "production")) {
        seedIfEmpty().catch((err) => {
          console.error("Seed failed (non-fatal):", err);
        });
      } else {
        log("Skipping sample data seed (AUTO_SEED_ON_STARTUP=false)", "seed");
      }
    },
  );
})();
