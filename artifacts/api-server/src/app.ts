import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();
app.set("trust proxy", 1);
const allowedWebOrigins = new Set([
  "https://autocontentstudio.site",
  "https://www.autocontentstudio.site",
]);
const sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret) {
  throw new Error("SESSION_SECRET must be configured before the API server starts.");
}

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) {
        callback(null, false);
        return;
      }
      let allowed = allowedWebOrigins.has(origin);
      if (!allowed) {
        try {
          const parsedOrigin = new URL(origin);
          allowed =
            parsedOrigin.protocol === "https:" &&
            /\.replit\.(?:dev|app)$/.test(parsedOrigin.hostname);
        } catch {
          allowed = false;
        }
      }
      callback(null, allowed ? origin : false);
    },
    credentials: true,
  }),
);
app.use(cookieParser(sessionSecret));
app.use(express.json({
  verify(req, _res, buffer) {
    (req as Request & { rawBody?: Buffer }).rawBody = Buffer.from(buffer);
  },
}));
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);
app.use(
  (
    error: unknown,
    req: Request,
    res: Response,
    next: NextFunction,
  ): void => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const errorName = error instanceof Error ? error.name : "UnknownError";
    const errorCode =
      error && typeof error === "object" && "code" in error
        ? String((error as { code?: unknown }).code).slice(0, 40)
        : undefined;
    const errorMessage =
      error instanceof Error
        ? error.message
            .replace(/(?:https?|postgres(?:ql)?):\/\/[^\s"'<>]+/gi, "[redacted URL]")
            .slice(0, 240)
        : "Unknown failure";
    const cause =
      error && typeof error === "object" && "cause" in error
        ? (error as { cause?: unknown }).cause
        : undefined;
    const causeDetails =
      cause && typeof cause === "object"
        ? {
            causeName: "name" in cause ? String(cause.name).slice(0, 40) : undefined,
            causeCode: "code" in cause ? String(cause.code).slice(0, 40) : undefined,
            causeTable: "table" in cause ? String(cause.table).slice(0, 80) : undefined,
            causeColumn: "column" in cause ? String(cause.column).slice(0, 80) : undefined,
            causeConstraint:
              "constraint" in cause ? String(cause.constraint).slice(0, 80) : undefined,
          }
        : undefined;
    req.log.error(
      { errorName, errorCode, errorMessage, ...causeDetails },
      "API request failed",
    );
    res.status(503).json({ error: "Service temporarily unavailable. Please try again." });
  },
);

export default app;
