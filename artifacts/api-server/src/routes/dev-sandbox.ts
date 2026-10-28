import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";
import { Router, type IRouter, type RequestHandler } from "express";
import type { DatabaseSync } from "node:sqlite";

const router: IRouter = Router();
const DEV_USER_ID = "dev-user-1";
const DEV_ADMIN_ID = "dev-admin-1";
const DEV_WORKSPACE_ID = "dev-workspace-1";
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
let databasePromise: Promise<DatabaseSync> | undefined;
const uploadsPath = resolve(dirname(databasePath), "uploads");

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
    CREATE TABLE IF NOT EXISTS dev_brand_profiles (
      workspace_id TEXT PRIMARY KEY REFERENCES dev_workspaces(id),
      business_name TEXT NOT NULL DEFAULT 'My Business',
      logo_file_id TEXT,
      primary_color TEXT NOT NULL DEFAULT '#0F766E',
      secondary_color TEXT NOT NULL DEFAULT '#E86A2C',
      bio TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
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
    INSERT OR IGNORE INTO dev_users (id, email)
      VALUES ('dev-user-1', 'dev-user-1@localhost');
    INSERT OR IGNORE INTO dev_workspaces (id, user_id, name)
      VALUES ('dev-workspace-1', 'dev-user-1', 'My Business');
  `);
    mkdirSync(uploadsPath, { recursive: true });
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
    database.prepare(`
      INSERT OR IGNORE INTO dev_brand_profiles (workspace_id, business_name, updated_at)
      VALUES (?, 'My Business', ?)
    `).run(DEV_WORKSPACE_ID, new Date().toISOString());
    database.prepare(`
      INSERT OR IGNORE INTO dev_subscriptions (workspace_id, status)
      VALUES (?, 'inactive')
    `).run(DEV_WORKSPACE_ID);
    return database;
  })();
  return databasePromise;
}

const requireDevSandbox: RequestHandler = (req, res, next) => {
  if (!isDevSandboxEnabled()) {
    res.sendStatus(404);
    return;
  }
  const path = req.path;
  const isAdminPath = path.startsWith("/dev-sandbox/admin/") || path.startsWith("/admin/");
  const isFilePath = path.startsWith("/dev-sandbox/files/") || path.startsWith("/files/");
  const headerSession = req.get("x-acs-dev-session");
  const headerAdmin = req.get("x-acs-dev-admin");
  const querySession = typeof req.query.session === "string" ? req.query.session : "";
  const authorized = isAdminPath
    ? headerAdmin === DEV_ADMIN_ID
    : isFilePath
      ? headerSession === DEV_USER_ID || headerAdmin === DEV_ADMIN_ID ||
        querySession === DEV_USER_ID || querySession === DEV_ADMIN_ID
      : headerSession === DEV_USER_ID;
  if (!authorized) {
    res.status(401).json({ error: "Development session required." });
    return;
  }
  next();
};

router.use("/dev-sandbox", requireDevSandbox);

function readSubscription(database: DatabaseSync) {
  return database.prepare(`
    SELECT plan, billing_type AS billingType, status, amount, reference, renewal_at AS renewalAt
    FROM dev_subscriptions WHERE workspace_id = ?
  `).get(DEV_WORKSPACE_ID) as {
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
  return subscription.status === "active" && subscription.plan
    ? PLAN_LIMITS[subscription.plan]
    : { posts: 0, platforms: 0, monthly: 0, yearly: 0, lifetime: 0 };
}

function readAccounts(database: DatabaseSync) {
  return database.prepare(`
    SELECT platform, status, followers
    FROM dev_platform_accounts
    WHERE workspace_id = ?
    ORDER BY connected_at ASC
  `).all(DEV_WORKSPACE_ID) as Array<{
    platform: string;
    status: "connected" | "needs_reconnect";
    followers: number;
  }>;
}

function readBrandProfile(database: DatabaseSync) {
  const brand = database.prepare(`
    SELECT business_name AS businessName, logo_file_id AS logoFileId,
      primary_color AS primaryColor, secondary_color AS secondaryColor,
      bio, phone, location, products_services AS productsServices, prices,
      tone, target_audience AS targetAudience, updated_at AS updatedAt
    FROM dev_brand_profiles WHERE workspace_id = ?
  `).get(DEV_WORKSPACE_ID) as {
    businessName: string;
    logoFileId: string | null;
    primaryColor: string;
    secondaryColor: string;
    bio: string;
    phone: string;
    location: string;
    productsServices: string;
    prices: string;
    tone: string;
    targetAudience: string;
    updatedAt: string;
  };
  return {
    ...brand,
    logoUrl: brand.logoFileId
      ? `/api/dev-sandbox/files/${encodeURIComponent(brand.logoFileId)}?session=${DEV_USER_ID}`
      : "",
  };
}

function readDashboardPayload(database: DatabaseSync) {
  const subscription = readSubscription(database);
  const limits = currentPackageLimits(database);
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const usageRow = database.prepare(`
    SELECT COUNT(*) AS value FROM dev_posts
    WHERE user_id = ? AND workspace_id = ? AND is_billable = 1 AND created_at >= ?
  `).get(DEV_USER_ID, DEV_WORKSPACE_ID, monthStart.toISOString()) as { value: number };
  const count = (status: string) => {
    const row = database.prepare(
      "SELECT COUNT(*) AS value FROM dev_posts WHERE user_id = ? AND workspace_id = ? AND status = ?",
    ).get(DEV_USER_ID, DEV_WORKSPACE_ID, status) as { value: number };
    return Number(row.value);
  };
  const accountRows = readAccounts(database);
  const rawPosts = database.prepare(`
    SELECT id, title, caption, status, scheduled_at AS scheduledAt, created_at AS createdAt,
      platforms_json AS platformsJson, formats_json AS formatsJson, media_file_id AS mediaFileId
    FROM dev_posts
    WHERE user_id = ? AND workspace_id = ?
    ORDER BY created_at DESC
    LIMIT 20
  `).all(DEV_USER_ID, DEV_WORKSPACE_ID) as Array<{
    id: string;
    title: string;
    caption: string;
    status: string;
    scheduledAt: string;
    createdAt: string;
    platformsJson: string;
    formatsJson: string;
    mediaFileId: string | null;
  }>;
  return {
    userId: DEV_USER_ID,
    workspaceId: DEV_WORKSPACE_ID,
    workspaceName: "My Business",
    subscription,
    usage: { used: Number(usageRow.value), limit: limits.posts },
    platforms: {
      connected: accountRows.filter((account) => account.status === "connected").length,
      limit: limits.platforms,
      accounts: accountRows,
    },
    summary: {
      drafts: count("draft"),
      needsReview: 0,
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
    })),
  };
}

router.get("/dev-sandbox/dashboard", async (_req, res, next) => {
  try {
  const db = await getDatabase();
  res.json(readDashboardPayload(db));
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

router.put("/dev-sandbox/brand", async (req, res, next) => {
  const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
  const text = (key: string, limit: number) =>
    typeof body[key] === "string" ? body[key].trim().slice(0, limit) : "";
  const tone = text("tone", 24);
  const logoUrl = text("logoUrl", 500);
  const logoMatch = logoUrl.match(/\/files\/([0-9a-f-]{36})(?:\?|$)/i);
  const logoFileId = text("logoFileId", 64) || logoMatch?.[1] || null;
  if (!["funny", "professional", "luxury"].includes(tone)) {
    res.status(400).json({ error: "Choose Funny, Professional, or Luxury tone." });
    return;
  }
  try {
    const db = await getDatabase();
    if (logoFileId) {
      const logo = db.prepare(
        "SELECT id FROM dev_uploads WHERE id = ? AND workspace_id = ? AND kind = 'logo'",
      ).get(logoFileId, DEV_WORKSPACE_ID);
      if (!logo) {
        res.status(400).json({ error: "Upload a logo from this workspace first." });
        return;
      }
    }
    db.prepare(`
      UPDATE dev_brand_profiles SET business_name = ?, logo_file_id = ?,
        primary_color = ?, secondary_color = ?, bio = ?, phone = ?, location = ?,
        products_services = ?, prices = ?, tone = ?, target_audience = ?, updated_at = ?
      WHERE workspace_id = ?
    `).run(
      text("businessName", 120) || "My Business",
      logoFileId,
      /^#[0-9a-f]{6}$/i.test(text("primaryColor", 7)) ? text("primaryColor", 7) : "#0F766E",
      /^#[0-9a-f]{6}$/i.test(text("secondaryColor", 7)) ? text("secondaryColor", 7) : "#E86A2C",
      text("bio", 1000),
      text("phone", 50),
      text("location", 160),
      text("productsServices", 1000),
      text("prices", 500),
      tone,
      text("targetAudience", 300),
      new Date().toISOString(),
      DEV_WORKSPACE_ID,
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
    `).run(account.id, DEV_WORKSPACE_ID, platform, account.status, account.followers, new Date().toISOString());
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
      DEV_WORKSPACE_ID,
      kind,
      storedName,
      mimeType,
      basename(decodeURIComponent(req.get("x-file-name") || "image")),
      new Date().toISOString(),
    );
    const session = kind === "payment-proof" ? DEV_ADMIN_ID : DEV_USER_ID;
    res.status(201).json({
      fileId: id,
      kind,
      mimeType,
      path: `/api/dev-sandbox/files/${encodeURIComponent(id)}?session=${session}`,
    });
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
    `).get(fileId, DEV_WORKSPACE_ID) as { storedName: string; mimeType: string } | undefined;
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
    const amount = PLAN_LIMITS[plan][billingType];
    db.prepare(`
      INSERT INTO dev_subscriptions (workspace_id, plan, billing_type, status, amount, reference, selected_at, renewal_at)
      VALUES (?, ?, ?, 'pending', ?, ?, ?, NULL)
      ON CONFLICT(workspace_id) DO UPDATE SET
        plan = excluded.plan, billing_type = excluded.billing_type,
        status = 'pending', amount = excluded.amount, reference = excluded.reference,
        selected_at = excluded.selected_at, renewal_at = NULL
    `).run(DEV_WORKSPACE_ID, plan, billingType, amount, reference, new Date().toISOString());
    res.json({ subscription: readSubscription(db), amount, reference });
  } catch (error) {
    next(error);
  }
});

router.post("/dev-sandbox/payments/proof", async (req, res, next) => {
  const fileId = typeof req.body?.fileId === "string" ? req.body.fileId : "";
  const payHalf = req.body?.payHalf === true;
  try {
    const db = await getDatabase();
    const subscription = readSubscription(db);
    if (subscription.status !== "pending" || !subscription.plan || !subscription.billingType || !subscription.reference) {
      res.status(409).json({ error: "Select a package before submitting payment proof." });
      return;
    }
    const proof = db.prepare(`
      SELECT id FROM dev_uploads WHERE id = ? AND workspace_id = ? AND kind = 'payment-proof'
    `).get(fileId, DEV_WORKSPACE_ID);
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
        reference, proof_file_id, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `).run(
      paymentId, DEV_WORKSPACE_ID, subscription.plan, subscription.billingType,
      amount, fullAmount, fullAmount - amount, subscription.reference, fileId, new Date().toISOString(),
    );
    res.status(201).json({ paymentId, status: "pending", amount, balance: fullAmount - amount });
  } catch (error) {
    next(error);
  }
});

