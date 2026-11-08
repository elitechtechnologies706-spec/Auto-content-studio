import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";

const sandboxDir = mkdtempSync(join(tmpdir(), "acs-admin-v2-"));
const databasePath = join(sandboxDir, "admin-v2.sqlite");
process.env.NODE_ENV = "development";
process.env.ACS_DEV_SANDBOX_ENABLED = "true";
process.env.ACS_DEV_SANDBOX_PATH = databasePath;
delete process.env.NETLIFY;

const [{ default: devSandboxRouter }, { DatabaseSync }] = await Promise.all([
  import("../src/routes/dev-sandbox.ts"),
  import("node:sqlite"),
]);
const app = express();
app.use(express.json());
app.use("/api", devSandboxRouter);
let server;
let baseUrl;

before(async () => {
  server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  await fetch(`${baseUrl}/dev-sandbox/admin/overview`, {
    headers: { "x-acs-dev-admin": "dev-admin-1" },
  });
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  rmSync(sandboxDir, { recursive: true, force: true });
});

function getDatabase() {
  return new DatabaseSync(databasePath);
}

async function request(path, { method = "GET", body, headers: extraHeaders = {} } = {}) {
  const headers = { ...extraHeaders };
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { response, data: await response.json().catch(() => ({})) };
}

function seedRenewalAndPostedDate(postedDaysAgo = 3) {
  const db = getDatabase();
  const now = new Date();
  const renewalAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
  const postedAt = new Date(now.getTime() - postedDaysAgo * 86_400_000).toISOString();
  db.prepare(`
    UPDATE dev_subscriptions
    SET plan = 'gold', billing_type = 'yearly', status = 'active', amount = 7000000, renewal_at = ?
    WHERE workspace_id = 'dev-workspace-1'
  `).run(renewalAt);
  db.prepare(`
    UPDATE dev_business_admin SET status = 'active' WHERE workspace_id = 'dev-workspace-1'
  `).run();
  db.prepare(`
    INSERT INTO dev_posts (id, user_id, workspace_id, title, caption, status, scheduled_at, created_at, is_billable)
    VALUES ('admin-health-post', 'dev-user-1', 'dev-workspace-1', 'Health test', 'A local test post', 'posted', ?, ?, 1)
    ON CONFLICT(id) DO UPDATE SET created_at = excluded.created_at, status = 'posted'
  `).run(postedAt, postedAt);
  db.close();
}

test("MRR, renewal forecast, and health are calculated from local subscription and published-post data", async () => {
  seedRenewalAndPostedDate(3);
  const { response, data } = await request("/dev-sandbox/admin/overview");
  assert.equal(response.status, 200);
  assert.equal(data.summary.totalBusinesses, 2);
  assert.equal(data.summary.mrr, 583333);
  assert.equal(data.summary.nextMonthForecast, 7000000);
  const myBusiness = data.businesses.find((business) => business.id === "dev-workspace-1");
  assert.equal(myBusiness.health, "green");
  assert.ok(myBusiness.lastPostAt);
});

test("admin payment review stays linked to the business that submitted it", async () => {
  const db = getDatabase();
  db.prepare(`
    INSERT INTO dev_payments (
      id, workspace_id, plan, billing_type, amount, full_amount, balance,
      reference, proof_file_id, status, payment_method, reconciliation_status, created_at
    ) VALUES ('print-garage-review', 'dev-workspace-print-garage', 'gold', 'yearly',
      7000000, 7000000, 0, 'MB-GOLD-PRINT-001', 'local-proof', 'pending',
      'mtn_momo', 'needs_review', ?)
  `).run(new Date().toISOString());
  db.close();

  const list = await request("/dev-sandbox/admin/payments");
  const payment = list.data.payments.find((item) => item.id === "print-garage-review");
  assert.equal(payment.workspaceId, "dev-workspace-print-garage");
  assert.match(payment.proofUrl, /workspace=dev-workspace-print-garage/);
  const review = await request("/dev-sandbox/admin/payments/print-garage-review/review", {
    method: "POST",
    headers: { "x-acs-dev-workspace": "dev-workspace-print-garage" },
    body: { action: "approve" },
  });
  assert.equal(review.response.status, 200);
  const verify = getDatabase();
  const subscription = verify.prepare(
    "SELECT status FROM dev_subscriptions WHERE workspace_id = 'dev-workspace-print-garage'",
  ).get();
  verify.close();
  assert.equal(subscription.status, "active");
});

