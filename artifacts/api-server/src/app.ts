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
app.use(express.json());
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
    req.log.error({ errorName }, "API request failed");
    res.status(503).json({ error: "Service temporarily unavailable. Please try again." });
  },
);

export default app;
