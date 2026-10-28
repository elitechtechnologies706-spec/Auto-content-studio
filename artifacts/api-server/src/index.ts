import app from "./app";
import { startContentScheduler } from "./lib/content-scheduler";
import { logger } from "./lib/logger";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  const isolatedDevSandbox = process.env["NODE_ENV"] === "development" &&
    process.env["ACS_DEV_SANDBOX_ENABLED"] === "true" &&
    process.env["NETLIFY"] !== "true";
  if (isolatedDevSandbox) {
    logger.info("Content scheduler disabled while isolated development sandbox is active");
  } else {
    startContentScheduler();
  }
});
