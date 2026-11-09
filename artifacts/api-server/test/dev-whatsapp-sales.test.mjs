import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";

const sandboxDir = mkdtempSync(join(tmpdir(), "acs-whatsapp-sales-"));
const databasePath = join(sandboxDir, "whatsapp.sqlite");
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
  await fetch(`${baseUrl}/dev-sandbox/dashboard`, {
    headers: { "x-acs-dev-session": "dev-user-1" },
  });
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  rmSync(sandboxDir, { recursive: true, force: true });
});

function getDatabase() {
  return new DatabaseSync(databasePath);
}

async function request(path, { method = "GET", body, headers = {}, redirect } = {}) {
  const requestHeaders = { ...headers };
  if (body !== undefined && !Buffer.isBuffer(body)) requestHeaders["content-type"] = "application/json";
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: requestHeaders,
    ...(body !== undefined ? { body: Buffer.isBuffer(body) ? body : JSON.stringify(body) } : {}),
    ...(redirect ? { redirect } : {}),
  });
  const data = response.status === 204 || response.status === 302
    ? null
    : await response.json().catch(() => null);
  return { response, data };
}

test("Print Garage is a separate seeded workspace and workspace-scoped billing stays isolated", async () => {
  const list = await request("/dev-sandbox/workspaces");
  assert.equal(list.response.status, 200);
  assert.deepEqual(list.data.workspaces.map((workspace) => workspace.name).sort(), ["My Business", "Print Garage"]);

  const printHeaders = { "x-acs-dev-workspace": "dev-workspace-print-garage" };
  const printBrand = await request("/dev-sandbox/brand", { headers: printHeaders });
  assert.equal(printBrand.response.status, 200);
  assert.equal(printBrand.data.brand.businessName, "Print Garage / Brimas Media");
  assert.equal(printBrand.data.brand.whatsappNumber, "256781155288");
  assert.match(printBrand.data.brand.bio, /Nice & Clean/);
  assert.match(printBrand.data.brand.prices, /Business Card — UGX 25,000/);

  const printProducts = await request("/dev-sandbox/whatsapp/products", { headers: printHeaders });
  assert.equal(printProducts.response.status, 200);
  assert.equal(printProducts.data.products.length, 6);
  assert.ok(printProducts.data.products.every((product) => !product.imageFileId && !product.orderEnabled));

  const selected = await request("/dev-sandbox/billing/select", {
    method: "POST",
    headers: printHeaders,
    body: { plan: "gold", billingType: "yearly" },
  });
  assert.equal(selected.response.status, 200);
  const printDashboard = await request("/dev-sandbox/dashboard", { headers: printHeaders });
  assert.equal(printDashboard.data.workspaceName, "Print Garage");
  assert.equal(printDashboard.data.subscription.plan, "gold");
  assert.equal(printDashboard.data.subscription.billingType, "yearly");

  const defaultDashboard = await request("/dev-sandbox/dashboard");
  assert.equal(defaultDashboard.data.workspaceName, "My Business");
  assert.notEqual(defaultDashboard.data.subscription.plan, "gold");
  const invalid = await request("/dev-sandbox/dashboard", {
    headers: { "x-acs-dev-workspace": "not-a-workspace" },
  });
  assert.equal(invalid.response.status, 404);
});

