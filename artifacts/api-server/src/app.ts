import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { randomBytes } from "node:crypto";
import cors from "cors";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { isDemoAccountRequest } from "./lib/supabase-auth";

const app: Express = express();
app.set("trust proxy", 1);
const allowedWebOrigins = new Set([
  "https://autocontentstudio.site",
  "https://www.autocontentstudio.site",
]);
// SESSION_SECRET signs the app's cookies. Supabase validates access tokens through
// its Auth API, so JWT_SECRET is not a substitute for the cookie-signing secret.
const sessionSecret =
  process.env.SESSION_SECRET?.trim() ||
  process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
  randomBytes(32).toString("base64url");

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
          allowed = parsedOrigin.protocol === "https:" && parsedOrigin.hostname.endsWith(".netlify.app");
          if (
            !allowed &&
            process.env.NODE_ENV !== "production" &&
            (parsedOrigin.hostname === "localhost" || parsedOrigin.hostname === "127.0.0.1")
          ) {
            allowed = true;
          }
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

app.use("/api", (req, res, next) => {
  const pathname = req.originalUrl.split("?", 1)[0].replace(/^\/api(?=\/|$)/, "");
  const isMutation = ["POST", "PUT", "PATCH", "DELETE"].includes(req.method);
  if (!isMutation || pathname === "/auth" || pathname.startsWith("/auth/")) {
    next();
    return;
  }
  void isDemoAccountRequest(req).then((isDemo) => {
    if (isDemo) {
      res.status(403).json({
        error: "Demo Mode is view-only. Changes are disabled for this account.",
      });
      return;
    }
    next();
  }).catch(next);
});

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