router.get("/dev-sandbox/admin/payments", async (_req, res, next) => {
  try {
    const db = await getDatabase();
    const payments = db.prepare(`
      SELECT id, 'My Business' AS client, plan, billing_type AS billingType,
        amount, full_amount AS fullAmount, balance, reference,
        proof_file_id AS proofFileId, status, rejection_reason AS rejectionReason,
        created_at AS createdAt
      FROM dev_payments ORDER BY created_at DESC
    `).all() as Array<{
      id: string;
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
      createdAt: string;
    }>;
    res.json({
      payments: payments.map((payment) => ({
        ...payment,
        proofUrl: `/api/dev-sandbox/files/${encodeURIComponent(payment.proofFileId)}?session=${DEV_ADMIN_ID}`,
      })),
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
    `).get(req.params.paymentId, DEV_WORKSPACE_ID) as {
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
      `).run(payment.fullAmount, renewalAt.toISOString(), DEV_WORKSPACE_ID);
    } else {
      db.prepare(`
        UPDATE dev_subscriptions SET status = 'rejected', renewal_at = NULL
        WHERE workspace_id = ?
      `).run(DEV_WORKSPACE_ID);
    }
    res.json({ ok: true, status: paymentStatus });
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
    `).get(DEV_WORKSPACE_ID, monthStart.toISOString()) as { value: number };
    const used = Number(usedRow.value);
    if (used >= packageLimits.posts) {
      const nextPlan = subscription.plan === "silver" ? "Gold" : "Platinum";
      res.status(409).json({ error: `${subscription.plan[0].toUpperCase()}${subscription.plan.slice(1)} limit reached. Upgrade to ${nextPlan} to continue` });
      return;
    }
    if (mediaFileId) {
      const media = db.prepare(`
        SELECT id FROM dev_uploads WHERE id = ? AND workspace_id = ? AND kind = 'post-media'
      `).get(mediaFileId, DEV_WORKSPACE_ID);
      if (!media) {
        res.status(400).json({ error: "Upload the image to this workspace first." });
        return;
      }
    }
    const brand = db.prepare(`
      SELECT business_name AS businessName, bio, location,
        products_services AS productsServices, prices, tone, target_audience AS targetAudience
      FROM dev_brand_profiles WHERE workspace_id = ?
    `).get(DEV_WORKSPACE_ID) as {
      businessName: string;
      bio: string;
      location: string;
      productsServices: string;
      prices: string;
      tone: "funny" | "professional" | "luxury";
      targetAudience: string;
    };
    const toneLead = brand.tone === "funny"
      ? "Good news, your scroll break has a purpose: "
      : brand.tone === "luxury"
        ? "A considered choice for those who value quality: "
        : "Made for your everyday needs: ";
    const product = brand.productsServices || "our products and services";
    const place = brand.location || "your area";
    const priceLine = brand.prices ? ` Prices: ${brand.prices}.` : "";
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
      post.id, DEV_USER_ID, DEV_WORKSPACE_ID, post.title, post.caption,
      post.status, post.scheduledAt, post.createdAt, JSON.stringify(platforms),
      JSON.stringify(formats), mediaFileId,
    );
    res.status(201).json({ post, usage: { used: used + 1, limit: packageLimits.posts } });
  } catch (error) {
    next(error);
  }
});

export default router;