test("template and price library is workspace-scoped and saves the selected service formats", async () => {
  const printHeaders = { "x-acs-dev-workspace": "dev-workspace-print-garage" };
  const printLibrary = await request("/dev-sandbox/templates", { headers: printHeaders });
  assert.equal(printLibrary.response.status, 200);
  assert.equal(printLibrary.data.templates.length, 6);
  const banner = printLibrary.data.templates.find((template) => template.name === "Banner");
  assert.equal(banner.price, "UGX 17,700/m");
  assert.match(banner.hashtags, /#PrintGarage/);
  assert.match(banner.hashtags, /#PrintingKampala/);

  const preview = await request(`/dev-sandbox/templates/${banner.id}/preview`, {
    method: "POST",
    headers: printHeaders,
    body: { idea: "Show our banner printing service" },
  });
  assert.equal(preview.response.status, 200);
  assert.match(preview.data.formats.Feed, /UGX 17,700\/m/);
  assert.match(preview.data.formats.Story, /Print Garage \/ Brimas Media/);
  assert.match(preview.data.formats.Reel, /#KampalaPrints/);
  assert.doesNotMatch(JSON.stringify(preview.data.formats), /256781155288/);

  const db = getDatabase();
  db.prepare("UPDATE dev_subscriptions SET status = 'active' WHERE workspace_id = 'dev-workspace-print-garage'").run();
  db.prepare(`
    INSERT OR REPLACE INTO dev_platform_accounts (id, workspace_id, platform, status, followers, connected_at)
    VALUES ('template-test-account', 'dev-workspace-print-garage', 'facebook', 'connected', 0, ?)
  `).run(new Date().toISOString());
  db.close();
  const saved = await request("/dev-sandbox/posts", {
    method: "POST",
    headers: printHeaders,
    body: {
      title: "Banner print",
      idea: "Show our banner printing service",
      platforms: ["facebook"],
      templateId: banner.id,
    },
  });
  assert.equal(saved.response.status, 201);
  assert.match(saved.data.post.formats.Feed, /UGX 17,700\/m/);
  assert.match(saved.data.post.formats.WhatsApp, /Payment is required before work begins/);
  const persisted = await request("/dev-sandbox/dashboard", { headers: printHeaders });
  assert.ok(persisted.data.posts.some((post) => post.id === saved.data.post.id));
  const scheduleDb = getDatabase();
  const schedule = scheduleDb.prepare("SELECT post_id AS postId, status FROM dev_schedules WHERE post_id = ?").get(saved.data.post.id);
  scheduleDb.close();
  assert.equal(schedule.postId, saved.data.post.id);
  assert.equal(schedule.status, "scheduled");

  const myBusiness = await request("/dev-sandbox/templates");
  assert.equal(myBusiness.response.status, 200);
  assert.deepEqual(myBusiness.data.templates, []);
  const missing = await request(`/dev-sandbox/templates/${banner.id}/preview`, { method: "POST" });
  assert.equal(missing.response.status, 404);
});

test("DEV workflow creates a seven-day EAT plan, reviews posts, and keeps autopilot local", async () => {
  const printHeaders = { "x-acs-dev-workspace": "dev-workspace-print-garage" };
  const initialSettings = await request("/dev-sandbox/workflow/automation", { headers: printHeaders });
  assert.equal(initialSettings.response.status, 200);
  assert.equal(initialSettings.data.settings.autopilotEnabled, false);
  assert.equal(initialSettings.data.settings.aishaEnabled, false);
  assert.equal(initialSettings.data.settings.autoScheduleEnabled, false);

  const plan = await request("/dev-sandbox/workflow/auto-plan", {
    method: "POST",
    headers: printHeaders,
    body: { days: 7, useAI: false },
  });
  assert.equal(plan.response.status, 201);
  assert.equal(plan.data.posts.length, 7);
  assert.equal(new Set(plan.data.hooks).size, 30);
  assert.equal(plan.data.publishMode, "local_preview_only");
  assert.equal(plan.data.strategyProvider, "local");
  assert.deepEqual(
    plan.data.posts.map((post) => new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Kampala", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).format(new Date(post.scheduledAt))),
    ["07:00", "12:30", "19:00", "07:00", "12:30", "19:00", "07:00"],
  );
  assert.ok(plan.data.posts.every((post) => post.reviewStatus === "pending"));

  const calendar = await request("/dev-sandbox/workflow/calendar", { headers: printHeaders });
  assert.deepEqual(calendar.data.slots, ["07:00", "12:30", "19:00"]);
  assert.ok(calendar.data.posts.length >= 7);
  assert.ok(plan.data.posts.every((planned) => calendar.data.posts.some((item) => item.id === planned.id)));

  const enabled = await request("/dev-sandbox/workflow/automation", {
    method: "PUT",
    headers: printHeaders,
    body: { autopilotEnabled: true, aishaEnabled: true, autoScheduleEnabled: true },
  });
  assert.equal(enabled.data.settings.autopilotEnabled, true);
  assert.equal(enabled.data.settings.aishaEnabled, true);
  assert.equal(enabled.data.settings.autoScheduleEnabled, true);

  const database = getDatabase();
  database.prepare("UPDATE dev_post_reviews SET auto_approve_at = ? WHERE post_id = ?")
    .run(new Date(Date.now() - 60_000).toISOString(), plan.data.posts[1].id);
  database.close();
  const refreshed = await request("/dev-sandbox/workflow/posts", { headers: printHeaders });
  const autoApproved = refreshed.data.posts.find((post) => post.id === plan.data.posts[1].id);
  assert.equal(autoApproved.reviewStatus, "approved");
  assert.equal(refreshed.data.publishMode, "local_preview_only");

  const approved = await request(`/dev-sandbox/workflow/posts/${plan.data.posts[0].id}/review`, {
    method: "POST",
    headers: printHeaders,
    body: { decision: "approved" },
  });
  assert.equal(approved.response.status, 200);
  assert.equal(approved.data.reviewStatus, "approved");
});

test("Editor draft enters the preview and approval queue with Brand Brain formats", async () => {
  const printHeaders = { "x-acs-dev-workspace": "dev-workspace-print-garage" };
  const image = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/uXcAAAAASUVORK5CYII=",
    "base64",
  );
  const uploaded = await request("/dev-sandbox/files", {
    method: "POST",
    headers: { ...printHeaders, "content-type": "image/png", "x-file-kind": "post-media", "x-file-name": "business-natural.png" },
    body: image,
  });
  assert.equal(uploaded.response.status, 201);
  assert.ok(uploaded.data.fileId);
  const draft = await request("/dev-sandbox/workflow/drafts", {
    method: "POST",
    headers: printHeaders,
    body: {
      title: "New business cards",
      idea: "New business cards are ready",
      caption: "New business cards are ready.",
      hashtags: "#PrintGarage #Kampala",
      mediaFileId: uploaded.data.fileId,
    },
  });
  assert.equal(draft.response.status, 201);
  assert.equal(draft.data.post.reviewStatus, "pending");
  assert.equal(draft.data.publishMode, "local_preview_only");
  assert.match(draft.data.post.formats["FB Long"], /Print Garage/);
  assert.match(draft.data.post.formats["IG Caption + Hashtags"], /#PrintGarage/);
  assert.match(draft.data.post.formats["WhatsApp Status"], /Kampala/);
  assert.ok(draft.data.post.mediaUrl);
  const mediaPreview = await fetch(draft.data.post.mediaUrl);
  assert.equal(mediaPreview.status, 200);
  assert.match(mediaPreview.headers.get("content-type") || "", /image\/png/);

  const requested = await request(`/dev-sandbox/workflow/posts/${draft.data.post.id}/review`, {
    method: "POST",
    headers: printHeaders,
    body: { decision: "changes_requested", note: "Add the current price." },
  });
  assert.equal(requested.response.status, 200);
  assert.equal(requested.data.reviewStatus, "changes_requested");
});

test("product order links prefill WhatsApp and track source, product, catalogue, and follow-up state locally", async () => {
  const openSandbox = await fetch(`${baseUrl}/dev-sandbox/whatsapp/stats`);
  assert.equal(openSandbox.status, 200);

  const brand = await request("/dev-sandbox/brand", {
    method: "PUT",
    body: {
      businessName: "Kampala Shoe House",
      phone: "",
      whatsappNumber: "+256 700 123 456",
      location: "Kampala",
      productsServices: "Shoes",
      prices: "",
      tone: "professional",
      targetAudience: "Local shoppers",
    },
  });
  assert.equal(brand.response.status, 200);
  assert.equal(brand.data.brand.whatsappNumber, "256700123456");

  const image = await request("/dev-sandbox/files", {
    method: "POST",
    headers: {
      "x-file-name": "shoes.png",
      "x-file-kind": "post-media",
      "content-type": "image/png",
    },
    body: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]),
  });
  assert.equal(image.response.status, 201);

  const products = [];
  for (const [index, name] of ["Shoes", "Sandals", "Boots", "Slippers", "Work shoes"].entries()) {
    const result = await request("/dev-sandbox/whatsapp/products", {
      method: "POST",
      body: {
        name,
        price: index === 1 ? "UGX 60,000" : `UGX ${80_000 + index * 1_000}`,
        hidePrice: index === 1,
        orderEnabled: true,
        imageFileId: image.data.fileId,
      },
    });
    assert.equal(result.response.status, 201);
    products.push(result.data.product);
  }

  const order = await request(
    `/dev-sandbox/whatsapp/order/${products[0].id}?source=instagram&postId=post-123&mediaFileId=${image.data.fileId}&session=dev-user-1`,
    { redirect: "manual" },
  );
  assert.equal(order.response.status, 302);
  const waUrl = new URL(order.response.headers.get("location"));
  assert.equal(waUrl.hostname, "wa.me");
  assert.equal(waUrl.pathname, "/256700123456");
  const orderText = waUrl.searchParams.get("text");
  assert.match(orderText, /Hi Kampala Shoe House!/);
  assert.match(orderText, /I want Shoes/);
  const imageUrlMatch = orderText.match(/Image: (https?:\/\/\S+)\./);
  assert.ok(imageUrlMatch);
  assert.match(imageUrlMatch[1], /\/api\/dev-sandbox\/public-media\/.+signature=/);
  assert.doesNotMatch(imageUrlMatch[1], /session=/);
  const imageResponse = await fetch(imageUrlMatch[1]);
  assert.equal(imageResponse.status, 200);
  const tamperedUrl = new URL(imageUrlMatch[1]);
  tamperedUrl.searchParams.set("signature", "A".repeat(43));
  assert.equal((await fetch(tamperedUrl)).status, 403);
  assert.match(orderText, /delivery to Kampala/);
  assert.match(orderText, /Listed price: UGX 80000/);

  const stats = await request("/dev-sandbox/whatsapp/stats");
  assert.equal(stats.data.clicksThisMonth, 1);
  assert.equal(stats.data.topProduct, "Shoes");
  assert.equal(stats.data.followups.length, 0);
  assert.equal((await request("/dev-sandbox/whatsapp/products")).data.catalogueAvailable, true);

  const catalogue = await request("/dev-sandbox/whatsapp/catalogue?source=facebook&session=dev-user-1", {
    redirect: "manual",
  });
  assert.equal(catalogue.response.status, 302);
  const catalogueText = new URL(catalogue.response.headers.get("location")).searchParams.get("text");
  assert.match(catalogueText, /Kampala Shoe House! Please help me with your catalogue/);
  assert.match(catalogueText, /Shoes/);
  assert.match(catalogueText, /Sandals/);
  assert.doesNotMatch(catalogueText, /Sandals — UGX 60,000/);

  const db = getDatabase();
  const aged = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
  db.prepare("UPDATE dev_whatsapp_clicks SET created_at = ? WHERE product_id = ?").run(aged, products[0].id);
  db.close();
  const due = await request("/dev-sandbox/whatsapp/stats");
  assert.equal(due.data.followups.length, 1);
  assert.equal(due.data.followups[0].productName, "Shoes");
  const sold = await request(`/dev-sandbox/whatsapp/clicks/${due.data.followups[0].id}`, {
    method: "PATCH",
    body: { action: "sold" },
  });
  assert.equal(sold.response.status, 200);
  assert.equal((await request("/dev-sandbox/whatsapp/stats")).data.followups.length, 0);
});

test("order links require a valid business WhatsApp number", async () => {
  const result = await request("/dev-sandbox/brand", {
    method: "PUT",
    body: {
      businessName: "Kampala Shoe House",
      phone: "",
      whatsappNumber: "not-a-number",
      location: "Kampala",
      productsServices: "Shoes",
      prices: "",
      tone: "professional",
      targetAudience: "Local shoppers",
    },
  });
  assert.equal(result.response.status, 400);
  assert.match(result.data.error, /valid business WhatsApp number/);
});
