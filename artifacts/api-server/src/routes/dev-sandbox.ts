import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";
import { Router, type IRouter, type RequestHandler } from "express";
import type { DatabaseSync } from "node:sqlite";
import { getDevFoundationKeyStatus, logDevFoundationKeyPresence } from "../lib/dev-foundation/config";
import { checkProviderStatus, generateContent } from "../lib/dev-foundation/ai";
import { readGenerationStats } from "../lib/dev-foundation/analytics";
import { createTrendsPack } from "../lib/dev-foundation/trends";
import { publishToFacebookPreview } from "../lib/dev-foundation/publisher";
import { processDueSchedules, startDevScheduler } from "../lib/dev-foundation/scheduler";
import {
  ensureDevFoundationSchema,
  listGenerations,
  recordSchedule,
  saveGeneration,
  writeHistoryBackup,
} from "../lib/dev-foundation/database";
import { generateThumbnail } from "../lib/dev-foundation/images";
import { allowRateLimitedRequest, logDevEvent, sanitizeTopic } from "../lib/dev-foundation/utils";

const router: IRouter = Router();
const DEV_USER_ID = "dev-user-1";
const DEV_WORKSPACE_ID = "dev-workspace-1";
const PRINT_GARAGE_WORKSPACE_ID = "dev-workspace-print-garage";
const activeWorkspaceContext = new AsyncLocalStorage<string>();
function activeWorkspaceId() {
  return activeWorkspaceContext.getStore() || DEV_WORKSPACE_ID;
}
const PLATFORMS = [
  "facebook", "instagram", "tiktok", "whatsapp", "x", "youtube", "linkedin", "google_business",
] as const;
const PLAN_LIMITS = {
  silver: { posts: 20, platforms: 3, monthly: 300_000, yearly: 3_000_000, lifetime: 3_000_000 },
  gold: { posts: 40, platforms: 6, monthly: 700_000, yearly: 7_000_000, lifetime: 7_000_000 },
  platinum: { posts: 80, platforms: 8, monthly: 2_000_000, yearly: 20_000_000, lifetime: 20_000_000 },
} as const;
type Plan = keyof typeof PLAN_LIMITS;
type BillingType = "monthly" | "yearly" | "lifetime";
const databasePath = resolve(
  process.env.ACS_DEV_SANDBOX_PATH?.trim() ||
    resolve(process.cwd(), ".dev-sandbox", "dev-mode.sqlite"),
);
const historyPath = resolve(dirname(databasePath), "history.json");
const generatedImagesPath = resolve(dirname(databasePath), "generated-images");
let databasePromise: Promise<DatabaseSync> | undefined;
const devSessionRecorded = new Set<string>();
const uploadsPath = resolve(dirname(databasePath), "uploads");
type BusinessStatus = "active" | "paused" | "deleted";

const defaultPackagePrices = {
  silver: { monthly: 300_000, yearly: 3_000_000, lifetime: 3_000_000 },
  gold: { monthly: 700_000, yearly: 7_000_000, lifetime: 7_000_000 },
  platinum: { monthly: 2_000_000, yearly: 20_000_000, lifetime: 20_000_000 },
};

function isDevSandboxEnabled() {
  return process.env.NODE_ENV === "development" &&
    process.env.ACS_DEV_SANDBOX_ENABLED === "true" &&
    process.env.NETLIFY !== "true";
}

