import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Router, type IRouter, type RequestHandler } from "express";
import type { DatabaseSync } from "node:sqlite";

const router: IRouter = Router();
const DEV_USER_ID = "dev-user-1";
const DEV_WORKSPACE_ID = "dev-workspace-1";
const databasePath = resolve(
  process.env.ACS_DEV_SANDBOX_PATH?.trim() ||
    resolve(process.cwd(), ".dev-sandbox", "dev-mode.sqlite"),
);
let databasePromise: Promise<DatabaseSync> | undefined;

function isDevSandboxEnabled() {
  return process.env.NODE_ENV === "development" &&
    process.env.ACS_DEV_SANDBOX_ENABLED === "true" &&
    process.env.NETLIFY !== "true";
}

function getDatabase(): Promise<DatabaseSync> {
  if (databasePromise) return databasePromise;
  databasePromise = (async () => {
    const { DatabaseSync } = await import("node:sqlite");
    mkdirSync(dirname(databasePath), { recursive: true });
    const database = new DatabaseSync(databasePath);
    database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS dev_users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_workspaces (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES dev_users(id),
      name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_posts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES dev_users(id),
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      title TEXT NOT NULL,
      caption TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('scheduled', 'posted', 'failed')),
      scheduled_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    INSERT OR IGNORE INTO dev_users (id, email)
      VALUES ('dev-user-1', 'dev-user-1@localhost');
    INSERT OR IGNORE INTO dev_workspaces (id, user_id, name)
      VALUES ('dev-workspace-1', 'dev-user-1', 'My Business');
  `);
    return database;
  })();
  return databasePromise;
}

const requireDevSandbox: RequestHandler = (req, res, next) => {
  if (!isDevSandboxEnabled()) {
    res.sendStatus(404);
    return;
  }
  if (req.get("x-acs-dev-session") !== DEV_USER_ID) {
    res.status(401).json({ error: "Development session required." });
    return;
  }
  next();
};

router.use("/dev-sandbox", requireDevSandbox);

router.get("/dev-sandbox/dashboard", async (_req, res, next) => {
  try {
  const db = await getDatabase();
  const count = (status: string) => {
    const row = db.prepare(
      "SELECT COUNT(*) AS value FROM dev_posts WHERE user_id = ? AND status = ?",
    ).get(DEV_USER_ID, status) as { value: number };
    return Number(row.value);
  };
  const posts = db.prepare(`
    SELECT id, title, caption, status, scheduled_at AS scheduledAt, created_at AS createdAt
    FROM dev_posts
    WHERE user_id = ? AND workspace_id = ?
    ORDER BY created_at DESC
    LIMIT 10
  `).all(DEV_USER_ID, DEV_WORKSPACE_ID);
  res.json({
    userId: DEV_USER_ID,
    workspaceId: DEV_WORKSPACE_ID,
    workspaceName: "My Business",
    summary: {
      drafts: count("draft"),
      needsReview: 0,
      scheduled: count("scheduled"),
      publishedThisMonth: count("posted"),
      failed: count("failed"),
    },
    posts,
  });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/posts", async (req, res, next) => {
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  const caption = typeof req.body?.caption === "string" ? req.body.caption.trim() : "";
  if (!caption || caption.length > 4000) {
    res.status(400).json({ error: "Add a caption up to 4,000 characters." });
    return;
  }
  const now = new Date();
  const post = {
    id: randomUUID(),
    title: (title || "Development test post").slice(0, 120),
    caption,
    status: "scheduled" as const,
    scheduledAt: new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
    createdAt: now.toISOString(),
  };
  try {
  const db = await getDatabase();
  db.prepare(`
    INSERT INTO dev_posts (id, user_id, workspace_id, title, caption, status, scheduled_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    post.id,
    DEV_USER_ID,
    DEV_WORKSPACE_ID,
    post.title,
    post.caption,
    post.status,
    post.scheduledAt,
    post.createdAt,
  );
  res.status(201).json(post);
  } catch (error) {
    next(error);
  }
});

export default router;