test("health changes to yellow and red when the latest published post ages", async () => {
  const db = getDatabase();
  const postedAt = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
  db.prepare("UPDATE dev_posts SET created_at = ? WHERE id = 'admin-health-post'").run(postedAt(10));
  db.close();
  let result = await request("/dev-sandbox/admin/businesses");
  const myBusiness = result.data.businesses.find((business) => business.id === "dev-workspace-1");
  assert.equal(myBusiness.health, "yellow");
  const next = getDatabase();
  next.prepare("UPDATE dev_posts SET created_at = ? WHERE id = 'admin-health-post'").run(postedAt(16));
  next.close();
  result = await request("/dev-sandbox/admin/businesses");
  assert.equal(result.data.businesses.find((business) => business.id === "dev-workspace-1").health, "red");
});

test("bulk pause changes the business state and blocks creation limits in the sandbox", async () => {
  const { response, data } = await request("/dev-sandbox/admin/businesses/bulk", {
    method: "POST",
    body: { ids: ["dev-workspace-1"], action: "pause" },
  });
  assert.equal(response.status, 200);
  assert.equal(data.updated, 1);
  const dashboard = await request("/dev-sandbox/dashboard");
  assert.equal(dashboard.response.status, 200);
  assert.equal(dashboard.data.businessStatus, "paused");
  assert.equal(dashboard.data.usage.limit, 0);
});

test("impersonation returns only the local dashboard route and does not change the dev identity", async () => {
  const { response, data } = await request("/dev-sandbox/admin/businesses/dev-workspace-1", {
    method: "PATCH",
    body: { action: "impersonate" },
  });
  assert.equal(response.status, 200);
  assert.equal(data.redirect, "/dashboard?impersonating=dev-workspace-1");
  assert.match(data.message, /No identity was changed/);
});

test("enabled expiry automation pauses locally and queues an unsent preview", async () => {
  const db = getDatabase();
  db.prepare(`
    UPDATE dev_subscriptions SET status = 'active', renewal_at = ?, billing_type = 'monthly'
    WHERE workspace_id = 'dev-workspace-1'
  `).run(new Date(Date.now() - 60_000).toISOString());
  db.prepare("UPDATE dev_business_admin SET status = 'active' WHERE workspace_id = 'dev-workspace-1'").run();
  db.close();
  const saved = await request("/dev-sandbox/admin/automation", {
    method: "PUT",
    body: { reminder7d: false, reminder1d: false, pauseOnExpiry: true, paymentSuccess: false },
  });
  assert.equal(saved.response.status, 200);
  const result = await request("/dev-sandbox/admin/automation/queue", {
    method: "POST",
    body: { action: "process_due" },
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.data.queued, 1);
  assert.match(result.data.message, /1 workspace\(s\) paused/);
  const dashboard = await request("/dev-sandbox/dashboard");
  assert.equal(dashboard.data.businessStatus, "paused");
});

test("local sandbox user and admin endpoints work without login or session headers", async () => {
  const user = await request("/dev-sandbox/dashboard");
  const admin = await request("/dev-sandbox/admin/overview");
  assert.equal(user.response.status, 200);
  assert.equal(user.data.workspaceName, "My Business");
  assert.equal(admin.response.status, 200);
  assert.equal(admin.data.summary.totalBusinesses, 2);
});

test("isolated sandbox endpoints remain unavailable outside local DEV mode", async () => {
  process.env.NETLIFY = "true";
  try {
    const { response } = await request("/dev-sandbox/dashboard");
    assert.equal(response.status, 404);
  } finally {
    delete process.env.NETLIFY;
  }
});