if (isDevSandboxEnabled()) {
  logDevFoundationKeyPresence();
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
      created_at TEXT NOT NULL,
      posted_at TEXT
    );
    CREATE TABLE IF NOT EXISTS dev_brand_profiles (
      workspace_id TEXT PRIMARY KEY REFERENCES dev_workspaces(id),
      business_name TEXT NOT NULL DEFAULT 'My Business',
      logo_file_id TEXT,
      primary_color TEXT NOT NULL DEFAULT '#0F766E',
      secondary_color TEXT NOT NULL DEFAULT '#E86A2C',
      bio TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      whatsapp_number TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      products_services TEXT NOT NULL DEFAULT '',
      prices TEXT NOT NULL DEFAULT '',
      tone TEXT NOT NULL DEFAULT 'professional',
      target_audience TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_platform_accounts (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      platform TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('connected', 'needs_reconnect')),
      followers INTEGER NOT NULL DEFAULT 0,
      connected_at TEXT NOT NULL,
      UNIQUE(workspace_id, platform)
    );
    CREATE TABLE IF NOT EXISTS dev_subscriptions (
      workspace_id TEXT PRIMARY KEY REFERENCES dev_workspaces(id),
      plan TEXT,
      billing_type TEXT,
      status TEXT NOT NULL DEFAULT 'inactive' CHECK (status IN ('inactive', 'pending', 'active', 'rejected')),
      amount INTEGER,
      reference TEXT,
      selected_at TEXT,
      renewal_at TEXT
    );
    CREATE TABLE IF NOT EXISTS dev_payments (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      plan TEXT NOT NULL,
      billing_type TEXT NOT NULL,
      amount INTEGER NOT NULL,
      full_amount INTEGER NOT NULL,
      balance INTEGER NOT NULL DEFAULT 0,
      reference TEXT NOT NULL,
      proof_file_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
      rejection_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS dev_uploads (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      kind TEXT NOT NULL CHECK (kind IN ('logo', 'payment-proof', 'post-media')),
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      original_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_business_admin (
      workspace_id TEXT PRIMARY KEY REFERENCES dev_workspaces(id),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'deleted')),
      internal_note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_admin_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      system_whatsapp_number TEXT NOT NULL DEFAULT '',
      manual_momo_number TEXT NOT NULL DEFAULT '',
      airtel_momo_number TEXT NOT NULL DEFAULT '',
      package_prices_json TEXT NOT NULL DEFAULT '{}',
      reminder_7d INTEGER NOT NULL DEFAULT 0,
      reminder_1d INTEGER NOT NULL DEFAULT 0,
      pause_on_expiry INTEGER NOT NULL DEFAULT 0,
      payment_success INTEGER NOT NULL DEFAULT 0,
      pesapal_mode TEXT NOT NULL DEFAULT 'test',
      pesapal_configured INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_message_outbox (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      event_type TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'cancelled')),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_login_events (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      session_key TEXT NOT NULL UNIQUE,
      source TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_admin_audit (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      action TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_sandbox_secrets (
      name TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_whatsapp_products (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      name TEXT NOT NULL,
      price TEXT NOT NULL DEFAULT '',
      image_file_id TEXT NOT NULL,
      hide_price INTEGER NOT NULL DEFAULT 0,
      order_enabled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_whatsapp_clicks (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      product_id TEXT,
      product_name TEXT NOT NULL,
      platform TEXT NOT NULL CHECK (platform IN ('facebook', 'instagram', 'tiktok', 'direct')),
      post_id TEXT,
      sold_at TEXT,
      follow_up_opened_at TEXT,
      follow_up_sent_at TEXT,
      recipient_phone TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_post_analytics (
      post_id TEXT PRIMARY KEY REFERENCES dev_posts(id) ON DELETE CASCADE,
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      views INTEGER NOT NULL DEFAULT 0,
      likes INTEGER NOT NULL DEFAULT 0,
      comments INTEGER NOT NULL DEFAULT 0,
      orders INTEGER NOT NULL DEFAULT 0,
      ugx INTEGER NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_manual_orders (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      buyer_name TEXT NOT NULL,
      buyer_phone TEXT NOT NULL DEFAULT '',
      product TEXT NOT NULL,
      amount INTEGER NOT NULL,
      method TEXT NOT NULL DEFAULT 'Cash',
      status TEXT NOT NULL DEFAULT 'pending',
      post_approved INTEGER NOT NULL DEFAULT 0,
      follow_up_opened_at TEXT,
      follow_up_sent_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_workspace_sync_state (
      workspace_id TEXT PRIMARY KEY REFERENCES dev_workspaces(id),
      local_modified_at TEXT,
      remote_synced_at TEXT
    );
    CREATE TABLE IF NOT EXISTS dev_workspace_automation (
      workspace_id TEXT PRIMARY KEY REFERENCES dev_workspaces(id),
      autopilot_enabled INTEGER NOT NULL DEFAULT 0,
      aisha_enabled INTEGER NOT NULL DEFAULT 0,
      auto_schedule_enabled INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_post_reviews (
      post_id TEXT PRIMARY KEY REFERENCES dev_posts(id) ON DELETE CASCADE,
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      review_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (review_status IN ('pending', 'approved', 'rejected', 'changes_requested')),
      quality_score INTEGER NOT NULL DEFAULT 100,
      quality_flags_json TEXT NOT NULL DEFAULT '[]',
      change_request TEXT NOT NULL DEFAULT '',
      submitted_at TEXT NOT NULL,
      reviewed_at TEXT,
      auto_approve_at TEXT
    );
    CREATE TABLE IF NOT EXISTS dev_workflow_events (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      post_id TEXT,
      event_type TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dev_workflow_hooks (
      workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
      hook TEXT NOT NULL,
      used_at TEXT NOT NULL,
      PRIMARY KEY (workspace_id, hook)
    );
    INSERT OR IGNORE INTO dev_users (id, email)
      VALUES ('dev-user-1', 'dev-user-1@localhost');
    INSERT OR IGNORE INTO dev_workspaces (id, user_id, name)
      VALUES ('dev-workspace-1', 'dev-user-1', 'My Business');
    INSERT OR IGNORE INTO dev_workspaces (id, user_id, name)
      VALUES ('dev-workspace-print-garage', 'dev-user-1', 'Print Garage');
  `);
    ensureDevFoundationSchema(database);
    database.prepare(`
      INSERT OR IGNORE INTO dev_sandbox_secrets (name, value) VALUES ('media_signing_secret', ?)
    `).run(randomBytes(32).toString("hex"));
    mkdirSync(uploadsPath, { recursive: true });
    mkdirSync(generatedImagesPath, { recursive: true });
    const existingPostColumns = new Set(
      (database.prepare("PRAGMA table_info(dev_posts)").all() as Array<{ name: string }>).map((column) => column.name),
    );
    if (!existingPostColumns.has("platforms_json")) {
      database.exec("ALTER TABLE dev_posts ADD COLUMN platforms_json TEXT NOT NULL DEFAULT '[]'");
    }
    if (!existingPostColumns.has("formats_json")) {
      database.exec("ALTER TABLE dev_posts ADD COLUMN formats_json TEXT NOT NULL DEFAULT '{}'");
    }
    if (!existingPostColumns.has("media_file_id")) {
      database.exec("ALTER TABLE dev_posts ADD COLUMN media_file_id TEXT");
    }
    if (!existingPostColumns.has("is_billable")) {
      database.exec("ALTER TABLE dev_posts ADD COLUMN is_billable INTEGER NOT NULL DEFAULT 0");
    }
    if (!existingPostColumns.has("posted_at")) {
      database.exec("ALTER TABLE dev_posts ADD COLUMN posted_at TEXT");
    }
    const clickColumns = new Set(
      (database.prepare("PRAGMA table_info(dev_whatsapp_clicks)").all() as Array<{ name: string }>).map((column) => column.name),
    );
    if (!clickColumns.has("follow_up_opened_at")) {
      database.exec("ALTER TABLE dev_whatsapp_clicks ADD COLUMN follow_up_opened_at TEXT");
    }
    if (!clickColumns.has("follow_up_sent_at")) {
      database.exec("ALTER TABLE dev_whatsapp_clicks ADD COLUMN follow_up_sent_at TEXT");
    }
    if (!clickColumns.has("recipient_phone")) {
      database.exec("ALTER TABLE dev_whatsapp_clicks ADD COLUMN recipient_phone TEXT NOT NULL DEFAULT ''");
    }
    const paymentTable = database.prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'dev_payments'",
    ).get() as { sql: string } | undefined;
    if (paymentTable && !paymentTable.sql.includes("'refunded'")) {
      database.exec(`
        BEGIN;
        ALTER TABLE dev_payments RENAME TO dev_payments_legacy;
        CREATE TABLE dev_payments (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES dev_workspaces(id),
          plan TEXT NOT NULL,
          billing_type TEXT NOT NULL,
          amount INTEGER NOT NULL,
          full_amount INTEGER NOT NULL,
          balance INTEGER NOT NULL DEFAULT 0,
          reference TEXT NOT NULL,
          proof_file_id TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected', 'refunded')),
          rejection_reason TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          reviewed_at TEXT
        );
        INSERT INTO dev_payments (
          id, workspace_id, plan, billing_type, amount, full_amount, balance,
          reference, proof_file_id, status, rejection_reason, created_at, reviewed_at
        )
        SELECT id, workspace_id, plan, billing_type, amount, full_amount, balance,
          reference, proof_file_id, status, rejection_reason, created_at, reviewed_at
        FROM dev_payments_legacy;
        DROP TABLE dev_payments_legacy;
        COMMIT;
      `);
    }
    const paymentColumns = new Set(
      (database.prepare("PRAGMA table_info(dev_payments)").all() as Array<{ name: string }>).map((column) => column.name),
    );
    if (!paymentColumns.has("payment_method")) {
      database.exec("ALTER TABLE dev_payments ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'mtn_momo'");
    }
    if (!paymentColumns.has("reconciliation_status")) {
      database.exec("ALTER TABLE dev_payments ADD COLUMN reconciliation_status TEXT NOT NULL DEFAULT 'needs_review'");
    }
    const now = new Date().toISOString();
    database.prepare(`
      INSERT OR IGNORE INTO dev_business_admin (workspace_id, status, updated_at)
      VALUES (?, 'active', ?)
    `).run(DEV_WORKSPACE_ID, now);
    database.prepare(`
      INSERT OR IGNORE INTO dev_admin_settings (id, package_prices_json, updated_at)
      VALUES (1, ?, ?)
    `).run(JSON.stringify(defaultPackagePrices), now);
    const adminSettingsColumns = new Set(
      (database.prepare("PRAGMA table_info(dev_admin_settings)").all() as Array<{ name: string }>).map((column) => column.name),
    );
    const brandColumns = new Set(
      (database.prepare("PRAGMA table_info(dev_brand_profiles)").all() as Array<{ name: string }>).map((column) => column.name),
    );
    if (!brandColumns.has("whatsapp_number")) {
      database.exec("ALTER TABLE dev_brand_profiles ADD COLUMN whatsapp_number TEXT NOT NULL DEFAULT ''");
    }
    const adminSettingMigrations: Array<[string, string]> = [
      ["system_whatsapp_number", "ALTER TABLE dev_admin_settings ADD COLUMN system_whatsapp_number TEXT NOT NULL DEFAULT ''"],
      ["manual_momo_number", "ALTER TABLE dev_admin_settings ADD COLUMN manual_momo_number TEXT NOT NULL DEFAULT ''"],
      ["airtel_momo_number", "ALTER TABLE dev_admin_settings ADD COLUMN airtel_momo_number TEXT NOT NULL DEFAULT ''"],
      ["package_prices_json", "ALTER TABLE dev_admin_settings ADD COLUMN package_prices_json TEXT NOT NULL DEFAULT '{}'"],
      ["reminder_7d", "ALTER TABLE dev_admin_settings ADD COLUMN reminder_7d INTEGER NOT NULL DEFAULT 0"],
      ["reminder_1d", "ALTER TABLE dev_admin_settings ADD COLUMN reminder_1d INTEGER NOT NULL DEFAULT 0"],
      ["pause_on_expiry", "ALTER TABLE dev_admin_settings ADD COLUMN pause_on_expiry INTEGER NOT NULL DEFAULT 0"],
      ["payment_success", "ALTER TABLE dev_admin_settings ADD COLUMN payment_success INTEGER NOT NULL DEFAULT 0"],
      ["pesapal_mode", "ALTER TABLE dev_admin_settings ADD COLUMN pesapal_mode TEXT NOT NULL DEFAULT 'test'"],
      ["pesapal_configured", "ALTER TABLE dev_admin_settings ADD COLUMN pesapal_configured INTEGER NOT NULL DEFAULT 0"],
    ];
    for (const [column, sql] of adminSettingMigrations) {
      if (!adminSettingsColumns.has(column)) database.exec(sql);
    }
    database.prepare(`
      UPDATE dev_admin_settings SET package_prices_json = ? WHERE id = 1 AND package_prices_json = '{}'
    `).run(JSON.stringify(defaultPackagePrices));
    database.prepare(`
      INSERT OR IGNORE INTO dev_brand_profiles (workspace_id, business_name, updated_at)
      VALUES (?, 'My Business', ?)
    `).run(DEV_WORKSPACE_ID, new Date().toISOString());
    for (const workspaceId of [DEV_WORKSPACE_ID, PRINT_GARAGE_WORKSPACE_ID]) {
      database.prepare(`
        INSERT OR IGNORE INTO dev_workspace_automation (workspace_id, updated_at)
        VALUES (?, ?)
      `).run(workspaceId, new Date().toISOString());
    }
    database.prepare(`
      INSERT OR IGNORE INTO dev_subscriptions (workspace_id, status)
      VALUES (?, 'inactive')
    `).run(DEV_WORKSPACE_ID);
    database.prepare(`
      INSERT OR IGNORE INTO dev_brand_profiles (
        workspace_id, business_name, bio, phone, whatsapp_number, location,
        products_services, prices, tone, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'professional', ?)
    `).run(
      PRINT_GARAGE_WORKSPACE_ID,
      "Print Garage / Brimas Media",
      "Nice & Clean — No Congestion. Payment is required before work begins; no credit.",
      "256781155288",
      "256781155288",
      "Print Garage, Kampala | Brimas Media",
      "Banner, T-Shirt, Overall, Large Format, Business Card, Branding",
      "Banner — UGX 17,700/m (per meter)\nT-Shirt — UGX 29,500 (per piece)\nOverall — UGX 70,800 (incl. VAT)\nLarge Format — UGX 17,700/m (per meter)\nBusiness Card — UGX 25,000 (per 100 pcs)\nBranding — Ask for Quote",
      now,
    );
    database.prepare(`
      INSERT OR IGNORE INTO dev_subscriptions (workspace_id, status)
      VALUES (?, 'inactive')
    `).run(PRINT_GARAGE_WORKSPACE_ID);
    database.prepare(`
      INSERT OR IGNORE INTO dev_business_admin (workspace_id, status, updated_at)
      VALUES (?, 'active', ?)
    `).run(PRINT_GARAGE_WORKSPACE_ID, now);
    const printGarageServices = [
      ["Banner", "UGX 17,700/m · per meter"],
      ["T-Shirt", "UGX 29,500 · per piece"],
      ["Overall", "UGX 70,800 · incl. VAT"],
      ["Large Format", "UGX 17,700/m · per meter"],
      ["Business Card", "UGX 25,000 · per 100 pcs"],
      ["Branding", "Ask for Quote"],
    ] as const;
    const seedService = database.prepare(`
      INSERT OR IGNORE INTO dev_whatsapp_products (
        id, workspace_id, name, price, image_file_id, hide_price, order_enabled, created_at, updated_at
      ) VALUES (?, ?, ?, ?, '', 0, 0, ?, ?)
    `);
    for (const [index, [name, price]] of printGarageServices.entries()) {
      const id = `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
      seedService.run(id, PRINT_GARAGE_WORKSPACE_ID, name, price, now, now);
    }
    return database;
  })();
  return databasePromise;
}

type OutputLanguage = "English" | "Luganda" | "Swahili" | "French" | "Spanish";
const OUTPUT_LANGUAGES: OutputLanguage[] = ["English", "Luganda", "Swahili", "French", "Spanish"];

function parseOutputLanguage(value: unknown): OutputLanguage {
  return OUTPUT_LANGUAGES.includes(value as OutputLanguage) ? value as OutputLanguage : "English";
}

async function createGeneratedPack(
  topic: string,
  workspaceId: string,
  language: OutputLanguage = "English",
  includeEmoji = false,
) {
  const database = await getDatabase();
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const [ai, images] = await Promise.all([
    generateContent(topic, { language, includeEmoji }),
    generateThumbnail(topic, id, workspaceId, generatedImagesPath),
  ]);
  const result = { id, workspaceId, topic, ai, images, createdAt };
  saveGeneration(database, historyPath, {
    id,
    workspaceId,
    topic,
    caption: ai.captions[0] || ai.hook,
    thumbnailUrl: images.images[0]?.url || "",
    providerUsed: `ai:${ai.provider_used};images:${images.provider_used}`,
    createdAt,
    result,
  });
  return result;
}

if (isDevSandboxEnabled()) startDevScheduler(getDatabase);

const requireDevSandbox: RequestHandler = (req, res, next) => {
  if (!isDevSandboxEnabled()) {
    res.sendStatus(404);
    return;
  }
  // This router is backed only by the isolated local SQLite sandbox. It is
  // intentionally open for local feature testing; production never mounts it.
  const path = req.path;
  const adminBusinessMatch = path.match(/\/dev-sandbox\/admin\/businesses\/([^/]+)/) ||
    path.match(/\/admin\/businesses\/([^/]+)/);
  const pathWorkspaceId = adminBusinessMatch?.[1] && adminBusinessMatch[1] !== "bulk"
    ? decodeURIComponent(adminBusinessMatch[1])
    : "";
  const requestedWorkspaceId = pathWorkspaceId ||
    req.get("x-acs-dev-workspace") ||
    (typeof req.query.workspace === "string" ? req.query.workspace : "") ||
    DEV_WORKSPACE_ID;
  if (!/^[a-z0-9-]{1,80}$/i.test(requestedWorkspaceId)) {
    res.status(400).json({ error: "Choose a valid development workspace." });
    return;
  }
  void getDatabase().then((database) => {
    const owner = database.prepare(
      "SELECT id FROM dev_workspaces WHERE id = ? AND user_id = ?",
    ).get(requestedWorkspaceId, DEV_USER_ID);
    if (!owner) {
      res.status(404).json({ error: "This local development workspace was not found." });
      return;
    }
    activeWorkspaceContext.run(requestedWorkspaceId, () => next());
  }).catch(next);
};

router.use("/dev-sandbox", requireDevSandbox);
router.use([
  "/generate", "/generate-bulk", "/generate-calendar", "/generate-series", "/regenerate",
  "/history", "/templates", "/schedule", "/schedules", "/schedule-all", "/post-now", "/stats", "/trends",
], requireDevSandbox);

router.get("/health", async (_req, res) => {
  if (!isDevSandboxEnabled()) {
    res.sendStatus(404);
    return;
  }
  try {
    await getDatabase();
    res.json({
      status: "ok",
      keys_present: getDevFoundationKeyStatus(),
      db_status: "ok",
    });
  } catch {
    res.status(503).json({
      status: "degraded",
      keys_present: getDevFoundationKeyStatus(),
      db_status: "unavailable",
    });
  }
});

router.get("/dev/provider-status", async (_req, res) => {
  if (!isDevSandboxEnabled()) {
    res.sendStatus(404);
    return;
  }
  try {
    res.json(await checkProviderStatus());
  } catch {
    const keys = getDevFoundationKeyStatus();
    res.json({
      gemini: { status: "fail", status_code: 0 },
      groq: { status: "fail", status_code: 0 },
      pollinations: { configured: keys.POLLINATIONS_KEY },
      hf: { configured: keys.HF_TOKEN },
    });
  }
});

router.post("/generate", async (req, res, next) => {
  if (!isDevSandboxEnabled()) {
    res.sendStatus(404);
    return;
  }
  const rateLimitKey = req.ip || "local";
  if (!allowRateLimitedRequest(rateLimitKey)) {
    res.status(429).json({ error: "Too many generation requests. Try again shortly." });
    return;
  }
  logDevEvent("generation_requested");
  const topic = sanitizeTopic(req.body?.topic);
  if (!topic) {
    res.status(400).json({ error: "Enter a short topic to generate content." });
    return;
  }
  try {
    const generation = await createGeneratedPack(
      topic,
      activeWorkspaceId(),
      parseOutputLanguage(req.body?.language),
      req.body?.includeEmoji === true,
    );
    logDevEvent("generation_saved");
    res.status(201).json({ generation });
  } catch (error) {
    logDevEvent("generation_failed");
    next(error);
  }
});

router.get("/dev-sandbox/history", async (_req, res, next) => {
  try {
    const database = await getDatabase();
    const generations = listGenerations(database, activeWorkspaceId(), 100);
    res.json({ generations });
  } catch (error) {
    next(error);
  }
});

function calendarDate(offset: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offset);
  date.setUTCHours(6, 0, 0, 0);
  return date.toISOString();
}

function insertContentSchedule(
  database: DatabaseSync,
  input: {
    workspaceId: string;
    generationId?: string | null;
    topic: string;
    scheduledAt: string;
    status?: "scheduled" | "preview_only";
    content: unknown;
  },
) {
  const id = randomUUID();
  database.prepare(`
    INSERT INTO dev_content_schedules (
      id, workspace_id, generation_id, topic, scheduled_at, status, content_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.workspaceId,
    input.generationId || null,
    input.topic,
    input.scheduledAt,
    input.status || "scheduled",
    JSON.stringify(input.content),
    new Date().toISOString(),
  );
  return { id, ...input, status: input.status || "scheduled" };
}

router.post("/generate-bulk", async (req, res, next) => {
  const key = `bulk:${req.ip || "local"}`;
  if (!allowRateLimitedRequest(key, { limit: 2 })) {
    res.status(429).json({ error: "Bulk generation is temporarily rate-limited." });
    return;
  }
  const topics = Array.isArray(req.body?.topics)
    ? [...new Set((req.body.topics as unknown[]).map(sanitizeTopic).filter(Boolean))].slice(0, 3)
    : [];
  if (!topics.length) {
    res.status(400).json({ error: "Provide 1-3 topics to generate." });
    return;
  }
  try {
    const workspaceId = activeWorkspaceId();
    const language = parseOutputLanguage(req.body?.language);
    const includeEmoji = req.body?.includeEmoji === true;
    const generations = await Promise.all(
      topics.map((topic) => createGeneratedPack(topic, workspaceId, language, includeEmoji)),
    );
    res.status(201).json({ generations, max_topics: 3 });
  } catch {
    res.status(503).json({ error: "Bulk generation could not complete. Try fewer topics or retry shortly." });
  }
});

router.post("/generate-calendar", async (req, res) => {
  const niche = sanitizeTopic(req.body?.niche);
  const requestedDays = Number(req.body?.days ?? 30);
  const days = Number.isFinite(requestedDays) ? Math.max(1, Math.min(30, Math.floor(requestedDays))) : 30;
  if (!niche) {
    res.status(400).json({ error: "Enter a niche for the calendar." });
    return;
  }
  try {
    const database = await getDatabase();
    const angles = [
      "beginner overview", "frequently asked question", "step-by-step tip", "common misconception to verify",
      "behind-the-scenes idea", "short story or example", "checklist", "myth versus fact to verify",
      "quick demonstration", "audience question",
    ];
    const entries = Array.from({ length: days }, (_, index) => {
      const topic = `${niche}: ${angles[index % angles.length]} ${Math.floor(index / angles.length) ? `(${Math.floor(index / angles.length) + 1})` : ""}`.trim();
      const scheduledAt = calendarDate(index + 1);
      return insertContentSchedule(database, {
        workspaceId: activeWorkspaceId(),
        topic,
        scheduledAt,
        content: { kind: "calendar_idea", topic, language: parseOutputLanguage(req.body?.language) },
      });
    });
    res.status(201).json({
      entries,
      days,
      note: "Calendar entries are local draft ideas; generate a full content pack before publishing.",
    });
  } catch {
    res.status(503).json({ error: "The calendar could not be created in the local sandbox." });
  }
});

router.post("/generate-series", async (req, res) => {
  const topic = sanitizeTopic(req.body?.topic);
  const requestedDays = Number(req.body?.days ?? 7);
  const days = Number.isFinite(requestedDays) ? Math.max(1, Math.min(14, Math.floor(requestedDays))) : 7;
  if (!topic) {
    res.status(400).json({ error: "Enter a topic for the series." });
    return;
  }
  try {
    const database = await getDatabase();
    const angles = [
      "the starting point", "one useful detail", "a common question", "a practical example",
      "a misconception to check", "a short story", "recap and next steps",
    ];
    const entries = Array.from({ length: days }, (_, index) => {
      const seriesTopic = `${topic}: ${angles[index % angles.length]}`;
      return insertContentSchedule(database, {
        workspaceId: activeWorkspaceId(),
        topic: seriesTopic,
        scheduledAt: calendarDate(index + 1),
        content: { kind: "series_idea", topic: seriesTopic, day: index + 1, language: parseOutputLanguage(req.body?.language) },
      });
    });
    res.status(201).json({ entries, days, note: "Series entries are local draft ideas." });
  } catch {
    res.status(503).json({ error: "The series could not be created in the local sandbox." });
  }
});

router.post("/regenerate", async (req, res) => {
  const generationId = typeof req.body?.id === "string"
    ? req.body.id
    : typeof req.body?.generationId === "string" ? req.body.generationId : "";
  try {
    const database = await getDatabase();
    const row = generationId
      ? database.prepare("SELECT topic FROM dev_generations WHERE id = ? AND workspace_id = ?")
        .get(generationId, activeWorkspaceId()) as { topic: string } | undefined
      : undefined;
    const topic = sanitizeTopic(req.body?.topic) || row?.topic || "";
    if (!topic) {
      res.status(404).json({ error: "Choose a saved generation or enter a topic to regenerate." });
      return;
    }
    const generation = await createGeneratedPack(
      topic,
      activeWorkspaceId(),
      parseOutputLanguage(req.body?.language),
      req.body?.includeEmoji === true,
    );
    res.status(201).json({ generation });
  } catch {
    res.status(503).json({ error: "Regeneration could not complete. Try again shortly." });
  }
});

router.get("/history", async (req, res) => {
  try {
    const database = await getDatabase();
    const query = sanitizeTopic(req.query.q).toLowerCase();
    const provider = typeof req.query.provider === "string" ? req.query.provider.toLowerCase() : "";
    const generations = listGenerations(database, activeWorkspaceId(), 500)
      .filter((entry) => {
        const value = entry as Record<string, unknown>;
        const topic = String(value.topic || "").toLowerCase();
        const ai = value.ai && typeof value.ai === "object" ? value.ai as Record<string, unknown> : {};
        const used = String(ai.provider_used || value.provider_used || value.providerUsed || "").toLowerCase();
        return (!query || topic.includes(query)) && (!provider || used.includes(provider));
      });
    res.json({ generations });
  } catch {
    res.status(503).json({ error: "Generation history is temporarily unavailable." });
  }
});

router.get("/history/:id", async (req, res) => {
  try {
    const database = await getDatabase();
    const row = database.prepare(`
      SELECT result_json AS resultJson FROM dev_generations WHERE id = ? AND workspace_id = ?
    `).get(req.params.id, activeWorkspaceId()) as { resultJson: string } | undefined;
    if (!row) {
      res.sendStatus(404);
      return;
    }
    res.json(JSON.parse(row.resultJson));
  } catch {
    res.status(503).json({ error: "That history item could not be loaded." });
  }
});

router.delete("/history/:id", async (req, res) => {
  try {
    const database = await getDatabase();
    const row = database.prepare(`
      SELECT result_json AS resultJson FROM dev_generations WHERE id = ? AND workspace_id = ?
    `).get(req.params.id, activeWorkspaceId()) as { resultJson: string } | undefined;
    if (!row) {
      res.sendStatus(404);
      return;
    }
    let result: { images?: { images?: Array<{ fileName?: string }> } } = {};
    try { result = JSON.parse(row.resultJson) as typeof result; } catch { /* malformed sandbox entry */ }
    for (const image of result.images?.images || []) {
      const fileName = image.fileName ? basename(image.fileName) : "";
      if (fileName) {
        try { unlinkSync(resolve(generatedImagesPath, fileName)); } catch { /* already removed */ }
      }
    }
    database.prepare("DELETE FROM dev_content_schedules WHERE generation_id = ? AND workspace_id = ?")
      .run(req.params.id, activeWorkspaceId());
    database.prepare("DELETE FROM dev_generations WHERE id = ? AND workspace_id = ?")
      .run(req.params.id, activeWorkspaceId());
    writeHistoryBackup(database, historyPath);
    res.json({ deleted: true });
  } catch {
    res.status(503).json({ error: "The history item could not be deleted." });
  }
});

router.get("/templates", (_req, res) => {
  res.json({
    templates: [
      { id: "product-spotlight", name: "Product spotlight", prompt: "Introduce one product with verified details and a clear question for viewers." },
      { id: "how-to", name: "How-to tutorial", prompt: "Create a practical step-by-step tutorial about the selected topic." },
      { id: "quick-tip", name: "Quick tip", prompt: "Share one concise, useful tip about the selected topic." },
      { id: "faq", name: "Audience FAQ", prompt: "Answer a common audience question about the selected topic without inventing facts." },
      { id: "behind-scenes", name: "Behind the scenes", prompt: "Plan a behind-the-scenes video about the selected topic." },
      { id: "myth-check", name: "Myth check", prompt: "Explore one claim about the selected topic and clearly mark what needs verification." },
      { id: "story", name: "Short story", prompt: "Tell a short, relatable story about the selected topic without inventing customer testimonials." },
    ],
  });
});

router.post("/schedule", async (req, res) => {
  const generationId = typeof req.body?.generationId === "string" ? req.body.generationId : "";
  const topic = sanitizeTopic(req.body?.topic);
  const scheduledAt = typeof req.body?.scheduledAt === "string" ? new Date(req.body.scheduledAt) : null;
  if (!scheduledAt || !Number.isFinite(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now()) {
    res.status(400).json({ error: "Choose a future date and time." });
    return;
  }
  try {
    const database = await getDatabase();
    let content: unknown = { topic, kind: "manual_idea" };
    let actualTopic = topic;
    if (generationId) {
      const generation = database.prepare(`
        SELECT topic, result_json AS resultJson FROM dev_generations
        WHERE id = ? AND workspace_id = ?
      `).get(generationId, activeWorkspaceId()) as { topic: string; resultJson: string } | undefined;
      if (!generation) {
        res.status(404).json({ error: "The selected generation was not found in this workspace." });
        return;
      }
      actualTopic = generation.topic;
      content = JSON.parse(generation.resultJson);
    }
    if (!actualTopic) {
      res.status(400).json({ error: "Choose a generated item or enter a topic." });
      return;
    }
    const schedule = insertContentSchedule(database, {
      workspaceId: activeWorkspaceId(),
      generationId: generationId || null,
      topic: actualTopic,
      scheduledAt: scheduledAt.toISOString(),
      content,
    });
    res.status(201).json({ schedule });
  } catch {
    res.status(503).json({ error: "The local schedule could not be saved." });
  }
});

router.get("/schedules", async (_req, res) => {
  try {
    const database = await getDatabase();
    await processDueSchedules(database);
    const schedules = database.prepare(`
      SELECT id, generation_id AS generationId, topic, scheduled_at AS scheduledAt,
        status, attempts, created_at AS createdAt
      FROM dev_content_schedules WHERE workspace_id = ? ORDER BY scheduled_at ASC LIMIT 500
    `).all(activeWorkspaceId());
    res.json({ schedules, publish_mode: "local_preview_only" });
  } catch {
    res.status(503).json({ error: "Schedules are temporarily unavailable." });
  }
});

router.post("/schedule-all", async (req, res) => {
  const ids = Array.isArray(req.body?.generationIds)
    ? [...new Set((req.body.generationIds as unknown[]).filter((id): id is string => typeof id === "string"))].slice(0, 30)
    : [];
  const startAt = typeof req.body?.startAt === "string" ? new Date(req.body.startAt) : new Date(Date.now() + 60_000);
  if (!Number.isFinite(startAt.getTime()) || startAt.getTime() <= Date.now()) {
    res.status(400).json({ error: "Choose a future start time." });
    return;
  }
  try {
    const database = await getDatabase();
    const candidates = ids.length
      ? ids
      : (database.prepare(`
        SELECT g.id FROM dev_generations g
        WHERE g.workspace_id = ? AND NOT EXISTS (
          SELECT 1 FROM dev_content_schedules s WHERE s.generation_id = g.id AND s.status IN ('scheduled','preview_only')
        ) ORDER BY g.created_at DESC LIMIT 30
      `).all(activeWorkspaceId()) as Array<{ id: string }>).map((item) => item.id);
    const schedules = [];
    for (const [index, id] of candidates.entries()) {
      const generation = database.prepare(`
        SELECT topic, result_json AS resultJson FROM dev_generations WHERE id = ? AND workspace_id = ?
      `).get(id, activeWorkspaceId()) as { topic: string; resultJson: string } | undefined;
      if (!generation) continue;
      const date = new Date(startAt.getTime() + index * 24 * 60 * 60 * 1000);
      schedules.push(insertContentSchedule(database, {
        workspaceId: activeWorkspaceId(),
        generationId: id,
        topic: generation.topic,
        scheduledAt: date.toISOString(),
        content: JSON.parse(generation.resultJson),
      }));
    }
    res.status(201).json({ schedules });
  } catch {
    res.status(503).json({ error: "The selected content could not be scheduled." });
  }
});

router.post("/post-now", async (req, res) => {
  const generationId = typeof req.body?.generationId === "string" ? req.body.generationId : "";
  if (!generationId) {
    res.status(400).json({ error: "Choose a generated item first." });
    return;
  }
  try {
    const database = await getDatabase();
    const generation = database.prepare(`
      SELECT topic, result_json AS resultJson FROM dev_generations WHERE id = ? AND workspace_id = ?
    `).get(generationId, activeWorkspaceId()) as { topic: string; resultJson: string } | undefined;
    if (!generation) {
      res.status(404).json({ error: "The selected generation was not found." });
      return;
    }
    const publish = publishToFacebookPreview({ topic: generation.topic, generationId });
    const schedule = insertContentSchedule(database, {
      workspaceId: activeWorkspaceId(),
      generationId,
      topic: generation.topic,
      scheduledAt: new Date().toISOString(),
      status: "preview_only",
      content: JSON.parse(generation.resultJson),
    });
    res.status(201).json({ publish, schedule });
  } catch {
    res.status(503).json({ error: "The local preview could not be recorded." });
  }
});

router.get("/stats", async (_req, res) => {
  try {
    const database = await getDatabase();
    res.json(readGenerationStats(database, activeWorkspaceId()));
  } catch {
    res.status(503).json({ error: "Local statistics are temporarily unavailable." });
  }
});

router.get("/trends", (req, res) => {
  const niche = sanitizeTopic(req.query.niche) || "general";
  res.json({
    ...createTrendsPack(niche),
    source: "suggested_ideas",
    live_data: false,
  });
});

router.get("/dev-sandbox/generation-images/:generationId/:filename", async (req, res, next) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.generationId) ||
    req.params.filename !== basename(req.params.filename)) {
    res.sendStatus(404);
    return;
  }
  try {
    const database = await getDatabase();
    const row = database.prepare(`
      SELECT result_json AS resultJson FROM dev_generations WHERE id = ? AND workspace_id = ?
    `).get(req.params.generationId, activeWorkspaceId()) as { resultJson: string } | undefined;
    if (!row) {
      res.sendStatus(404);
      return;
    }
    const result = JSON.parse(row.resultJson) as {
      images?: { images?: Array<{ fileName?: string; mimeType?: string }> };
    };
    const image = result.images?.images?.find((entry) => entry.fileName === req.params.filename);
    if (!image?.fileName || !image.mimeType) {
      res.sendStatus(404);
      return;
    }
    const filePath = resolve(generatedImagesPath, basename(image.fileName));
    if (!filePath.startsWith(`${generatedImagesPath}/`)) {
      res.sendStatus(404);
      return;
    }
    res.setHeader("Content-Type", image.mimeType);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(readFileSync(filePath));
  } catch (error) {
    next(error);
  }
});

function readSubscription(database: DatabaseSync) {
  return database.prepare(`
    SELECT plan, billing_type AS billingType, status, amount, reference, renewal_at AS renewalAt
    FROM dev_subscriptions WHERE workspace_id = ?
  `).get(activeWorkspaceId()) as {
    plan: Plan | null;
    billingType: BillingType | null;
    status: "inactive" | "pending" | "active" | "rejected";
    amount: number | null;
    reference: string | null;
    renewalAt: string | null;
  };
}

function currentPackageLimits(database: DatabaseSync) {
  const subscription = readSubscription(database);
  const businessStatus = database.prepare(
    "SELECT status FROM dev_business_admin WHERE workspace_id = ?",
  ).get(activeWorkspaceId()) as { status: BusinessStatus } | undefined;
  return subscription.status === "active" && subscription.plan && businessStatus?.status === "active"
    ? PLAN_LIMITS[subscription.plan]
    : { posts: 0, platforms: 0, monthly: 0, yearly: 0, lifetime: 0 };
}

function readAccounts(database: DatabaseSync) {
  return database.prepare(`
    SELECT platform, status, followers
    FROM dev_platform_accounts
    WHERE workspace_id = ?
    ORDER BY connected_at ASC
  `).all(activeWorkspaceId()) as Array<{
    platform: string;
    status: "connected" | "needs_reconnect";
    followers: number;
  }>;
}

function readBrandProfile(database: DatabaseSync) {
  const brand = database.prepare(`
    SELECT business_name AS businessName, logo_file_id AS logoFileId,
      primary_color AS primaryColor, secondary_color AS secondaryColor,
      bio, phone, whatsapp_number AS whatsappNumber, location, products_services AS productsServices, prices,
      tone, target_audience AS targetAudience, updated_at AS updatedAt
    FROM dev_brand_profiles WHERE workspace_id = ?
  `).get(activeWorkspaceId()) as {
    businessName: string;
    logoFileId: string | null;
    primaryColor: string;
    secondaryColor: string;
    bio: string;
    phone: string;
    whatsappNumber: string;
    location: string;
    productsServices: string;
    prices: string;
    tone: string;
    targetAudience: string;
    updatedAt: string;
  };
  return {
    ...brand,
    whatsappNumber: normalizeDevWhatsAppNumber(brand.whatsappNumber) || "",
    logoUrl: brand.logoFileId
      ? `/api/dev-sandbox/files/${encodeURIComponent(brand.logoFileId)}?workspace=${encodeURIComponent(activeWorkspaceId())}`
      : "",
  };
}

type DevWhatsAppProduct = {
  id: string;
  name: string;
  price: string;
  imageFileId: string;
  hidePrice: boolean;
  orderEnabled: boolean;
  imageUrl: string;
};

function readWhatsAppProducts(database: DatabaseSync): DevWhatsAppProduct[] {
  const rows = database.prepare(`
    SELECT p.id, p.name, p.price, p.image_file_id AS imageFileId,
      p.hide_price AS hidePrice, p.order_enabled AS orderEnabled
    FROM dev_whatsapp_products p
    WHERE p.workspace_id = ?
    ORDER BY p.created_at DESC
  `).all(activeWorkspaceId()) as Array<{
    id: string;
    name: string;
    price: string;
    imageFileId: string;
    hidePrice: number;
    orderEnabled: number;
  }>;
  return rows.map((product) => ({
    ...product,
    hidePrice: Boolean(product.hidePrice),
    orderEnabled: Boolean(product.orderEnabled),
    imageUrl: product.imageFileId
      ? `/api/dev-sandbox/files/${encodeURIComponent(product.imageFileId)}?workspace=${encodeURIComponent(activeWorkspaceId())}`
      : "",
  }));
}

function priceLineForIdea(prices: string, idea: string) {
  if (!prices.trim()) return "";
  const lines = prices.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return ` Price: ${prices.trim()}.`;
  const match = lines.find((line) => {
    const [service] = line.split("—", 1);
    return service && idea.toLowerCase().includes(service.trim().toLowerCase());
  });
  if (!match) return " Message us for service-specific pricing.";
  const price = match.split("—").slice(1).join("—").trim();
  return /ask for quote/i.test(price) ? " Ask us for a quote." : ` Price: ${price}.`;
}

function cleanTemplatePrice(price: string) {
  return price.split(" · ", 1)[0].trim();
}

function templateHashtags(workspaceName: string, serviceName: string) {
  const service = serviceName.toLowerCase();
  if (workspaceName === "Print Garage") {
    if (service === "banner") return "#PrintGarage #BrimasMedia #PrintingKampala #KampalaPrints #BannerPrinting";
    if (service === "t-shirt") return "#PrintGarage #BrimasMedia #PrintingKampala #KampalaPrints #TShirtPrinting";
    if (service === "overall") return "#PrintGarage #BrimasMedia #PrintingKampala #KampalaPrints #Overall";
    if (service === "business card") return "#PrintGarage #BrimasMedia #PrintingKampala #KampalaPrints #BusinessCard";
    if (service === "large format") return "#PrintGarage #BrimasMedia #PrintingKampala #KampalaPrints #LargeFormat";
    return "#PrintGarage #BrimasMedia #PrintingKampala #KampalaPrints #Branding";
  }
  if (service === "banner") return "#BannerPrinting #Kampala";
  if (service === "t-shirt") return "#TShirtPrinting #CustomTee";
  if (service === "overall") return "#Branding #Overall";
  return `#${serviceName.replace(/[^a-z0-9]/gi, "")} #Kampala`;
}

function buildServiceTemplateFormats(
  brand: ReturnType<typeof readBrandProfile>,
  serviceName: string,
  price: string,
  hashtags: string,
  idea: string,
) {
  const business = brand.businessName || "My Business";
  const location = brand.location || "Kampala";
  const priceText = /ask for quote/i.test(price) ? "Ask us for a quote" : price;
  const topic = idea.trim() || `${serviceName} service`;
  const whatsappCta = brand.whatsappNumber ? "Order on WhatsApp" : "Message us to enquire";
  const verifiedBio = brand.bio.trim();
  return {
    Feed: `🔥 ${topic}\n${serviceName} — ${priceText}\n📍 ${location}${verifiedBio ? `\n${verifiedBio}` : ""}\n${whatsappCta}\n${hashtags}`,
    Story: `✨ ${serviceName}\n${priceText}\n${business} · ${location}\n${whatsappCta}`,
    Reel: `Service spotlight: ${serviceName}\nShow the service and display the verified price: ${priceText}.\nLocation: ${location}.\nCTA: ${whatsappCta}.\n${hashtags}`,
    WhatsApp: `Hello! Thank you for asking about ${serviceName} at ${business}.\nPrice: ${priceText}.\nLocation: ${location}.\n${verifiedBio ? `${verifiedBio}\n` : ""}Reply here to enquire or place an order.`,
  };
}

function whatsappSource(value: unknown): "facebook" | "instagram" | "tiktok" | "direct" {
  return value === "facebook" || value === "instagram" || value === "tiktok" ? value : "direct";
}

function kampalaMonthStartIso(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Kampala",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  if (!year || !month) throw new Error("Could not determine the Kampala calendar month.");
  return new Date(`${year}-${month}-01T00:00:00+03:00`).toISOString();
}

function normalizeDevWhatsAppNumber(input: string) {
  let value = input.trim().replace(/[^\d+]/g, "");
  if (value.startsWith("+256")) value = value.slice(1);
  else if (value.startsWith("0")) value = `256${value.slice(1)}`;
  else if (value.startsWith("+")) value = value.slice(1);
  return /^2567\d{8}$/.test(value) ? value : null;
}

function readPackagePrices(database: DatabaseSync) {
  const row = database.prepare(
    "SELECT package_prices_json AS packagePricesJson FROM dev_admin_settings WHERE id = 1",
  ).get() as { packagePricesJson: string } | undefined;
  try {
    const parsed = JSON.parse(row?.packagePricesJson || "{}") as Record<string, Record<string, unknown>>;
    const result = structuredClone(defaultPackagePrices);
    for (const plan of Object.keys(result) as Plan[]) {
      for (const billingType of ["monthly", "yearly", "lifetime"] as const) {
        const value = Number(parsed[plan]?.[billingType]);
        if (Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000) {
          result[plan][billingType] = value;
        }
      }
    }
    return result;
  } catch {
    return structuredClone(defaultPackagePrices);
  }
}

function readAdminSettings(database: DatabaseSync) {
  const row = database.prepare(`
    SELECT system_whatsapp_number AS systemWhatsappNumber,
      manual_momo_number AS manualMomoNumber, airtel_momo_number AS airtelMomoNumber
    FROM dev_admin_settings WHERE id = 1
  `).get() as {
    systemWhatsappNumber: string;
    manualMomoNumber: string;
    airtelMomoNumber: string;
  };
  return {
    ...row,
    packagePrices: readPackagePrices(database),
    pesapalMode: "test" as const,
    pesapalConfigured: false,
  };
}

function readBusinessStatus(database: DatabaseSync, workspaceId = activeWorkspaceId()): BusinessStatus {
  const row = database.prepare(
    "SELECT status FROM dev_business_admin WHERE workspace_id = ?",
  ).get(workspaceId) as { status: BusinessStatus } | undefined;
  return row?.status || "active";
}

function recordDevSession(database: DatabaseSync) {
  const workspaceId = activeWorkspaceId();
  if (devSessionRecorded.has(workspaceId)) return;
  const sessionKey = `dev-server-${process.pid}-${randomUUID()}`;
  database.prepare(`
    INSERT OR IGNORE INTO dev_login_events (id, workspace_id, session_key, source, created_at)
    VALUES (?, ?, ?, 'synthetic-dev-session', ?)
  `).run(randomUUID(), workspaceId, sessionKey, new Date().toISOString());
  devSessionRecorded.add(workspaceId);
}

type AdminBusiness = {
  id: string;
  businessName: string;
  email: string;
  package: Plan | null;
  billingType: BillingType | null;
  subscriptionStatus: string;
  businessStatus: BusinessStatus;
  amount: number;
  renewsAt: string | null;
  lastPostAt: string | null;
  lastLoginAt: string | null;
  loginLabel: string;
  health: "green" | "yellow" | "red";
  postsThisMonth: number;
  internalNote: string;
};

function readAdminBusinesses(database: DatabaseSync): AdminBusiness[] {
  recordDevSession(database);
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const rows = database.prepare(`
    SELECT w.id, b.business_name AS businessName, u.email,
      s.plan AS package, s.billing_type AS billingType, COALESCE(s.status, 'inactive') AS subscriptionStatus,
      COALESCE(s.amount, 0) AS amount, s.renewal_at AS renewsAt,
      COALESCE(a.status, 'active') AS businessStatus, COALESCE(a.internal_note, '') AS internalNote,
      (SELECT MAX(p.created_at) FROM dev_posts p WHERE p.workspace_id = w.id AND p.status = 'posted') AS lastPostAt,
      (SELECT MAX(l.created_at) FROM dev_login_events l WHERE l.workspace_id = w.id) AS lastLoginAt,
      (SELECT COUNT(*) FROM dev_posts p WHERE p.workspace_id = w.id AND p.created_at >= ?) AS postsThisMonth
    FROM dev_workspaces w
    JOIN dev_users u ON u.id = w.user_id
    LEFT JOIN dev_brand_profiles b ON b.workspace_id = w.id
    LEFT JOIN dev_subscriptions s ON s.workspace_id = w.id
    LEFT JOIN dev_business_admin a ON a.workspace_id = w.id
    ORDER BY w.name COLLATE NOCASE
  `).all(monthStart.toISOString()) as Array<{
    id: string;
    businessName: string;
    email: string;
    package: Plan | null;
    billingType: BillingType | null;
    subscriptionStatus: string;
    amount: number;
    renewsAt: string | null;
    businessStatus: BusinessStatus;
    internalNote: string;
    lastPostAt: string | null;
    lastLoginAt: string | null;
    postsThisMonth: number;
  }>;
  const now = Date.now();
  return rows.map((row) => {
    const ageDays = row.lastPostAt ? Math.floor((now - new Date(row.lastPostAt).getTime()) / 86_400_000) : null;
    const health = ageDays !== null && ageDays >= 0 && ageDays <= 7
      ? "green"
      : ageDays !== null && ageDays >= 0 && ageDays <= 14 ? "yellow" : "red";
    return {
      ...row,
      amount: Number(row.amount || 0),
      lastLoginAt: row.lastLoginAt || null,
      loginLabel: row.lastLoginAt ? "Synthetic DEV session (login bypassed)" : "Not recorded in DEV mode",
      health,
    };
  });
}

function readAdminOverview(database: DatabaseSync) {
  const businesses = readAdminBusinesses(database);
  const now = new Date();
  const nextWeek = new Date(now.getTime() + 7 * 86_400_000);
  const nextMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const monthAfterNext = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 1));
  const activeBusinesses = businesses.filter((business) =>
    business.subscriptionStatus === "active" && business.businessStatus === "active",
  );
  const mrr = activeBusinesses.reduce((total, business) => {
    if (business.billingType === "lifetime") return total;
    return total + (business.billingType === "yearly" ? business.amount / 12 : business.amount);
  }, 0);
  const expiringIn7Days = activeBusinesses.filter((business) => {
    if (!business.renewsAt || business.billingType === "lifetime") return false;
    const renewsAt = new Date(business.renewsAt).getTime();
    return renewsAt >= now.getTime() && renewsAt <= nextWeek.getTime();
  }).length;
  const pendingPayments = database.prepare(
    "SELECT COUNT(*) AS value FROM dev_payments WHERE status = 'pending'",
  ).get() as { value: number };
  const postsThisMonth = database.prepare(
    "SELECT COUNT(*) AS value FROM dev_posts WHERE created_at >= ?",
  ).get(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()) as { value: number };
  const nextMonthForecast = activeBusinesses.reduce((total, business) => {
    if (!business.renewsAt || business.billingType === "lifetime") return total;
    const renewal = new Date(business.renewsAt).getTime();
    return renewal >= nextMonthStart.getTime() && renewal < monthAfterNext.getTime()
      ? total + business.amount
      : total;
  }, 0);
  return {
    summary: {
      totalBusinesses: businesses.filter((business) => business.businessStatus !== "deleted").length,
      mrr: Math.round(mrr),
      active: activeBusinesses.length,
      expiringIn7Days,
      pendingPayments: Number(pendingPayments.value),
      postsThisMonth: Number(postsThisMonth.value),
      nextMonthForecast,
    },
    businesses,
  };
}

function recordAdminAction(database: DatabaseSync, workspaceId: string, action: string, detail = "") {
  database.prepare(`
    INSERT INTO dev_admin_audit (id, workspace_id, action, detail, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(randomUUID(), workspaceId, action, detail.slice(0, 500), new Date().toISOString());
}

function recordWorkflowEvent(database: DatabaseSync, workspaceId: string, eventType: string, detail: string, postId: string | null = null) {
  database.prepare(`
    INSERT INTO dev_workflow_events (id, workspace_id, post_id, event_type, detail, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(randomUUID(), workspaceId, postId, eventType.slice(0, 60), detail.slice(0, 500), new Date().toISOString());
}

function readWorkflowAutomation(database: DatabaseSync) {
  const workspaceId = activeWorkspaceId();
  database.prepare(`
    INSERT OR IGNORE INTO dev_workspace_automation (workspace_id, updated_at)
    VALUES (?, ?)
  `).run(workspaceId, new Date().toISOString());
  const row = database.prepare(`
    SELECT autopilot_enabled AS autopilotEnabled, aisha_enabled AS aishaEnabled,
      auto_schedule_enabled AS autoScheduleEnabled, updated_at AS updatedAt
    FROM dev_workspace_automation WHERE workspace_id = ?
  `).get(workspaceId) as {
    autopilotEnabled: number;
    aishaEnabled: number;
    autoScheduleEnabled: number;
    updatedAt: string;
  };
  return {
    autopilotEnabled: Boolean(row.autopilotEnabled),
    aishaEnabled: Boolean(row.aishaEnabled),
    autoScheduleEnabled: Boolean(row.autoScheduleEnabled),
    updatedAt: row.updatedAt,
    deliveryMode: "local_preview_only",
  };
}

function processDueAutopilotApprovals(database: DatabaseSync, now = new Date().toISOString()) {
  const due = database.prepare(`
    SELECT r.post_id AS postId, r.workspace_id AS workspaceId
    FROM dev_post_reviews r
    JOIN dev_workspace_automation a ON a.workspace_id = r.workspace_id
    WHERE r.review_status = 'pending' AND r.auto_approve_at IS NOT NULL
      AND r.auto_approve_at <= ? AND a.autopilot_enabled = 1
  `).all(now) as Array<{ postId: string; workspaceId: string }>;
  for (const item of due) {
    database.prepare(`
      UPDATE dev_post_reviews SET review_status = 'approved', reviewed_at = ?, auto_approve_at = NULL
      WHERE post_id = ? AND review_status = 'pending'
    `).run(now, item.postId);
    recordWorkflowEvent(database, item.workspaceId, "auto_approved", "Approved by the enabled two-hour autopilot preview.", item.postId);
  }
  return due.length;
}

function qualityCheckCopy(copy: string, brand: ReturnType<typeof readBrandProfile>) {
  let cleaned = copy.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const flags: string[] = [];
  if (!/[.!?]$/.test(cleaned)) flags.push("Copy may need ending punctuation.");
  if (brand.businessName && !cleaned.toLowerCase().includes(brand.businessName.toLowerCase())) {
    flags.push("Business name is missing.");
    cleaned = `${cleaned}\n${brand.businessName}`;
  }
  const product = brand.productsServices.split(/[,\n]/).map((part) => part.trim()).find(Boolean);
  if (product && !cleaned.toLowerCase().includes(product.toLowerCase())) {
    flags.push("A saved product or service is missing.");
    cleaned = `${cleaned}\nExplore ${product}.`;
  }
  if (brand.location && !cleaned.toLowerCase().includes(brand.location.toLowerCase())) {
    flags.push("Saved location is missing.");
    cleaned = `${cleaned}\n📍 ${brand.location}`;
  }
  if (!/(message|order|whatsapp|ask us|contact)/i.test(cleaned)) {
    flags.push("A clear next step is missing.");
    cleaned = `${cleaned}\nMessage us to ask a question.`;
  }
  const score = Math.max(0, 100 - flags.length * 12);
  return { copy: cleaned, score, flags };
}

function eatScheduleDate(dayOffset: number, hour: number, minute = 0, now = new Date()) {
  const kampalaClock = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  const year = kampalaClock.getUTCFullYear();
  const month = kampalaClock.getUTCMonth();
  const day = kampalaClock.getUTCDate() + dayOffset;
  return new Date(Date.UTC(year, month, day, hour - 3, minute)).toISOString();
}

function nextEatSlot(now = new Date()) {
  const slots: Array<[number, number]> = [[7, 0], [12, 30], [19, 0]];
  const kampalaClock = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  for (const [hour, minute] of slots) {
    const candidate = eatScheduleDate(0, hour, minute, now);
    if (new Date(candidate).getTime() > now.getTime()) return candidate;
  }
  return eatScheduleDate(1, 7, 0, now);
}

function queueLocalMessage(database: DatabaseSync, workspaceId: string, eventType: string, message: string) {
  database.prepare(`
    INSERT INTO dev_message_outbox (id, workspace_id, event_type, message, status, created_at)
    VALUES (?, ?, ?, ?, 'queued', ?)
  `).run(randomUUID(), workspaceId, eventType, message.slice(0, 1000), new Date().toISOString());
}

function queueLocalMessageOnce(database: DatabaseSync, workspaceId: string, eventType: string, message: string) {
  const existing = database.prepare(
    "SELECT id FROM dev_message_outbox WHERE workspace_id = ? AND event_type = ? LIMIT 1",
  ).get(workspaceId, eventType);
  if (existing) return false;
  queueLocalMessage(database, workspaceId, eventType, message);
  return true;
}

function readDashboardPayload(database: DatabaseSync) {
  const workspaceId = activeWorkspaceId();
  processDueAutopilotApprovals(database);
  const subscription = readSubscription(database);
  const limits = currentPackageLimits(database);
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const usageRow = database.prepare(`
    SELECT COUNT(*) AS value FROM dev_posts
    WHERE user_id = ? AND workspace_id = ? AND is_billable = 1 AND created_at >= ?
  `).get(DEV_USER_ID, workspaceId, monthStart.toISOString()) as { value: number };
  const count = (status: string) => {
    const row = database.prepare(
      "SELECT COUNT(*) AS value FROM dev_posts WHERE user_id = ? AND workspace_id = ? AND status = ?",
    ).get(DEV_USER_ID, workspaceId, status) as { value: number };
    return Number(row.value);
  };
  const accountRows = readAccounts(database);
  const rawPosts = database.prepare(`
    SELECT id, title, caption, status, scheduled_at AS scheduledAt, created_at AS createdAt,
      platforms_json AS platformsJson, formats_json AS formatsJson, media_file_id AS mediaFileId,
      r.review_status AS reviewStatus, r.quality_score AS qualityScore,
      r.quality_flags_json AS qualityFlagsJson, r.change_request AS changeRequest
    FROM dev_posts p
    LEFT JOIN dev_post_reviews r ON r.post_id = p.id
    WHERE p.user_id = ? AND p.workspace_id = ?
    ORDER BY p.created_at DESC
    LIMIT 20
  `).all(DEV_USER_ID, workspaceId) as Array<{
    id: string;
    title: string;
    caption: string;
    status: string;
    scheduledAt: string;
    createdAt: string;
    platformsJson: string;
    formatsJson: string;
    mediaFileId: string | null;
    reviewStatus: string | null;
    qualityScore: number | null;
    qualityFlagsJson: string | null;
    changeRequest: string | null;
  }>;
  const workspaceName = (database.prepare(
    "SELECT name FROM dev_workspaces WHERE id = ?",
  ).get(workspaceId) as { name: string } | undefined)?.name || "My Business";
  return {
    userId: DEV_USER_ID,
    workspaceId,
    workspaceName,
    businessStatus: readBusinessStatus(database),
    subscription,
    usage: { used: Number(usageRow.value), limit: limits.posts },
    platforms: {
      connected: accountRows.filter((account) => account.status === "connected").length,
      limit: limits.platforms,
      accounts: accountRows,
    },
    summary: {
      drafts: count("draft"),
      needsReview: Number((database.prepare(`
        SELECT COUNT(*) AS value FROM dev_post_reviews
        WHERE workspace_id = ? AND review_status = 'pending'
      `).get(workspaceId) as { value: number }).value),
      scheduled: count("scheduled"),
      publishedThisMonth: count("posted"),
      failed: count("failed"),
    },
    posts: rawPosts.map((post) => ({
      id: post.id,
      title: post.title,
      caption: post.caption,
      status: post.status,
      scheduledAt: post.scheduledAt,
      createdAt: post.createdAt,
      platforms: JSON.parse(post.platformsJson || "[]") as string[],
      formats: JSON.parse(post.formatsJson || "{}") as Record<string, string>,
      mediaFileId: post.mediaFileId,
      reviewStatus: post.reviewStatus || "pending",
      qualityScore: post.qualityScore ?? 100,
      qualityFlags: JSON.parse(post.qualityFlagsJson || "[]") as string[],
      changeRequest: post.changeRequest || "",
    })),
  };
}

router.get("/dev-sandbox/dashboard", async (_req, res, next) => {
  try {
  const db = await getDatabase();
  recordDevSession(db);
  res.json(readDashboardPayload(db));
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/workspaces", async (_req, res, next) => {
  try {
    const db = await getDatabase();
    const workspaces = db.prepare(`
      SELECT w.id, w.name, b.business_name AS businessName
      FROM dev_workspaces w
      LEFT JOIN dev_brand_profiles b ON b.workspace_id = w.id
      WHERE w.user_id = ?
      ORDER BY CASE WHEN w.id = ? THEN 0 ELSE 1 END, w.name COLLATE NOCASE
    `).all(DEV_USER_ID, DEV_WORKSPACE_ID);
    res.json({ workspaces, activeWorkspaceId: activeWorkspaceId() });
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/brand", async (_req, res, next) => {
  try {
    const db = await getDatabase();
    res.json({ brand: readBrandProfile(db) });
  } catch (error) {
    next(error);
  }
});

function readTemplateLibrary(database: DatabaseSync) {
  const workspaceId = activeWorkspaceId();
  const workspace = database.prepare(
    "SELECT name FROM dev_workspaces WHERE id = ?",
  ).get(workspaceId) as { name: string } | undefined;
  const brand = readBrandProfile(database);
  return readWhatsAppProducts(database).map((product) => ({
    id: product.id,
    name: product.name,
    price: cleanTemplatePrice(product.price),
    hashtags: templateHashtags(workspace?.name || brand.businessName, product.name),
    imageRequiredForOrder: !product.imageFileId,
  }));
}

router.get("/dev-sandbox/templates", async (_req, res, next) => {
  try {
    const db = await getDatabase();
    res.json({
      workspaceId: activeWorkspaceId(),
      workspaceName: (db.prepare("SELECT name FROM dev_workspaces WHERE id = ?")
        .get(activeWorkspaceId()) as { name: string } | undefined)?.name || "My Business",
      templates: readTemplateLibrary(db),
    });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/templates/:templateId/preview", async (req, res, next) => {
  try {
    const db = await getDatabase();
    const template = readTemplateLibrary(db).find((item) => item.id === req.params.templateId);
    if (!template) {
      res.status(404).json({ error: "That service template was not found in this workspace." });
      return;
    }
    const brand = readBrandProfile(db);
    const formats = buildServiceTemplateFormats(
      brand,
      template.name,
      template.price,
      template.hashtags,
      typeof req.body?.idea === "string" ? req.body.idea.slice(0, 1000) : "",
    );
    res.json({ template, formats });
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/whatsapp/products", async (_req, res, next) => {
  try {
    const db = await getDatabase();
    const brand = readBrandProfile(db);
    const products = readWhatsAppProducts(db);
    res.json({
      products,
      whatsappNumber: brand.whatsappNumber,
      catalogueAvailable: products.filter((product) => product.orderEnabled).length >= 5,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/whatsapp/products", async (req, res, next) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 120) : "";
  const price = typeof req.body?.price === "string" ? req.body.price.trim().slice(0, 60) : "";
  const imageFileId = typeof req.body?.imageFileId === "string" ? req.body.imageFileId : "";
  const hidePrice = req.body?.hidePrice === true;
  const orderEnabled = req.body?.orderEnabled === true;
  if (!name || !/^[0-9a-f-]{36}$/i.test(imageFileId)) {
    res.status(400).json({ error: "Add a product name and upload its product image." });
    return;
  }
  try {
    const db = await getDatabase();
    const brand = readBrandProfile(db);
    if (orderEnabled && !normalizeDevWhatsAppNumber(brand.whatsappNumber)) {
      res.status(409).json({ error: "Add a valid business WhatsApp number in Brand Brain before enabling order links." });
      return;
    }
    const image = db.prepare(`
      SELECT id FROM dev_uploads
      WHERE id = ? AND workspace_id = ? AND kind = 'post-media' AND mime_type LIKE 'image/%'
    `).get(imageFileId, activeWorkspaceId());
    if (!image) {
      res.status(400).json({ error: "Upload a product image to this local workspace first." });
      return;
    }
    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO dev_whatsapp_products (
        id, workspace_id, name, price, image_file_id, hide_price, order_enabled, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, activeWorkspaceId(), name, price, imageFileId, hidePrice ? 1 : 0, orderEnabled ? 1 : 0, now, now);
    res.status(201).json({ product: readWhatsAppProducts(db).find((product) => product.id === id) });
  } catch (error) {
    next(error);
  }
});

router.patch("/dev-sandbox/whatsapp/products/:productId", async (req, res, next) => {
  const productId = req.params.productId;
  const orderEnabled = req.body?.orderEnabled;
  const hidePrice = req.body?.hidePrice;
  const imageFileId = req.body?.imageFileId;
  if (!/^[0-9a-f-]{36}$/i.test(productId) ||
    (orderEnabled !== undefined && typeof orderEnabled !== "boolean") ||
    (hidePrice !== undefined && typeof hidePrice !== "boolean") ||
    (imageFileId !== undefined && (typeof imageFileId !== "string" || !/^[0-9a-f-]{36}$/i.test(imageFileId)))) {
    res.status(400).json({ error: "Choose a valid product and toggle value." });
    return;
  }
  try {
    const db = await getDatabase();
    const product = db.prepare(`
      SELECT id, image_file_id AS imageFileId FROM dev_whatsapp_products WHERE id = ? AND workspace_id = ?
    `).get(productId, activeWorkspaceId());
    if (!product) {
      res.sendStatus(404);
      return;
    }
    if (orderEnabled === true && !normalizeDevWhatsAppNumber(readBrandProfile(db).whatsappNumber)) {
      res.status(409).json({ error: "Add a valid business WhatsApp number in Brand Brain before enabling order links." });
      return;
    }
    const nextImageId = imageFileId || (product as { imageFileId: string }).imageFileId;
    if (orderEnabled === true && !nextImageId) {
      res.status(409).json({ error: "Upload this service's product image before enabling WhatsApp orders." });
      return;
    }
    if (imageFileId) {
      const image = db.prepare(`
        SELECT id FROM dev_uploads
        WHERE id = ? AND workspace_id = ? AND kind = 'post-media' AND mime_type LIKE 'image/%'
      `).get(imageFileId, activeWorkspaceId());
      if (!image) {
        res.status(400).json({ error: "Upload the image to this workspace first." });
        return;
      }
    }
    db.prepare(`
      UPDATE dev_whatsapp_products
      SET image_file_id = COALESCE(?, image_file_id),
          order_enabled = COALESCE(?, order_enabled),
          hide_price = COALESCE(?, hide_price),
          updated_at = ?
      WHERE id = ? AND workspace_id = ?
    `).run(
      imageFileId || null,
      orderEnabled === undefined ? null : orderEnabled ? 1 : 0,
      hidePrice === undefined ? null : hidePrice ? 1 : 0,
      new Date().toISOString(),
      productId,
      activeWorkspaceId(),
    );
    res.json({ product: readWhatsAppProducts(db).find((item) => item.id === productId) });
  } catch (error) {
    next(error);
  }
});

router.delete("/dev-sandbox/whatsapp/products/:productId", async (req, res, next) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.productId)) {
    res.status(400).json({ error: "Choose a valid product." });
    return;
  }
  try {
    const db = await getDatabase();
    const result = db.prepare(
      "DELETE FROM dev_whatsapp_products WHERE id = ? AND workspace_id = ?",
    ).run(req.params.productId, activeWorkspaceId());
    if (!result.changes) {
      res.sendStatus(404);
      return;
    }
    res.sendStatus(204);
  } catch (error) {
    next(error);
  }
});

function normalizePreviewPhone(value: unknown) {
  if (typeof value !== "string") return "";
  return value.replace(/[^\d]/g, "").slice(0, 15);
}

function savePreviewOrder(database: DatabaseSync, workspaceId: string, input: Record<string, unknown>) {
  const id = typeof input.id === "string" && /^[a-z0-9-]{1,80}$/i.test(input.id) ? input.id : randomUUID();
  const buyerName = typeof input.buyerName === "string" ? input.buyerName.trim().slice(0, 120) : "";
  const product = typeof input.product === "string" ? input.product.trim().slice(0, 160) : "";
  const amount = Number(input.amount);
  const method = ["MoMo", "Airtel", "Cash"].includes(String(input.method)) ? String(input.method) : "Cash";
  const status = ["pending", "paid", "delivered"].includes(String(input.status)) ? String(input.status) : "pending";
  const createdAt = typeof input.createdAt === "string" && !Number.isNaN(Date.parse(input.createdAt))
    ? input.createdAt : new Date().toISOString();
  if (!buyerName || !product || !Number.isSafeInteger(amount) || amount <= 0 || amount > 1_000_000_000) {
    return null;
  }
  const buyerPhone = normalizePreviewPhone(input.buyerPhone || input.phone);
  database.prepare(`
    INSERT INTO dev_manual_orders (
      id, workspace_id, buyer_name, buyer_phone, product, amount, method, status,
      post_approved, follow_up_opened_at, follow_up_sent_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      buyer_name=excluded.buyer_name, buyer_phone=excluded.buyer_phone, product=excluded.product,
      amount=excluded.amount, method=excluded.method, status=excluded.status,
      post_approved=excluded.post_approved, follow_up_opened_at=excluded.follow_up_opened_at,
      follow_up_sent_at=excluded.follow_up_sent_at
  `).run(
    id, workspaceId, buyerName, buyerPhone, product, amount, method, status,
    input.postApproved === true ? 1 : 0,
    typeof input.followUpOpenedAt === "string" ? input.followUpOpenedAt : null,
    typeof input.followUpSentAt === "string" ? input.followUpSentAt : null,
    createdAt,
  );
  return { id, buyerName, buyerPhone, product, amount, method, status, createdAt, postApproved: input.postApproved === true };
}

router.get("/dev-sandbox/orders", async (_req, res, next) => {
  try {
    const database = await getDatabase();
    const orders = database.prepare(`
      SELECT id, buyer_name AS buyerName, buyer_phone AS buyerPhone, product, amount, method, status,
        post_approved AS postApproved, follow_up_opened_at AS followUpOpenedAt,
        follow_up_sent_at AS followUpSentAt, created_at AS createdAt
      FROM dev_manual_orders WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 1000
    `).all(activeWorkspaceId());
    res.json({ orders, source: "sqlite" });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/orders/sync", async (req, res, next) => {
  const orders = req.body?.orders;
  if (!Array.isArray(orders) || orders.length > 500) {
    res.status(400).json({ error: "Provide up to 500 locally saved orders." });
    return;
  }
  try {
    const database = await getDatabase();
    const saved = [];
    for (const order of orders) {
      if (!order || typeof order !== "object") continue;
      const item = savePreviewOrder(database, activeWorkspaceId(), order as Record<string, unknown>);
      if (item) saved.push(item);
    }
    res.json({ orders: saved, source: "sqlite" });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/orders", async (req, res, next) => {
  try {
    const database = await getDatabase();
    const order = savePreviewOrder(database, activeWorkspaceId(), req.body || {});
    if (!order) {
      res.status(400).json({ error: "Add a buyer, product, and valid amount." });
      return;
    }
    res.status(201).json({ order });
  } catch (error) {
    next(error);
  }
});

router.patch("/dev-sandbox/orders/:orderId", async (req, res, next) => {
  const status = req.body?.status;
  if (
    !/^[a-z0-9-]{1,80}$/i.test(req.params.orderId) ||
    (status !== undefined && !["pending", "paid", "delivered"].includes(status)) ||
    (req.body?.postApproved !== undefined && typeof req.body.postApproved !== "boolean")
  ) {
    res.status(400).json({ error: "Choose valid order details." });
    return;
  }
  try {
    const database = await getDatabase();
    const result = database.prepare(`
      UPDATE dev_manual_orders SET
        status = COALESCE(?, status),
        post_approved = COALESCE(?, post_approved),
        buyer_phone = CASE WHEN ? = '' THEN buyer_phone ELSE ? END
      WHERE id = ? AND workspace_id = ?
    `).run(
      status || null,
      typeof req.body?.postApproved === "boolean" ? (req.body.postApproved ? 1 : 0) : null,
      normalizePreviewPhone(req.body?.buyerPhone),
      normalizePreviewPhone(req.body?.buyerPhone),
      req.params.orderId,
      activeWorkspaceId(),
    );
    if (!result.changes) {
      res.status(404).json({ error: "This order was not found in the selected workspace." });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/orders/:orderId/follow-up", async (req, res, next) => {
  const state = req.body?.state;
  if (!["opened", "sent"].includes(state)) {
    res.status(400).json({ error: "Choose opened or sent." });
    return;
  }
  try {
    const database = await getDatabase();
    const now = new Date().toISOString();
    const column = state === "sent" ? "follow_up_sent_at" : "follow_up_opened_at";
    const result = database.prepare(`
      UPDATE dev_manual_orders SET ${column} = ?, buyer_phone = CASE WHEN ? = '' THEN buyer_phone ELSE ? END
      WHERE id = ? AND workspace_id = ?
    `).run(now, normalizePreviewPhone(req.body?.buyerPhone), normalizePreviewPhone(req.body?.buyerPhone), req.params.orderId, activeWorkspaceId());
    if (!result.changes) {
      res.status(404).json({ error: "This order was not found in the selected workspace." });
      return;
    }
    res.json({ ok: true, state, recordedAt: now });
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/whatsapp/stats", async (_req, res, next) => {
  try {
    const db = await getDatabase();
    const start = kampalaMonthStartIso();
    const now = new Date().toISOString();
    const followupBefore = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const monthClicks = db.prepare(`
      SELECT COUNT(*) AS count FROM dev_whatsapp_clicks
      WHERE workspace_id = ? AND created_at >= ?
    `).get(activeWorkspaceId(), start) as { count: number };
    const topProduct = db.prepare(`
      SELECT product_name AS productName, COUNT(*) AS count
      FROM dev_whatsapp_clicks
      WHERE workspace_id = ? AND created_at >= ? AND product_name != 'Catalogue'
      GROUP BY product_name ORDER BY count DESC, product_name ASC LIMIT 1
    `).get(activeWorkspaceId(), start) as { productName: string; count: number } | undefined;
    const followupTotal = db.prepare(`
      SELECT COUNT(*) AS count
      FROM dev_whatsapp_clicks
      WHERE workspace_id = ? AND sold_at IS NULL AND follow_up_sent_at IS NULL AND created_at <= ?
    `).get(activeWorkspaceId(), followupBefore) as { count: number };
    const followups = db.prepare(`
      SELECT id, product_name AS productName, platform, post_id AS postId, created_at AS createdAt,
        follow_up_opened_at AS followUpOpenedAt, follow_up_sent_at AS followUpSentAt,
        recipient_phone AS recipientPhone
      FROM dev_whatsapp_clicks
      WHERE workspace_id = ? AND sold_at IS NULL AND follow_up_sent_at IS NULL AND created_at <= ?
      ORDER BY created_at ASC LIMIT 20
    `).all(activeWorkspaceId(), followupBefore) as Array<{
      id: string; productName: string; platform: string; postId: string | null; createdAt: string;
      followUpOpenedAt: string | null; followUpSentAt: string | null; recipientPhone: string;
    }>;
    const recent = db.prepare(`
      SELECT id, product_name AS productName, platform, post_id AS postId,
        sold_at AS soldAt, created_at AS createdAt
      FROM dev_whatsapp_clicks WHERE workspace_id = ?
      ORDER BY created_at DESC LIMIT 20
    `).all(activeWorkspaceId()) as Array<{
      id: string; productName: string; platform: string; postId: string | null;
      soldAt: string | null; createdAt: string;
    }>;
    res.json({
      clicksThisMonth: Number(monthClicks.count),
      topProduct: topProduct?.productName || null,
      topProductClicks: Number(topProduct?.count || 0),
      followupCount: Number(followupTotal.count),
      followups,
      recent,
      asOf: now,
    });
  } catch (error) {
    next(error);
  }
});

router.patch("/dev-sandbox/whatsapp/clicks/:clickId", async (req, res, next) => {
  const clickId = req.params.clickId;
  if (!/^[0-9a-f-]{36}$/i.test(clickId) || req.body?.action !== "sold") {
    res.status(400).json({ error: "Choose a valid click and mark it sold." });
    return;
  }
  try {
    const db = await getDatabase();
    const result = db.prepare(`
      UPDATE dev_whatsapp_clicks SET sold_at = ?
      WHERE id = ? AND workspace_id = ? AND sold_at IS NULL
    `).run(new Date().toISOString(), clickId, activeWorkspaceId());
    if (!result.changes) {
      res.status(404).json({ error: "This WhatsApp enquiry was not found or is already marked sold." });
      return;
    }
    res.json({ sold: true, clickId });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/whatsapp/clicks/:clickId/follow-up", async (req, res, next) => {
  const clickId = req.params.clickId;
  const state = req.body?.state;
  const phone = normalizePreviewPhone(req.body?.recipientPhone);
  if (!/^[0-9a-f-]{36}$/i.test(clickId) || !["opened", "sent"].includes(state) || phone.length < 8) {
    res.status(400).json({ error: "Enter a customer WhatsApp number and choose opened or sent." });
    return;
  }
  try {
    const database = await getDatabase();
    const now = new Date().toISOString();
    const field = state === "sent" ? "follow_up_sent_at" : "follow_up_opened_at";
    const result = database.prepare(`
      UPDATE dev_whatsapp_clicks SET ${field} = ?, recipient_phone = ?
      WHERE id = ? AND workspace_id = ? AND sold_at IS NULL
    `).run(now, phone, clickId, activeWorkspaceId());
    if (!result.changes) {
      res.status(404).json({ error: "This WhatsApp lead was not found or is already closed." });
      return;
    }
    res.json({ ok: true, state, recordedAt: now });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/whatsapp/send-follow-up", async (req, res, next) => {
  const recipientPhone = normalizePreviewPhone(req.body?.recipientPhone);
  const message = typeof req.body?.message === "string" ? req.body.message.trim().slice(0, 1000) : "";
  if (recipientPhone.length < 8 || !message) {
    res.status(400).json({ error: "Enter a customer WhatsApp number and a short message." });
    return;
  }
  const token = process.env.WHATSAPP_TOKEN || process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (token && phoneNumberId) {
    try {
      const response = await fetch(`https://graph.facebook.com/v22.0/${encodeURIComponent(phoneNumberId)}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: recipientPhone,
          type: "text",
          text: { body: message },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (response.ok) {
        res.json({ delivery: "sent", statusCode: response.status });
        return;
      }
      res.json({
        delivery: "composer",
        statusCode: response.status,
        url: buildWhatsappUrl(recipientPhone, message),
      });
      return;
    } catch {
      res.json({ delivery: "composer", statusCode: 0, url: buildWhatsappUrl(recipientPhone, message) });
      return;
    }
  }
  res.json({ delivery: "composer", statusCode: 0, url: buildWhatsappUrl(recipientPhone, message) });
});

function buildWhatsappUrl(phone: string, message: string) {
  const url = new URL(`https://wa.me/${phone}`);
  url.searchParams.set("text", message);
  return url.toString();
}

function previewOrigin(req: import("express").Request) {
  const forwardedProtocol = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwardedProtocol || req.protocol;
  const host = req.get("x-forwarded-host")?.split(",")[0]?.trim() || req.get("host");
  if (!host || !/^[a-z0-9.-]+(?::\d{1,5})?$/i.test(host) || !["http", "https"].includes(protocol)) {
    throw new Error("The local preview host is unavailable.");
  }
  return `${protocol}://${host}`;
}

function signedDevFileUrl(req: import("express").Request, database: DatabaseSync, fileId: string) {
  const secret = database.prepare(
    "SELECT value FROM dev_sandbox_secrets WHERE name = 'media_signing_secret'",
  ).get() as { value: string } | undefined;
  if (!secret?.value) throw new Error("The local media signing key is unavailable.");
  const expires = Math.floor(Date.now() / 1000) + 24 * 60 * 60;
  const workspaceId = activeWorkspaceId();
  const signature = createHmac("sha256", secret.value).update(`${workspaceId}:${fileId}:${expires}`).digest("base64url");
  const url = new URL(`/api/dev-sandbox/public-media/${encodeURIComponent(fileId)}`, previewOrigin(req));
  url.searchParams.set("workspace", workspaceId);
  url.searchParams.set("expires", String(expires));
  url.searchParams.set("signature", signature);
  return url.toString();
}

router.get("/dev-sandbox/whatsapp/order/:productId", async (req, res, next) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.productId)) {
    res.status(400).json({ error: "Choose a valid product." });
    return;
  }
  try {
    const db = await getDatabase();
    const product = db.prepare(`
      SELECT id, name, price, image_file_id AS imageFileId, hide_price AS hidePrice
      FROM dev_whatsapp_products
      WHERE id = ? AND workspace_id = ? AND order_enabled = 1
    `).get(req.params.productId, activeWorkspaceId()) as {
      id: string; name: string; price: string; imageFileId: string; hidePrice: number;
    } | undefined;
    const brand = readBrandProfile(db);
    const phone = normalizeDevWhatsAppNumber(brand.whatsappNumber);
    if (!product || !phone) {
      res.status(409).json({ error: "This product is not ready for WhatsApp orders." });
      return;
    }
    const requestedImageId = typeof req.query.mediaFileId === "string" &&
      /^[0-9a-f-]{36}$/i.test(req.query.mediaFileId)
      ? req.query.mediaFileId
      : product.imageFileId;
    const image = db.prepare(`
      SELECT id FROM dev_uploads
      WHERE id = ? AND workspace_id = ? AND kind = 'post-media' AND mime_type LIKE 'image/%'
    `).get(requestedImageId, activeWorkspaceId());
    if (!image) {
      res.status(409).json({ error: "Upload a product image before sharing its WhatsApp order link." });
      return;
    }
    const source = whatsappSource(req.query.source);
    const postId = typeof req.query.postId === "string" ? req.query.postId.slice(0, 80) : null;
    const clickId = randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO dev_whatsapp_clicks (id, workspace_id, product_id, product_name, platform, post_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(clickId, activeWorkspaceId(), product.id, product.name, source, postId, createdAt);
    const imageUrl = signedDevFileUrl(req, db, requestedImageId);
    const visiblePrice = !product.hidePrice && product.price ? ` Listed price: ${product.price}.` : "";
    const message = `Hi ${brand.businessName}! I want ${product.name}. Image: ${imageUrl}.${visiblePrice} Can you confirm price and delivery to Kampala?`;
    res.redirect(302, buildWhatsappUrl(phone, message));
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/whatsapp/catalogue", async (req, res, next) => {
  try {
    const db = await getDatabase();
    const brand = readBrandProfile(db);
    const phone = normalizeDevWhatsAppNumber(brand.whatsappNumber);
    const products = readWhatsAppProducts(db).filter((product) => product.orderEnabled);
    if (!phone) {
      res.status(409).json({ error: "Add a valid business WhatsApp number before sharing the catalogue." });
      return;
    }
    if (products.length < 5) {
      res.status(409).json({ error: "Enable WhatsApp orders for at least five products to use Catalogue Mode." });
      return;
    }
    const source = whatsappSource(req.query.source);
    const clickId = randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO dev_whatsapp_clicks (id, workspace_id, product_id, product_name, platform, created_at)
      VALUES (?, ?, NULL, 'Catalogue', ?, ?)
    `).run(clickId, activeWorkspaceId(), source, createdAt);
    const lines = products.map((product) => {
      const price = !product.hidePrice && product.price ? ` — ${product.price}` : "";
      return `• ${product.name}${price} · ${signedDevFileUrl(req, db, product.imageFileId)}`;
    });
    const message = `Hi ${brand.businessName}! Please help me with your catalogue:\n${lines.join("\n")}\nCan you confirm availability and delivery to Kampala?`;
    res.redirect(302, buildWhatsappUrl(phone, message));
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/prices", async (_req, res, next) => {
  try {
    const db = await getDatabase();
    res.json({ packagePrices: readPackagePrices(db) });
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/payment-options", async (_req, res, next) => {
  try {
    const db = await getDatabase();
    const settings = readAdminSettings(db);
    res.json({
      manualMomoNumber: settings.manualMomoNumber || "07XX XXX XXX",
      airtelMomoNumber: settings.airtelMomoNumber || "07XX XXX XXX",
    });
  } catch (error) {
    next(error);
  }
});

router.put("/dev-sandbox/brand", async (req, res, next) => {
  const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
  const text = (key: string, limit: number) =>
    typeof body[key] === "string" ? body[key].trim().slice(0, limit) : "";
  const tone = text("tone", 24);
  const logoUrl = text("logoUrl", 500);
  const logoMatch = logoUrl.match(/\/files\/([0-9a-f-]{36})(?:\?|$)/i);
  const logoFileId = text("logoFileId", 64) || logoMatch?.[1] || null;
  const whatsappNumber = normalizeDevWhatsAppNumber(text("whatsappNumber", 50) || text("phone", 50));
  if (!["funny", "professional", "luxury"].includes(tone)) {
    res.status(400).json({ error: "Choose Funny, Professional, or Luxury tone." });
    return;
  }
  if (!whatsappNumber) {
    res.status(400).json({ error: "Enter a valid business WhatsApp number, such as +256 7XX XXX XXX." });
    return;
  }
  try {
    const db = await getDatabase();
    if (logoFileId) {
      const logo = db.prepare(
        "SELECT id FROM dev_uploads WHERE id = ? AND workspace_id = ? AND kind = 'logo'",
      ).get(logoFileId, activeWorkspaceId());
      if (!logo) {
        res.status(400).json({ error: "Upload a logo from this workspace first." });
        return;
      }
    }
    db.prepare(`
      UPDATE dev_brand_profiles SET business_name = ?, logo_file_id = ?,
        primary_color = ?, secondary_color = ?, bio = ?, phone = ?, whatsapp_number = ?, location = ?,
        products_services = ?, prices = ?, tone = ?, target_audience = ?, updated_at = ?
      WHERE workspace_id = ?
    `).run(
      text("businessName", 120) || "My Business",
      logoFileId,
      /^#[0-9a-f]{6}$/i.test(text("primaryColor", 7)) ? text("primaryColor", 7) : "#0F766E",
      /^#[0-9a-f]{6}$/i.test(text("secondaryColor", 7)) ? text("secondaryColor", 7) : "#E86A2C",
      text("bio", 1000),
      text("phone", 50),
      whatsappNumber,
      text("location", 160),
      text("productsServices", 1000),
      text("prices", 500),
      tone,
      text("targetAudience", 300),
      new Date().toISOString(),
      activeWorkspaceId(),
    );
    res.json({ brand: readBrandProfile(db) });
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/accounts", async (_req, res, next) => {
  try {
    const db = await getDatabase();
    res.json({
      accounts: readAccounts(db),
      platformLimit: currentPackageLimits(db).platforms,
      availablePlatforms: PLATFORMS,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/accounts/:platform/connect", async (req, res, next) => {
  const platform = req.params.platform;
  if (!PLATFORMS.includes(platform as (typeof PLATFORMS)[number])) {
    res.status(400).json({ error: "Choose a supported platform." });
    return;
  }
  try {
    const db = await getDatabase();
    const limits = currentPackageLimits(db);
    if (!limits.platforms) {
      res.status(409).json({ error: "Select and activate a package before connecting platforms." });
      return;
    }
    const accounts = readAccounts(db);
    const alreadyConnected = accounts.some((account) => account.platform === platform);
    const connectedCount = accounts.filter((account) => account.status === "connected").length;
    if (!alreadyConnected && connectedCount >= limits.platforms) {
      const subscription = readSubscription(db);
      const upgrade = subscription.plan === "silver" ? "Gold" : "Platinum";
      res.status(409).json({ error: `Your package allows ${limits.platforms} platforms. Upgrade to ${upgrade} to connect more.` });
      return;
    }
    const oldAccount = accounts.find((account) => account.platform === platform);
    const account = {
      id: randomUUID(),
      status: "connected" as const,
      followers: oldAccount?.followers ?? ((platform.length * 1379) % 25_000) + 120,
    };
    db.prepare(`
      INSERT INTO dev_platform_accounts (id, workspace_id, platform, status, followers, connected_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(workspace_id, platform) DO UPDATE SET status = 'connected', connected_at = excluded.connected_at
    `).run(account.id, activeWorkspaceId(), platform, account.status, account.followers, new Date().toISOString());
    res.json({ account: { platform, ...account }, platformLimit: limits.platforms });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/files", async (req, res, next) => {
  const kind = req.get("x-file-kind") || "";
  const mimeType = (req.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const allowedKinds = ["logo", "payment-proof", "post-media"];
  const extensionByType: Record<string, string> = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
  };
  if (!allowedKinds.includes(kind) || !extensionByType[mimeType]) {
    res.status(400).json({ error: "Upload a JPG, PNG, or WebP image." });
    return;
  }
  try {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buffer.length;
      if (totalBytes > 4 * 1024 * 1024) {
        res.status(413).json({ error: "Images must be 4 MB or smaller." });
        return;
      }
      chunks.push(buffer);
    }
    if (!totalBytes) {
      res.status(400).json({ error: "Choose an image to upload." });
      return;
    }
    const id = randomUUID();
    const storedName = `${id}${extensionByType[mimeType]}`;
    const filePath = resolve(uploadsPath, storedName);
    if (!filePath.startsWith(`${uploadsPath}/`)) {
      res.status(400).json({ error: "Invalid upload name." });
      return;
    }
    writeFileSync(filePath, Buffer.concat(chunks));
    const db = await getDatabase();
    db.prepare(`
      INSERT INTO dev_uploads (id, workspace_id, kind, stored_name, mime_type, original_name, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      activeWorkspaceId(),
      kind,
      storedName,
      mimeType,
      basename(decodeURIComponent(req.get("x-file-name") || "image")),
      new Date().toISOString(),
    );
    res.status(201).json({
      fileId: id,
      kind,
      mimeType,
      path: `/api/dev-sandbox/files/${encodeURIComponent(id)}?workspace=${encodeURIComponent(activeWorkspaceId())}`,
    });
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/public-media/:fileId", async (req, res, next) => {
  const fileId = req.params.fileId;
  const workspaceId = typeof req.query.workspace === "string" ? req.query.workspace : activeWorkspaceId();
  const expires = typeof req.query.expires === "string" ? Number(req.query.expires) : 0;
  const signature = typeof req.query.signature === "string" ? req.query.signature : "";
  if (!/^[0-9a-f-]{36}$/i.test(fileId) || !Number.isSafeInteger(expires) ||
    expires <= Math.floor(Date.now() / 1000) || !/^[A-Za-z0-9_-]{43}$/.test(signature)) {
    res.sendStatus(403);
    return;
  }
  try {
    const db = await getDatabase();
    const secret = db.prepare(
      "SELECT value FROM dev_sandbox_secrets WHERE name = 'media_signing_secret'",
    ).get() as { value: string } | undefined;
    if (!secret?.value) {
      res.sendStatus(403);
      return;
    }
    const expected = createHmac("sha256", secret.value).update(`${workspaceId}:${fileId}:${expires}`).digest();
    const provided = Buffer.from(signature, "base64url");
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      res.sendStatus(403);
      return;
    }
    const file = db.prepare(`
      SELECT stored_name AS storedName, mime_type AS mimeType
      FROM dev_uploads WHERE id = ? AND workspace_id = ? AND kind = 'post-media'
        AND mime_type LIKE 'image/%'
    `).get(fileId, workspaceId) as { storedName: string; mimeType: string } | undefined;
    if (!file) {
      res.sendStatus(404);
      return;
    }
    const filePath = resolve(uploadsPath, basename(file.storedName));
    if (!filePath.startsWith(`${uploadsPath}/`)) {
      res.sendStatus(404);
      return;
    }
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(readFileSync(filePath));
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/files/:fileId", async (req, res, next) => {
  const fileId = req.params.fileId;
  if (!/^[0-9a-f-]{36}$/i.test(fileId)) {
    res.status(400).json({ error: "Invalid file ID." });
    return;
  }
  try {
    const db = await getDatabase();
    const file = db.prepare(`
      SELECT stored_name AS storedName, mime_type AS mimeType
      FROM dev_uploads WHERE id = ? AND workspace_id = ?
    `).get(fileId, activeWorkspaceId()) as { storedName: string; mimeType: string } | undefined;
    if (!file) {
      res.sendStatus(404);
      return;
    }
    const safeName = basename(file.storedName);
    const filePath = resolve(uploadsPath, safeName);
    if (!filePath.startsWith(`${uploadsPath}/`)) {
      res.status(400).json({ error: "Invalid file path." });
      return;
    }
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Cache-Control", "private, no-store");
    res.send(readFileSync(filePath));
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/billing/select", async (req, res, next) => {
  const plan = req.body?.plan as Plan;
  const billingType = req.body?.billingType as BillingType;
  if (!Object.hasOwn(PLAN_LIMITS, plan) || !["monthly", "yearly", "lifetime"].includes(billingType)) {
    res.status(400).json({ error: "Choose a valid package and billing type." });
    return;
  }
  try {
    const db = await getDatabase();
    if (billingType === "lifetime") {
      const founders = db.prepare(`
        SELECT COUNT(*) AS value FROM dev_subscriptions
        WHERE billing_type = 'lifetime' AND status != 'rejected'
      `).get() as { value: number };
      if (Number(founders.value) >= 10) {
        res.status(409).json({ error: "The first 10 Founder Lifetime spots are full." });
        return;
      }
    }
    const year = new Date().getUTCFullYear();
    const sequence = db.prepare(
      "SELECT COUNT(*) AS value FROM dev_payments WHERE strftime('%Y', created_at) = ?",
    ).get(String(year)) as { value: number };
    const reference = `MB-${plan.toUpperCase()}-${year}-${String(Number(sequence.value) + 1).padStart(3, "0")}`;
    const amount = readPackagePrices(db)[plan][billingType];
    db.prepare(`
      INSERT INTO dev_subscriptions (workspace_id, plan, billing_type, status, amount, reference, selected_at, renewal_at)
      VALUES (?, ?, ?, 'pending', ?, ?, ?, NULL)
      ON CONFLICT(workspace_id) DO UPDATE SET
        plan = excluded.plan, billing_type = excluded.billing_type,
        status = 'pending', amount = excluded.amount, reference = excluded.reference,
        selected_at = excluded.selected_at, renewal_at = NULL
    `).run(activeWorkspaceId(), plan, billingType, amount, reference, new Date().toISOString());
    res.json({ subscription: readSubscription(db), amount, reference });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/payments/proof", async (req, res, next) => {
  const fileId = typeof req.body?.fileId === "string" ? req.body.fileId : "";
  const payHalf = req.body?.payHalf === true;
  const paymentMethod = typeof req.body?.paymentMethod === "string" ? req.body.paymentMethod : "mtn_momo";
  const supportedPaymentMethods = ["mtn_momo", "airtel_momo", "card", "pesapal"];
  if (!supportedPaymentMethods.includes(paymentMethod)) {
    res.status(400).json({ error: "Choose MTN MoMo, Airtel, Card, or Pesapal test mode." });
    return;
  }
  try {
    const db = await getDatabase();
    const subscription = readSubscription(db);
    if (subscription.status !== "pending" || !subscription.plan || !subscription.billingType || !subscription.reference) {
      res.status(409).json({ error: "Select a package before submitting payment proof." });
      return;
    }
    const proof = db.prepare(`
      SELECT id FROM dev_uploads WHERE id = ? AND workspace_id = ? AND kind = 'payment-proof'
    `).get(fileId, activeWorkspaceId());
    if (!proof) {
      res.status(400).json({ error: "Upload your payment screenshot first." });
      return;
    }
    if (payHalf && !["silver", "gold"].includes(subscription.plan)) {
      res.status(400).json({ error: "The 50% start option is available for Silver and Gold only." });
      return;
    }
    const fullAmount = Number(subscription.amount);
    const amount = payHalf ? Math.ceil(fullAmount / 2) : fullAmount;
    const paymentId = randomUUID();
    db.prepare(`
      INSERT INTO dev_payments (
        id, workspace_id, plan, billing_type, amount, full_amount, balance,
        reference, proof_file_id, status, payment_method, reconciliation_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
    `).run(
      paymentId, activeWorkspaceId(), subscription.plan, subscription.billingType,
      amount, fullAmount, fullAmount - amount, subscription.reference, fileId, paymentMethod,
      paymentMethod === "pesapal" ? "test_not_connected" : "needs_review", new Date().toISOString(),
    );
    res.status(201).json({ paymentId, status: "pending", amount, balance: fullAmount - amount });
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/admin/overview", async (_req, res, next) => {
  try {
    const db = await getDatabase();
    res.json(readAdminOverview(db));
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/admin/businesses", async (_req, res, next) => {
  try {
    const db = await getDatabase();
    res.json({ businesses: readAdminBusinesses(db) });
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/admin/businesses/:workspaceId/timeline", async (req, res, next) => {
  if (req.params.workspaceId !== activeWorkspaceId()) {
    res.status(404).json({ error: "This local development business was not found." });
    return;
  }
  try {
    const db = await getDatabase();
    const events = db.prepare(`
      SELECT id, type, title, detail, created_at AS createdAt
      FROM (
        SELECT id, 'post' AS type, title, status || ' · ' || COALESCE(platforms_json, '[]') AS detail, created_at
        FROM dev_posts WHERE workspace_id = ?
        UNION ALL
        SELECT id, 'payment' AS type, 'Payment ' || status AS title,
          plan || ' · ' || billing_type || ' · ' || amount || ' UGX · ' || reference AS detail, created_at
        FROM dev_payments WHERE workspace_id = ?
        UNION ALL
        SELECT id, 'login' AS type, 'Development session started' AS title,
          'Synthetic DEV session; real login is bypassed.' AS detail, created_at
        FROM dev_login_events WHERE workspace_id = ?
        UNION ALL
        SELECT id, 'admin' AS type, action AS title, detail, created_at
        FROM dev_admin_audit WHERE workspace_id = ?
      )
      ORDER BY createdAt DESC LIMIT 100
    `).all(activeWorkspaceId(), activeWorkspaceId(), activeWorkspaceId(), activeWorkspaceId());
    res.json({ events });
  } catch (error) {
    next(error);
  }
});

router.patch("/dev-sandbox/admin/businesses/:workspaceId", async (req, res, next) => {
  const workspaceId = req.params.workspaceId;
  const action = req.body?.action;
  if (workspaceId !== activeWorkspaceId()) {
    res.status(404).json({ error: "This local development business was not found." });
    return;
  }
  const actions = ["pause", "activate", "delete", "impersonate", "change_package", "note"];
  if (!actions.includes(action)) {
    res.status(400).json({ error: "Choose a supported business action." });
    return;
  }
  try {
    const db = await getDatabase();
    if (action === "pause" || action === "activate" || action === "delete") {
      const status: BusinessStatus = action === "pause" ? "paused" : action === "delete" ? "deleted" : "active";
      db.prepare(`
        INSERT INTO dev_business_admin (workspace_id, status, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(workspace_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at
      `).run(workspaceId, status, new Date().toISOString());
      recordAdminAction(db, workspaceId, `Business ${status}`, status === "deleted"
        ? "Soft-deleted from the active list; local business records are retained."
        : "Updated in the isolated development sandbox.");
      res.json({
        business: readAdminBusinesses(db).find((business) => business.id === workspaceId),
        message: status === "deleted"
          ? "Business hidden from active operations. Its sandbox records were retained."
          : `Business ${status} in the local sandbox.`,
      });
      return;
    }
    if (action === "change_package") {
      const plan = req.body?.plan as Plan;
      const billingType = req.body?.billingType as BillingType;
      if (!Object.hasOwn(PLAN_LIMITS, plan) || !["monthly", "yearly", "lifetime"].includes(billingType)) {
        res.status(400).json({ error: "Choose a valid package and billing type." });
        return;
      }
      const subscription = readSubscription(db);
      const amount = readPackagePrices(db)[plan][billingType];
      db.prepare(`
        UPDATE dev_subscriptions SET plan = ?, billing_type = ?, amount = ?
        WHERE workspace_id = ?
      `).run(plan, billingType, amount, workspaceId);
      recordAdminAction(db, workspaceId, "Package changed", `${plan} · ${billingType}`);
      res.json({
        business: readAdminBusinesses(db).find((business) => business.id === workspaceId),
        message: `Package changed to ${plan} ${billingType}${subscription.status === "active" ? " for the active subscription" : ""}.`,
      });
      return;
    }
    if (action === "note") {
      const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 2000) : "";
      db.prepare(`
        INSERT INTO dev_business_admin (workspace_id, status, internal_note, updated_at)
        VALUES (?, 'active', ?, ?)
        ON CONFLICT(workspace_id) DO UPDATE SET internal_note = excluded.internal_note, updated_at = excluded.updated_at
      `).run(workspaceId, note, new Date().toISOString());
      recordAdminAction(db, workspaceId, "Internal note updated", note);
      res.json({ business: readAdminBusinesses(db).find((business) => business.id === workspaceId) });
      return;
    }
    recordAdminAction(db, workspaceId, "Impersonation preview opened", "Sandbox-only view; no identity or owner data changed.");
    res.json({
      business: readAdminBusinesses(db).find((business) => business.id === workspaceId),
      redirect: `/dashboard?impersonating=${encodeURIComponent(workspaceId)}`,
      message: "Opening the existing sandbox business dashboard. No identity was changed.",
    });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/admin/businesses/bulk", async (req, res, next) => {
  const ids = Array.isArray(req.body?.ids)
    ? [...new Set<string>((req.body.ids as unknown[]).filter((id): id is string => typeof id === "string"))]
    : [];
  const action = req.body?.action;
  if (!ids.length || ids.length > 100) {
    res.status(400).json({ error: "Select one or more available local businesses." });
    return;
  }
  if (!["pause", "activate", "whatsapp"].includes(action)) {
    res.status(400).json({ error: "Choose pause, activate, or WhatsApp preview." });
    return;
  }
  try {
    const db = await getDatabase();
    const placeholders = ids.map(() => "?").join(",");
    const ownedCount = (db.prepare(`
      SELECT COUNT(*) AS count FROM dev_workspaces WHERE user_id = ? AND id IN (${placeholders})
    `).get(DEV_USER_ID, ...ids) as { count: number }).count;
    if (ownedCount !== ids.length) {
      res.status(400).json({ error: "Select only available local businesses." });
      return;
    }
    if (action === "whatsapp") {
      const businesses = readAdminBusinesses(db).filter((business) => ids.includes(business.id));
      for (const business of businesses) {
        queueLocalMessage(
          db,
          business.id,
          "bulk_renewal_reminder",
          `Hi ${business.businessName}, this is a local renewal reminder preview for your ${business.package || "current"} package. No message was sent.`,
        );
      }
      res.json({ updated: 0, queued: businesses.length, message: `${businesses.length} unsent WhatsApp preview(s) saved to the local outbox.` });
      return;
    }
    const status: BusinessStatus = action === "pause" ? "paused" : "active";
    const update = db.prepare(`
      INSERT INTO dev_business_admin (workspace_id, status, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(workspace_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at
    `);
    for (const id of ids) {
      update.run(id, status, new Date().toISOString());
      recordAdminAction(db, id, `Bulk ${status}`, "Bulk action from business directory.");
    }
    res.json({ updated: ids.length, queued: 0, message: `${ids.length} business status(es) changed in the local sandbox.` });
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/admin/automation", async (_req, res, next) => {
  try {
    const db = await getDatabase();
    const settings = db.prepare(`
      SELECT reminder_7d AS reminder7d, reminder_1d AS reminder1d,
        pause_on_expiry AS pauseOnExpiry, payment_success AS paymentSuccess
      FROM dev_admin_settings WHERE id = 1
    `).get() as { reminder7d: number; reminder1d: number; pauseOnExpiry: number; paymentSuccess: number };
    const business = readAdminBusinesses(db)[0];
    const renewalDate = business?.renewsAt ? new Date(business.renewsAt) : null;
    const dateBefore = (days: number) => renewalDate
      ? new Date(renewalDate.getTime() - days * 86_400_000).toISOString()
      : null;
    const packageName = business?.package ? `${business.package[0].toUpperCase()}${business.package.slice(1)}` : "current";
    const amount = Number(business?.amount || 0).toLocaleString("en-UG");
    const previews = [
      {
        id: "reminder7d",
        trigger: "7 days before expiry",
        message: `Hi ${business?.businessName || "client"}, your ${packageName} package expires in 7 days. Pay ${amount} UGX to continue.`,
        enabled: Boolean(settings.reminder7d),
        scheduledFor: dateBefore(7),
      },
      {
        id: "reminder1d",
        trigger: "1 day before expiry",
        message: `Hi ${business?.businessName || "client"}, your ${packageName} package expires tomorrow.`,
        enabled: Boolean(settings.reminder1d),
        scheduledFor: dateBefore(1),
      },
      {
        id: "pauseOnExpiry",
        trigger: "On expiry",
        message: `Your ${packageName} workspace is paused after expiry. Pay to resume.`,
        enabled: Boolean(settings.pauseOnExpiry),
        scheduledFor: renewalDate?.toISOString() || null,
      },
      {
        id: "paymentSuccess",
        trigger: "After payment approval",
        message: `Welcome back. Your ${packageName} workspace is active.`,
        enabled: Boolean(settings.paymentSuccess),
        scheduledFor: null,
      },
    ];
    const outbox = db.prepare(`
      SELECT id, message, status, created_at AS createdAt
      FROM dev_message_outbox ORDER BY created_at DESC LIMIT 20
    `).all();
    res.json({
      toggles: {
        reminder7d: Boolean(settings.reminder7d),
        reminder1d: Boolean(settings.reminder1d),
        pauseOnExpiry: Boolean(settings.pauseOnExpiry),
        paymentSuccess: Boolean(settings.paymentSuccess),
      },
      previews,
      outbox,
    });
  } catch (error) {
    next(error);
  }
});

router.put("/dev-sandbox/admin/automation", async (req, res, next) => {
  const values = ["reminder7d", "reminder1d", "pauseOnExpiry", "paymentSuccess"];
  if (values.some((key) => typeof req.body?.[key] !== "boolean")) {
    res.status(400).json({ error: "Provide all four reminder settings as true or false." });
    return;
  }
  try {
    const db = await getDatabase();
    db.prepare(`
      UPDATE dev_admin_settings SET reminder_7d = ?, reminder_1d = ?,
        pause_on_expiry = ?, payment_success = ?, updated_at = ? WHERE id = 1
    `).run(
      req.body.reminder7d ? 1 : 0,
      req.body.reminder1d ? 1 : 0,
      req.body.pauseOnExpiry ? 1 : 0,
      req.body.paymentSuccess ? 1 : 0,
      new Date().toISOString(),
    );
    res.json({
      toggles: {
        reminder7d: req.body.reminder7d,
        reminder1d: req.body.reminder1d,
        pauseOnExpiry: req.body.pauseOnExpiry,
        paymentSuccess: req.body.paymentSuccess,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/admin/automation/queue", async (req, res, next) => {
  const action = req.body?.action;
  if (!["all_expiring", "renewal_reminder", "selected", "process_due"].includes(action)) {
    res.status(400).json({ error: "Choose an available reminder action." });
    return;
  }
  try {
    const db = await getDatabase();
    const businesses = readAdminBusinesses(db);
    const now = Date.now();
    const inSevenDays = now + 7 * 86_400_000;
    if (action === "process_due") {
      const automation = db.prepare(`
        SELECT reminder_7d AS reminder7d, reminder_1d AS reminder1d, pause_on_expiry AS pauseOnExpiry
        FROM dev_admin_settings WHERE id = 1
      `).get() as { reminder7d: number; reminder1d: number; pauseOnExpiry: number };
      let queued = 0;
      let paused = 0;
      for (const business of businesses) {
        if (business.businessStatus !== "active" || business.subscriptionStatus !== "active" ||
          !business.renewsAt || business.billingType === "lifetime") continue;
        const renewal = new Date(business.renewsAt).getTime();
        if (!Number.isFinite(renewal)) continue;
        const daysRemaining = (renewal - now) / 86_400_000;
        const plan = business.package ? `${business.package[0].toUpperCase()}${business.package.slice(1)}` : "current";
        const amount = business.amount.toLocaleString("en-UG");
        if (automation.reminder7d && daysRemaining <= 7 && daysRemaining > 6) {
          if (queueLocalMessageOnce(
            db, business.id, `renewal-7d:${business.renewsAt}`,
            `Hi ${business.businessName}, your ${plan} expires in 7 days. Pay ${amount} UGX to continue. This is an unsent local preview.`,
          )) queued += 1;
        }
        if (automation.reminder1d && daysRemaining <= 1 && daysRemaining > 0) {
          if (queueLocalMessageOnce(
            db, business.id, `renewal-1d:${business.renewsAt}`,
            `Hi ${business.businessName}, your ${plan} expires tomorrow. This is an unsent local preview.`,
          )) queued += 1;
        }
        if (renewal <= now && automation.pauseOnExpiry) {
          db.prepare(`
            UPDATE dev_business_admin SET status = 'paused', updated_at = ? WHERE workspace_id = ?
          `).run(new Date().toISOString(), business.id);
          if (queueLocalMessageOnce(
            db, business.id, `expired:${business.renewsAt}`,
            `Your ${plan} workspace is paused after expiry. Pay to resume. This is an unsent local preview.`,
          )) queued += 1;
          recordAdminAction(db, business.id, "Workspace paused on expiry", "Triggered by local automation preview.");
          paused += 1;
        }
      }
      res.json({
        queued,
        message: `Automation preview processed locally: ${paused} workspace(s) paused, ${queued} unsent reminder(s) queued.`,
      });
      return;
    }
    const selected = Array.isArray(req.body?.workspaceIds)
      ? new Set((req.body.workspaceIds as unknown[]).filter((id): id is string => typeof id === "string"))
      : new Set<string>();
    const targets = businesses.filter((business) => {
      if (business.businessStatus !== "active" || business.subscriptionStatus !== "active") return false;
      if (action === "selected") return selected.has(business.id);
      if (action === "all_expiring") {
        return !!business.renewsAt && new Date(business.renewsAt).getTime() >= now &&
          new Date(business.renewsAt).getTime() <= inSevenDays;
      }
      return true;
    });
    for (const business of targets) {
      const name = business.businessName;
      const plan = business.package ? `${business.package[0].toUpperCase()}${business.package.slice(1)}` : "current";
      const amount = business.amount.toLocaleString("en-UG");
      queueLocalMessage(db, business.id, action, `Hi ${name}, your ${plan} package is due for renewal. Pay ${amount} UGX to continue. This is an unsent local preview.`);
      recordAdminAction(db, business.id, "Renewal reminder queued", `Local preview only: ${action}`);
    }
    res.json({
      queued: targets.length,
      message: targets.length
        ? `${targets.length} unsent reminder preview(s) queued locally. No WhatsApp messages were sent.`
        : "No active businesses match this reminder action.",
    });
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/admin/settings", async (_req, res, next) => {
  try {
    const db = await getDatabase();
    res.json({ settings: readAdminSettings(db) });
  } catch (error) {
    next(error);
  }
});

router.put("/dev-sandbox/admin/settings", async (req, res, next) => {
  const systemWhatsappNumber = typeof req.body?.systemWhatsappNumber === "string"
    ? req.body.systemWhatsappNumber.trim().slice(0, 40) : "";
  const manualMomoNumber = typeof req.body?.manualMomoNumber === "string"
    ? req.body.manualMomoNumber.trim().slice(0, 40) : "";
  const airtelMomoNumber = typeof req.body?.airtelMomoNumber === "string"
    ? req.body.airtelMomoNumber.trim().slice(0, 40) : "";
  const candidatePrices = req.body?.packagePrices as Record<string, Record<string, unknown>> | undefined;
  const prices: typeof defaultPackagePrices = structuredClone(defaultPackagePrices);
  for (const plan of Object.keys(prices) as Plan[]) {
    for (const billingType of ["monthly", "yearly", "lifetime"] as const) {
      const value = Number(candidatePrices?.[plan]?.[billingType]);
      if (!Number.isSafeInteger(value) || value < 0 || value > 1_000_000_000) {
        res.status(400).json({ error: `Enter a valid UGX amount for ${plan} ${billingType}.` });
        return;
      }
      prices[plan][billingType] = value;
    }
  }
  try {
    const db = await getDatabase();
    db.prepare(`
      UPDATE dev_admin_settings SET system_whatsapp_number = ?, manual_momo_number = ?,
        airtel_momo_number = ?, package_prices_json = ?, updated_at = ? WHERE id = 1
    `).run(
      systemWhatsappNumber,
      manualMomoNumber,
      airtelMomoNumber,
      JSON.stringify(prices),
      new Date().toISOString(),
    );
    recordAdminAction(db, activeWorkspaceId(), "Admin settings updated", "Local sandbox configuration only.");
    res.json({ settings: readAdminSettings(db) });
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/admin/payments", async (_req, res, next) => {
  try {
    const db = await getDatabase();
    const payments = db.prepare(`
      SELECT p.id, p.workspace_id AS workspaceId, COALESCE(b.business_name, w.name) AS client, p.plan,
        p.billing_type AS billingType,
        p.amount, p.full_amount AS fullAmount, p.balance, p.reference,
        p.proof_file_id AS proofFileId, p.status, p.rejection_reason AS rejectionReason,
        p.payment_method AS paymentMethod, p.reconciliation_status AS reconciliationStatus,
        p.created_at AS createdAt, p.reviewed_at AS reviewedAt
      FROM dev_payments p
      JOIN dev_workspaces w ON w.id = p.workspace_id
      LEFT JOIN dev_brand_profiles b ON b.workspace_id = p.workspace_id
      ORDER BY p.created_at DESC
    `).all() as Array<{
      id: string;
      workspaceId: string;
      client: string;
      plan: Plan;
      billingType: BillingType;
      amount: number;
      fullAmount: number;
      balance: number;
      reference: string;
      proofFileId: string;
      status: string;
      rejectionReason: string;
      paymentMethod: string;
      reconciliationStatus: string;
      createdAt: string;
      reviewedAt: string | null;
    }>;
    const revenueRows = db.prepare(`
      SELECT payment_method AS method, SUM(amount) AS amount
      FROM dev_payments WHERE status = 'approved'
      GROUP BY payment_method
    `).all() as Array<{ method: string; amount: number | null }>;
    const methodTotals = { mtn: 0, airtel: 0, card: 0, pesapal: 0 };
    for (const row of revenueRows) {
      if (row.method === "mtn_momo") methodTotals.mtn += Number(row.amount || 0);
      else if (row.method === "airtel_momo") methodTotals.airtel += Number(row.amount || 0);
      else if (row.method === "card") methodTotals.card += Number(row.amount || 0);
      else if (row.method === "pesapal") methodTotals.pesapal += Number(row.amount || 0);
    }
    res.json({
      payments: payments.map((payment) => ({
        ...payment,
        proofUrl: `/api/dev-sandbox/files/${encodeURIComponent(payment.proofFileId)}?workspace=${encodeURIComponent(payment.workspaceId)}`,
      })),
      methodTotals,
      totalRevenue: Object.values(methodTotals).reduce((total, amount) => total + amount, 0),
      pendingCount: payments.filter((payment) => payment.status === "pending").length,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/admin/payments/:paymentId/review", async (req, res, next) => {
  const action = req.body?.action;
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 500) : "";
  if (!["approve", "reject"].includes(action)) {
    res.status(400).json({ error: "Choose approve or reject." });
    return;
  }
  if (action === "reject" && !reason) {
    res.status(400).json({ error: "Add a reason before rejecting this payment." });
    return;
  }
  try {
    const db = await getDatabase();
    const payment = db.prepare(`
      SELECT plan, billing_type AS billingType, full_amount AS fullAmount, status
      FROM dev_payments WHERE id = ? AND workspace_id = ?
    `).get(req.params.paymentId, activeWorkspaceId()) as {
      plan: Plan;
      billingType: BillingType;
      fullAmount: number;
      status: string;
    } | undefined;
    if (!payment || payment.status !== "pending") {
      res.status(404).json({ error: "This pending payment could not be found." });
      return;
    }
    const reviewedAt = new Date();
    const paymentStatus = action === "approve" ? "approved" : "rejected";
    db.prepare(`
      UPDATE dev_payments SET status = ?, rejection_reason = ?, reviewed_at = ? WHERE id = ?
    `).run(paymentStatus, reason, reviewedAt.toISOString(), req.params.paymentId);
    if (action === "approve") {
      const renewalAt = new Date(reviewedAt);
      renewalAt.setUTCDate(1);
      if (payment.billingType === "monthly") renewalAt.setUTCMonth(renewalAt.getUTCMonth() + 1);
      if (payment.billingType === "yearly") renewalAt.setUTCFullYear(renewalAt.getUTCFullYear() + 1);
      if (payment.billingType === "lifetime") renewalAt.setUTCFullYear(renewalAt.getUTCFullYear() + 3);
      db.prepare(`
        UPDATE dev_subscriptions SET status = 'active', amount = ?, renewal_at = ?
        WHERE workspace_id = ?
      `).run(payment.fullAmount, renewalAt.toISOString(), activeWorkspaceId());
      db.prepare(`
        UPDATE dev_business_admin SET status = 'active', updated_at = ? WHERE workspace_id = ?
      `).run(reviewedAt.toISOString(), activeWorkspaceId());
      const settings = db.prepare("SELECT payment_success AS paymentSuccess FROM dev_admin_settings WHERE id = 1")
        .get() as { paymentSuccess: number };
      if (settings.paymentSuccess) {
        const businessName = String((db.prepare(
          "SELECT business_name AS name FROM dev_brand_profiles WHERE workspace_id = ?",
        ).get(activeWorkspaceId()) as { name: string } | undefined)?.name || "My Business");
        queueLocalMessage(db, activeWorkspaceId(), "payment_success", `Welcome back, ${businessName}. Your workspace is active. This is an unsent local preview.`);
      }
    } else {
      db.prepare(`
        UPDATE dev_subscriptions SET status = 'rejected', renewal_at = NULL
        WHERE workspace_id = ?
      `).run(activeWorkspaceId());
    }
    res.json({ ok: true, status: paymentStatus });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/admin/payments/:paymentId/refund", async (req, res, next) => {
  try {
    const db = await getDatabase();
    const payment = db.prepare(`
      SELECT id, status FROM dev_payments WHERE id = ? AND workspace_id = ?
    `).get(req.params.paymentId, activeWorkspaceId()) as { id: string; status: string } | undefined;
    if (!payment || payment.status !== "approved") {
      res.status(409).json({ error: "Only an approved payment can be marked refunded." });
      return;
    }
    db.prepare(`
      UPDATE dev_payments SET status = 'refunded', reviewed_at = ? WHERE id = ?
    `).run(new Date().toISOString(), payment.id);
    db.prepare(`
      UPDATE dev_business_admin SET status = 'paused', updated_at = ? WHERE workspace_id = ?
    `).run(new Date().toISOString(), activeWorkspaceId());
    recordAdminAction(db, activeWorkspaceId(), "Payment marked refunded", `${payment.id} · sandbox record only`);
    res.json({
      ok: true,
      status: "refunded",
      businessStatus: "paused",
      message: "Payment marked REFUNDED and business paused in the sandbox. No funds were returned.",
    });
  } catch (error) {
    next(error);
  }
});

// TODO: Connect Pesapal/Flutterwave MoMo API here for auto activation.

router.post("/dev-sandbox/posts", async (req, res, next) => {
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  const idea = typeof req.body?.idea === "string"
    ? req.body.idea.trim()
    : typeof req.body?.caption === "string" ? req.body.caption.trim() : "";
  const platforms: string[] = Array.isArray(req.body?.platforms)
    ? [...new Set<string>((req.body.platforms as unknown[]).filter((platform): platform is string => typeof platform === "string"))]
    : [];
  const mediaFileId = typeof req.body?.mediaFileId === "string" ? req.body.mediaFileId : null;
  const templateId = typeof req.body?.templateId === "string" ? req.body.templateId : "";
  if (!idea || idea.length > 4000) {
    res.status(400).json({ error: "Add an idea up to 4,000 characters." });
    return;
  }
  if (!platforms.length || platforms.some((platform) => !PLATFORMS.includes(platform as (typeof PLATFORMS)[number]))) {
    res.status(400).json({ error: "Choose at least one supported connected platform." });
    return;
  }
  try {
    const db = await getDatabase();
    if (readBusinessStatus(db) !== "active") {
      res.status(409).json({ error: "This business is paused. Contact support to reactivate it." });
      return;
    }
    const subscription = readSubscription(db);
    if (subscription.status !== "active" || !subscription.plan) {
      res.status(409).json({ error: "Activate a package before creating posts." });
      return;
    }
    const connectedPlatforms = readAccounts(db)
      .filter((account) => account.status === "connected")
      .map((account) => account.platform);
    if (platforms.some((platform) => !connectedPlatforms.includes(platform))) {
      res.status(409).json({ error: "Select only connected platforms." });
      return;
    }
    const packageLimits = PLAN_LIMITS[subscription.plan];
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const usedRow = db.prepare(`
      SELECT COUNT(*) AS value FROM dev_posts
      WHERE workspace_id = ? AND is_billable = 1 AND created_at >= ?
    `).get(activeWorkspaceId(), monthStart.toISOString()) as { value: number };
    const used = Number(usedRow.value);
    if (used >= packageLimits.posts) {
      const nextPlan = subscription.plan === "silver" ? "Gold" : "Platinum";
      res.status(409).json({ error: `${subscription.plan[0].toUpperCase()}${subscription.plan.slice(1)} limit reached. Upgrade to ${nextPlan} to continue` });
      return;
    }
    if (mediaFileId) {
      const media = db.prepare(`
        SELECT id FROM dev_uploads WHERE id = ? AND workspace_id = ? AND kind = 'post-media'
      `).get(mediaFileId, activeWorkspaceId());
      if (!media) {
        res.status(400).json({ error: "Upload the image to this workspace first." });
        return;
      }
    }
    const brand = db.prepare(`
      SELECT business_name AS businessName, bio, location,
        products_services AS productsServices, prices, tone, target_audience AS targetAudience
      FROM dev_brand_profiles WHERE workspace_id = ?
    `).get(activeWorkspaceId()) as {
      businessName: string;
      bio: string;
      location: string;
      productsServices: string;
      prices: string;
      tone: "funny" | "professional" | "luxury";
      targetAudience: string;
    };
    const selectedTemplate = templateId
      ? readTemplateLibrary(db).find((template) => template.id === templateId)
      : undefined;
    if (templateId && !selectedTemplate) {
      res.status(400).json({ error: "Choose a service template from this workspace." });
      return;
    }
    const toneLead = brand.tone === "funny"
      ? "Good news, your scroll break has a purpose: "
      : brand.tone === "luxury"
        ? "A considered choice for those who value quality: "
        : "Made for your everyday needs: ";
    const product = brand.productsServices || "our products and services";
    const place = brand.location || "your area";
    const priceLine = priceLineForIdea(brand.prices, idea);
    const audienceLine = brand.targetAudience ? ` For ${brand.targetAudience}.` : "";
    const base = `${toneLead}${idea}`;
    const hashtags = `#${brand.businessName.replace(/[^a-z0-9]/gi, "")} #${place.replace(/[^a-z0-9]/gi, "")} #ShopLocal`;
    const formats: Record<string, string> = {
      "FB Long": `${base}\n\nExplore ${product} in ${place}.${priceLine}${audienceLine}\n${brand.bio}\nMessage us to ask or order.`,
      "IG Caption + Hashtags": `${base} Find ${product} in ${place}.${priceLine}\n\n${hashtags}`,
      "TikTok Script": `Hook: ${base}\nShow: ${product} that customers in ${place} can use.\nCTA: Send us a message to ask about availability.${priceLine}`,
      "WhatsApp Status": `${base} ${product} in ${place}.${priceLine} Message us to order.`,
      "X Short": `${base} ${product} · ${place}${priceLine}`.slice(0, 280),
      Story: `Frame 1: ${idea}\nFrame 2: ${product} · ${place}${priceLine}\nFrame 3: Message ${brand.businessName} today.`,
    };
    if (selectedTemplate) {
      Object.assign(
        formats,
        buildServiceTemplateFormats(
          readBrandProfile(db),
          selectedTemplate.name,
          selectedTemplate.price,
          selectedTemplate.hashtags,
          idea,
        ),
      );
    }
    const now = new Date();
    const post = {
      id: randomUUID(),
      title: (title || idea).slice(0, 120),
      caption: formats["IG Caption + Hashtags"],
      status: "scheduled" as const,
      scheduledAt: new Date(now.getTime() + 60 * 60 * 1000).toISOString(),
      createdAt: now.toISOString(),
      platforms,
      formats,
      mediaFileId,
    };
    db.prepare(`
      INSERT INTO dev_posts (
        id, user_id, workspace_id, title, caption, status, scheduled_at, created_at,
        platforms_json, formats_json, media_file_id, is_billable
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(
      post.id, DEV_USER_ID, activeWorkspaceId(), post.title, post.caption,
      post.status, post.scheduledAt, post.createdAt, JSON.stringify(platforms),
      JSON.stringify(formats), mediaFileId,
    );
    const automation = readWorkflowAutomation(db);
    const quality = qualityCheckCopy(post.caption, readBrandProfile(db));
    db.prepare(`
      INSERT OR REPLACE INTO dev_post_reviews (
        post_id, workspace_id, review_status, quality_score, quality_flags_json,
        submitted_at, auto_approve_at
      ) VALUES (?, ?, 'pending', ?, ?, ?, ?)
    `).run(
      post.id,
      activeWorkspaceId(),
      quality.score,
      JSON.stringify(quality.flags),
      now.toISOString(),
      automation.autopilotEnabled ? new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString() : null,
    );
    recordWorkflowEvent(db, activeWorkspaceId(), "client_preview_ready", "Content pack is ready for review.", post.id);
    recordSchedule(db, {
      id: randomUUID(),
      workspaceId: activeWorkspaceId(),
      postId: post.id,
      scheduledAt: post.scheduledAt,
      status: post.status,
      createdAt: post.createdAt,
    });
    res.status(201).json({ post, usage: { used: used + 1, limit: packageLimits.posts } });
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/workflow/automation", async (_req, res, next) => {
  try {
    const database = await getDatabase();
    res.json({ settings: readWorkflowAutomation(database) });
  } catch (error) {
    next(error);
  }
});

router.put("/dev-sandbox/workflow/automation", async (req, res, next) => {
  const fields = ["autopilotEnabled", "aishaEnabled", "autoScheduleEnabled"] as const;
  if (fields.some((field) => typeof req.body?.[field] !== "boolean")) {
    res.status(400).json({ error: "Choose an on/off value for each automation setting." });
    return;
  }
  try {
    const database = await getDatabase();
    const workspaceId = activeWorkspaceId();
    const now = new Date().toISOString();
    const autopilot = req.body.autopilotEnabled ? 1 : 0;
    database.prepare(`
      INSERT INTO dev_workspace_automation (
        workspace_id, autopilot_enabled, aisha_enabled, auto_schedule_enabled, updated_at
      ) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(workspace_id) DO UPDATE SET
        autopilot_enabled = excluded.autopilot_enabled,
        aisha_enabled = excluded.aisha_enabled,
        auto_schedule_enabled = excluded.auto_schedule_enabled,
        updated_at = excluded.updated_at
    `).run(
      workspaceId,
      autopilot,
      req.body.aishaEnabled ? 1 : 0,
      req.body.autoScheduleEnabled ? 1 : 0,
      now,
    );
    database.prepare(`
      UPDATE dev_post_reviews SET auto_approve_at = ?
      WHERE workspace_id = ? AND review_status = 'pending'
    `).run(autopilot ? new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString() : null, workspaceId);
    recordWorkflowEvent(database, workspaceId, "automation_updated", "Workspace automation settings changed.");
    res.json({ settings: readWorkflowAutomation(database) });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/workflow/drafts", async (req, res, next) => {
  const idea = typeof req.body?.idea === "string" ? req.body.idea.trim() : "";
  const title = typeof req.body?.title === "string" ? req.body.title.trim().slice(0, 120) : "";
  const captionInput = typeof req.body?.caption === "string" ? req.body.caption.trim().slice(0, 3000) : "";
  const hashtagsInput = typeof req.body?.hashtags === "string" ? req.body.hashtags.trim().slice(0, 500) : "";
  const mediaFileId = typeof req.body?.mediaFileId === "string" ? req.body.mediaFileId : null;
  if (!idea || idea.length > 500) {
    res.status(400).json({ error: "Add a short idea up to 500 characters." });
    return;
  }
  try {
    const database = await getDatabase();
    const workspaceId = activeWorkspaceId();
    if (mediaFileId) {
      const media = database.prepare(
        "SELECT id FROM dev_uploads WHERE id = ? AND workspace_id = ? AND kind = 'post-media' AND mime_type LIKE 'image/%'",
      ).get(mediaFileId, workspaceId) as { id: string } | undefined;
      if (!/^[0-9a-f-]{36}$/i.test(mediaFileId) || !media) {
        res.status(400).json({ error: "The selected preview image is not available in this workspace." });
        return;
      }
    }
    const brand = readBrandProfile(database);
    const product = brand.productsServices.split(/[,\n]/).map((item) => item.trim()).find(Boolean) || "our products and services";
    const location = brand.location || "Kampala";
    const toneLead = brand.tone === "funny"
      ? "A little update for your scroll: "
      : brand.tone === "luxury"
        ? "A thoughtful detail from our collection: "
        : "A useful update from our team: ";
    const pricing = priceLineForIdea(brand.prices, idea);
    const cta = brand.whatsappNumber ? "WhatsApp us to ask about availability." : "Message us to ask about availability.";
    const hashtags = `#${brand.businessName.replace(/[^a-z0-9]/gi, "")} #${location.replace(/[^a-z0-9]/gi, "")} #ShopLocal`;
    const checked = qualityCheckCopy(
      captionInput || `${toneLead}${idea}. ${product} in ${location}.${pricing}\n${cta}\n${brand.businessName}`,
      brand,
    );
    const finalHashtags = hashtagsInput || hashtags;
    const formats = {
      "FB Long": `${checked.copy}\n\n${brand.bio}`,
      "IG Caption + Hashtags": `${checked.copy}\n\n${finalHashtags}`,
      "TikTok Script": `Hook: ${idea}\nShow: ${product} in ${location}.\nCTA: ${cta}${pricing}`,
      "WhatsApp Status": `${idea}. ${product} · ${location}.${pricing} ${cta}`,
      "X Short": `${idea}. ${product} · ${location}.${pricing}`.slice(0, 280),
      Story: `Frame 1: ${idea}\nFrame 2: ${product} · ${location}${pricing}\nFrame 3: ${cta}`,
    };
    const now = new Date();
    const id = randomUUID();
    const scheduledAt = nextEatSlot(now);
    const automation = readWorkflowAutomation(database);
    database.prepare(`
      INSERT INTO dev_posts (
        id, user_id, workspace_id, title, caption, status, scheduled_at, created_at,
        platforms_json, formats_json, media_file_id, is_billable
      ) VALUES (?, ?, ?, ?, ?, 'scheduled', ?, ?, '[]', ?, ?, 0)
    `).run(
      id, DEV_USER_ID, workspaceId, title || idea.slice(0, 120),
      formats["IG Caption + Hashtags"], scheduledAt, now.toISOString(), JSON.stringify(formats), mediaFileId,
    );
    database.prepare(`
      INSERT INTO dev_post_reviews (
        post_id, workspace_id, review_status, quality_score, quality_flags_json,
        submitted_at, auto_approve_at
      ) VALUES (?, ?, 'pending', ?, ?, ?, ?)
    `).run(
      id,
      workspaceId,
      checked.score,
      JSON.stringify(checked.flags),
      now.toISOString(),
      automation.autopilotEnabled ? new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString() : null,
    );
    recordWorkflowEvent(database, workspaceId, "editor_draft_ready", "Editor output saved for preview and approval.", id);
    res.status(201).json({
      post: {
        id, title: title || idea, caption: formats["IG Caption + Hashtags"], formats, status: "scheduled",
        scheduledAt, reviewStatus: "pending", qualityScore: checked.score, qualityFlags: checked.flags,
        mediaFileId, mediaUrl: mediaFileId ? signedDevFileUrl(req, database, mediaFileId) : null,
      },
      publishMode: "local_preview_only",
    });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/workflow/auto-plan", async (req, res, next) => {
  const requestedDays = Number(req.body?.days ?? 7);
  if (!Number.isInteger(requestedDays) || requestedDays !== 7) {
    res.status(400).json({ error: "Auto-Plan currently creates a seven-day plan." });
    return;
  }
  try {
    const database = await getDatabase();
    const workspaceId = activeWorkspaceId();
    const brand = readBrandProfile(database);
    const topics = [
      ["Story", "Share the reason your business started"],
      ["Education", `Explain one useful detail about ${brand.productsServices || "your services"}`],
      ["Funny", "Use a light, respectful moment your audience recognizes"],
      ["Proof", "Show the process or a real product detail; do not invent a testimonial"],
      ["Offer", "Invite people to ask about current availability; do not invent a discount"],
      ["Behind the scenes", "Show one real step in making or delivering the product"],
      ["Question", "Ask customers what they would like to see next"],
    ] as const;
    const hasFreeAiKey = Boolean(process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY);
    const aiStrategy = hasFreeAiKey && req.body?.useAI !== false
      ? await generateContent(
        `Create a concise 7-day content strategy for ${brand.businessName}. Use this brand information only: products/services ${brand.productsServices || "not specified"}, prices ${brand.prices || "not specified"}, tone ${brand.tone}, audience ${brand.targetAudience || "not specified"}, location ${brand.location || "Kampala"}. Focus on varied practical content and avoid invented testimonials, discounts, stock claims, or prices.`,
        { language: "English", includeEmoji: false },
      )
      : null;
    const strategyPlatforms = ["facebook", "instagram", "tiktok", "youtube", "x", "linkedin", "whatsapp"] as const;
    const hookPrefixes = [
      "Here is one detail worth knowing", "A quick look behind the scenes", "What should you check before choosing",
      "A simple way to use", "One question we hear about", "Made with care in", "Which option fits your day",
      "Before you choose", "A closer look at", "Here is how it works", "A practical idea for", "The detail that matters",
      "Meet the team behind", "A small step that makes a difference", "What we are working on",
      "How to get started with", "A useful tip for", "Let us show you", "Your next question about",
      "A customer favorite to explore", "How we prepare", "A fresh look at", "What makes this useful",
      "A behind-the-scenes moment", "One way to make it yours", "A quick guide to", "The story behind",
      "Let us answer this", "What would you choose about", "See the process for",
    ];
    const savedHooks = new Set((database.prepare(
      "SELECT hook FROM dev_workflow_hooks WHERE workspace_id = ?",
    ).all(workspaceId) as Array<{ hook: string }>).map((item) => item.hook));
    const hooks: string[] = [];
    for (let index = 0; index < hookPrefixes.length; index += 1) {
      const hook = `${hookPrefixes[index]} ${brand.productsServices || brand.businessName}`.trim();
      if (!savedHooks.has(hook)) {
        hooks.push(hook);
        database.prepare(`
          INSERT OR IGNORE INTO dev_workflow_hooks (workspace_id, hook, used_at) VALUES (?, ?, ?)
        `).run(workspaceId, hook, new Date().toISOString());
      }
      if (hooks.length === 30) break;
    }
    if (hooks.length < 30) {
      for (let index = 0; hooks.length < 30; index += 1) {
        const hook = `${hookPrefixes[index % hookPrefixes.length]} ${brand.productsServices || brand.businessName} · ${index + 1}`;
        if (savedHooks.has(hook)) continue;
        hooks.push(hook);
        savedHooks.add(hook);
        database.prepare(`
          INSERT OR IGNORE INTO dev_workflow_hooks (workspace_id, hook, used_at) VALUES (?, ?, ?)
        `).run(workspaceId, hook, new Date().toISOString());
      }
    }
    const automation = readWorkflowAutomation(database);
    const now = new Date();
    const createdPosts = topics.map(([category, topic], index) => {
      const slotIndex = index % 3;
      const slots: Array<[number, number]> = [[7, 0], [12, 30], [19, 0]];
      const [hour, minute] = slots[slotIndex];
      const scheduledAt = eatScheduleDate(index + 1, hour, minute);
      const title = `${category} · ${brand.businessName}`;
      const product = brand.productsServices || "our products and services";
      const location = brand.location || "Kampala";
      const toneLead = brand.tone === "funny"
        ? "A little business update for your scroll: "
        : brand.tone === "luxury"
          ? "A thoughtful detail from our studio: "
          : "A useful update from our team: ";
      const aiCopy = aiStrategy?.provider_used !== "local" && aiStrategy
        ? aiStrategy.platforms[strategyPlatforms[index]]
        : "";
      const base = aiCopy
        ? `${aiCopy}\n${product} in ${location}.`
        : `${toneLead}${topic}. ${product} in ${location}.`;
      const pricing = priceLineForIdea(brand.prices, topic);
      const cta = brand.whatsappNumber ? "WhatsApp us to ask about availability." : "Message us to ask about availability.";
      const checked = qualityCheckCopy(`${base}${pricing}\n${cta}\n${brand.businessName}`, brand);
      const formats = {
        "FB Long": `${checked.copy}\n\n${brand.bio}`,
        "IG Caption + Hashtags": `${checked.copy}\n\n#${brand.businessName.replace(/[^a-z0-9]/gi, "")} #${location.replace(/[^a-z0-9]/gi, "")} #ShopLocal`,
        "TikTok Script": `Hook: ${topic}\nShow: ${product} in ${location}.\nCTA: ${cta}\n${pricing}`,
        "WhatsApp Status": `${topic}. ${product} · ${location}.${pricing} ${cta}`,
        "X Short": `${topic}. ${product} · ${location}.${pricing}`.slice(0, 280),
        Story: `Frame 1: ${topic}\nFrame 2: ${product} · ${location}${pricing}\nFrame 3: ${cta}`,
      };
      const id = randomUUID();
      const platforms: string[] = [];
      database.prepare(`
        INSERT INTO dev_posts (
          id, user_id, workspace_id, title, caption, status, scheduled_at, created_at,
          platforms_json, formats_json, media_file_id, is_billable
        ) VALUES (?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, NULL, 0)
      `).run(
        id, DEV_USER_ID, workspaceId, title, formats["IG Caption + Hashtags"], scheduledAt,
        now.toISOString(), JSON.stringify(platforms), JSON.stringify(formats),
      );
      database.prepare(`
        INSERT INTO dev_post_reviews (
          post_id, workspace_id, review_status, quality_score, quality_flags_json,
          submitted_at, auto_approve_at
        ) VALUES (?, ?, 'pending', ?, ?, ?, ?)
      `).run(
        id,
        workspaceId,
        checked.score,
        JSON.stringify(checked.flags),
        now.toISOString(),
        automation.autopilotEnabled ? new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString() : null,
      );
      recordWorkflowEvent(database, workspaceId, "content_plan_created", `${category} scheduled for ${scheduledAt} EAT.`, id);
      return {
        id,
        title,
        category,
        topic,
        caption: formats["IG Caption + Hashtags"],
        scheduledAt,
        status: "scheduled",
        reviewStatus: "pending",
        qualityScore: checked.score,
        qualityFlags: checked.flags,
        platforms,
        formats,
      };
    });
    res.status(201).json({
      posts: createdPosts,
      hooks,
      strategyProvider: aiStrategy?.provider_used ?? "local",
      publishMode: "local_preview_only",
      message: `Seven posts saved to the isolated calendar${aiStrategy?.provider_used && aiStrategy.provider_used !== "local" ? " with free AI assistance" : " using the local Brand Brain template"}. Review each before it is eligible for a local scheduled preview.`,
    });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/workflow/posts/:postId/post-now", async (req, res, next) => {
  if (req.body?.confirmed !== true) {
    res.status(400).json({ error: "Confirm that the device share completed before marking this post posted." });
    return;
  }
  try {
    const database = await getDatabase();
    const workspaceId = activeWorkspaceId();
    const now = new Date().toISOString();
    const result = database.prepare(`
      UPDATE dev_posts SET status = 'posted', posted_at = ?
      WHERE id = ? AND workspace_id = ?
    `).run(now, req.params.postId, workspaceId);
    if (!result.changes) {
      res.status(404).json({ error: "This post was not found in the selected workspace." });
      return;
    }
    database.prepare(`
      UPDATE dev_schedules SET status = 'posted' WHERE post_id = ? AND workspace_id = ?
    `).run(req.params.postId, workspaceId);
    recordWorkflowEvent(
      database,
      workspaceId,
      "device_share_confirmed",
      "The owner completed the device share flow. The social platform result is not independently verified.",
      req.params.postId,
    );
    res.json({
      ok: true,
      status: "posted",
      postedAt: now,
      publishMode: "device_share_confirmed",
      message: "Marked posted after device sharing. Confirm publication in the social app; this preview cannot verify the platform.",
    });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/workflow/posts/:postId/results", async (req, res, next) => {
  const fields = ["views", "likes", "comments", "orders", "ugx"] as const;
  const values = Object.fromEntries(fields.map((field) => [field, req.body?.[field]])) as Record<typeof fields[number], unknown>;
  if (fields.some((field) => !Number.isSafeInteger(values[field]) || Number(values[field]) < 0 || Number(values[field]) > 1_000_000_000)) {
    res.status(400).json({ error: "Enter whole, non-negative results for each field." });
    return;
  }
  try {
    const database = await getDatabase();
    const workspaceId = activeWorkspaceId();
    const post = database.prepare(
      "SELECT id FROM dev_posts WHERE id = ? AND workspace_id = ?",
    ).get(req.params.postId, workspaceId) as { id: string } | undefined;
    if (!post) {
      res.status(404).json({ error: "This post was not found in the selected workspace." });
      return;
    }
    const recordedAt = new Date().toISOString();
    database.prepare(`
      INSERT INTO dev_post_analytics (post_id, workspace_id, views, likes, comments, orders, ugx, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(post_id) DO UPDATE SET
        views=excluded.views, likes=excluded.likes, comments=excluded.comments,
        orders=excluded.orders, ugx=excluded.ugx, recorded_at=excluded.recorded_at
    `).run(
      req.params.postId, workspaceId, Number(values.views), Number(values.likes),
      Number(values.comments), Number(values.orders), Number(values.ugx), recordedAt,
    );
    recordWorkflowEvent(database, workspaceId, "post_results_saved", "Owner recorded post performance results.", req.params.postId);
    res.json({
      result: {
        postId: req.params.postId,
        views: Number(values.views),
        likes: Number(values.likes),
        comments: Number(values.comments),
        orders: Number(values.orders),
        ugx: Number(values.ugx),
        recordedAt,
      },
    });
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/workflow/analytics", async (_req, res, next) => {
  try {
    const database = await getDatabase();
    const workspaceId = activeWorkspaceId();
    const totals = database.prepare(`
      SELECT COUNT(*) AS postsWithResults, COALESCE(SUM(views), 0) AS views,
        COALESCE(SUM(likes), 0) AS likes, COALESCE(SUM(comments), 0) AS comments,
        COALESCE(SUM(orders), 0) AS orders, COALESCE(SUM(ugx), 0) AS ugx
      FROM dev_post_analytics WHERE workspace_id = ?
    `).get(workspaceId) as Record<string, number>;
    const dayStart = (() => {
      const now = new Date();
      const kampala = new Date(now.getTime() + 3 * 60 * 60 * 1000);
      return new Date(Date.UTC(kampala.getUTCFullYear(), kampala.getUTCMonth(), kampala.getUTCDate(), -3)).toISOString();
    })();
    const todayRevenue = database.prepare(`
      SELECT COALESCE(SUM(ugx), 0) AS value FROM dev_post_analytics
      WHERE workspace_id = ? AND recorded_at >= ?
    `).get(workspaceId, dayStart) as { value: number };
    const published = database.prepare(`
      SELECT COUNT(*) AS value FROM dev_posts
      WHERE workspace_id = ? AND status = 'posted'
    `).get(workspaceId) as { value: number };
    const results = database.prepare(`
      SELECT a.post_id AS postId, p.title, p.caption, p.posted_at AS postedAt,
        a.views, a.likes, a.comments, a.orders, a.ugx, a.recorded_at AS recordedAt
      FROM dev_post_analytics a JOIN dev_posts p ON p.id = a.post_id
      WHERE a.workspace_id = ? ORDER BY a.recorded_at DESC LIMIT 100
    `).all(workspaceId);
    res.json({
      hasResults: Number(totals.postsWithResults) > 0,
      totals: Object.fromEntries(Object.entries(totals).map(([key, value]) => [key, Number(value)])),
      todayRevenue: Number(todayRevenue.value),
      publishedPosts: Number(published.value),
      results,
    });
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/workflow/posts", async (req, res, next) => {
  try {
    const database = await getDatabase();
    processDueAutopilotApprovals(database);
    const posts = database.prepare(`
      SELECT p.id, p.title, p.caption, p.status, p.scheduled_at AS scheduledAt,
        p.created_at AS createdAt, p.platforms_json AS platformsJson,
        p.formats_json AS formatsJson, p.media_file_id AS mediaFileId,
        COALESCE(r.review_status, 'pending') AS reviewStatus,
        COALESCE(r.quality_score, 100) AS qualityScore,
        COALESCE(r.quality_flags_json, '[]') AS qualityFlagsJson,
        COALESCE(r.change_request, '') AS changeRequest
      FROM dev_posts p LEFT JOIN dev_post_reviews r ON r.post_id = p.id
      WHERE p.user_id = ? AND p.workspace_id = ?
      ORDER BY p.scheduled_at ASC
    `).all(DEV_USER_ID, activeWorkspaceId()) as Array<Record<string, unknown>>;
    res.json({
      posts: posts.map((post) => ({
        id: String(post.id),
        title: String(post.title),
        caption: String(post.caption),
        status: String(post.status),
        scheduledAt: String(post.scheduledAt),
        createdAt: String(post.createdAt),
        platforms: JSON.parse(String(post.platformsJson || "[]")) as string[],
        formats: JSON.parse(String(post.formatsJson || "{}")) as Record<string, string>,
        mediaFileId: post.mediaFileId ? String(post.mediaFileId) : null,
        mediaUrl: post.mediaFileId ? signedDevFileUrl(req, database, String(post.mediaFileId)) : null,
        reviewStatus: String(post.reviewStatus),
        qualityScore: Number(post.qualityScore),
        qualityFlags: JSON.parse(String(post.qualityFlagsJson || "[]")) as string[],
        changeRequest: String(post.changeRequest || ""),
      })),
      settings: readWorkflowAutomation(database),
      timeZone: "Africa/Kampala",
      publishMode: "local_preview_only",
    });
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/workflow/calendar", async (_req, res, next) => {
  try {
    const database = await getDatabase();
    processDueAutopilotApprovals(database);
    const posts = database.prepare(`
      SELECT p.id, p.title, p.caption, p.status, p.scheduled_at AS scheduledAt,
        COALESCE(r.review_status, 'pending') AS reviewStatus
      FROM dev_posts p LEFT JOIN dev_post_reviews r ON r.post_id = p.id
      WHERE p.user_id = ? AND p.workspace_id = ?
      ORDER BY p.scheduled_at ASC
    `).all(DEV_USER_ID, activeWorkspaceId());
    res.json({ posts, timeZone: "Africa/Kampala", slots: ["07:00", "12:30", "19:00"] });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/workflow/posts/:postId/review", async (req, res, next) => {
  const decision = req.body?.decision;
  const changeRequest = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 500) : "";
  if (!["approved", "rejected", "changes_requested"].includes(decision)) {
    res.status(400).json({ error: "Choose approve, reject, or request changes." });
    return;
  }
  if (decision === "changes_requested" && changeRequest.length < 3) {
    res.status(400).json({ error: "Add a short note describing the requested change." });
    return;
  }
  try {
    const database = await getDatabase();
    const workspaceId = activeWorkspaceId();
    const post = database.prepare(
      "SELECT id, scheduled_at AS scheduledAt FROM dev_posts WHERE id = ? AND workspace_id = ?",
    ).get(req.params.postId, workspaceId) as { id: string; scheduledAt: string } | undefined;
    if (!post) {
      res.status(404).json({ error: "This post was not found in the selected development workspace." });
      return;
    }
    const now = new Date().toISOString();
    database.prepare(`
      INSERT INTO dev_post_reviews (
        post_id, workspace_id, review_status, change_request, submitted_at, reviewed_at, auto_approve_at
      ) VALUES (?, ?, ?, ?, ?, ?, NULL)
      ON CONFLICT(post_id) DO UPDATE SET
        review_status = excluded.review_status,
        change_request = excluded.change_request,
        reviewed_at = excluded.reviewed_at,
        auto_approve_at = NULL
    `).run(req.params.postId, workspaceId, decision, changeRequest, now, now);
    if (decision === "approved" && readWorkflowAutomation(database).autoScheduleEnabled) {
      const currentDate = new Date(post.scheduledAt);
      const chosen = Number.isFinite(currentDate.getTime()) && currentDate.getTime() > Date.now()
        ? post.scheduledAt
        : nextEatSlot();
      database.prepare("UPDATE dev_posts SET scheduled_at = ? WHERE id = ? AND workspace_id = ?")
        .run(chosen, req.params.postId, workspaceId);
    }
    recordWorkflowEvent(database, workspaceId, `post_${decision}`, changeRequest || "Client review decision saved.", req.params.postId);
    res.json({ ok: true, reviewStatus: decision, scheduledAt: post.scheduledAt, publishMode: "local_preview_only" });
  } catch (error) {
    next(error);
  }
});

export default router;
