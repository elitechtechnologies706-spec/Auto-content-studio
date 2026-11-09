import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import { randomUUID } from "node:crypto";
import { removeWhatsAppContactDetails, whatsappEnquiryMessage } from "../src/lib/whatsapp-copy.ts";
import { toPostResponse } from "../src/lib/content-response.ts";

test("caption sanitization removes WhatsApp links and phone numbers from visible copy", () => {
  assert.equal(
    removeWhatsAppContactDetails("Fresh coffee. Message us on WhatsApp: https://wa.me/256773924299"),
    "Fresh coffee.",
  );
  assert.equal(
    removeWhatsAppContactDetails("Call us at +256 773 924 299 for details."),
    "Call us at for details.",
  );
});

test("WhatsApp order copy includes the business, matched product, verified price, and this post caption", () => {
  const message = whatsappEnquiryMessage("Order today. Message us on WhatsApp: https://wa.me/256773924299", {
    businessName: "Nile Eats",
    productName: "Mango basket",
    productPrice: "UGX 25,000",
  });
  assert.match(message, /Business: Nile Eats/);
  assert.match(message, /Product: Mango basket/);
  assert.match(message, /Saved price: UGX 25,000/);
  assert.match(message, /Post caption:\nOrder today\./);
  assert.doesNotMatch(message, /256773924299|wa\.me/i);
});

process.env.SUPABASE_URL = "https://auth.integration.test";
process.env.SUPABASE_KEY = "integration-test-key";

const ownerId = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";
const postId = "33333333-3333-4333-8333-333333333333";
const mediaId = "44444444-4444-4444-8444-444444444444";
const otherMediaId = "55555555-5555-4555-8555-555555555555";

function makeTable(name, fields) {
  return Object.assign(
    { __tableName: name },
    Object.fromEntries(fields.map((field) => [field, { table: name, name: field }])),
  );
}

const tables = {
  usersTable: makeTable("users", [
    "id", "userId", "email", "businessName", "platforms", "defaultSocialAccountIds",
    "whatsappNumber", "phone", "location", "logoUrl", "brandColors", "googleFlowEmail",
    "googleFlowConnected", "updatedAt",
  ]),
  productsTable: makeTable("products", [
    "id", "userId", "clientId", "name", "description", "price", "currency", "imageUrl", "stockQuantity", "isActive", "createdAt", "updatedAt",
  ]),
  brandProfilesTable: makeTable("brand_profiles", [
    "id", "userId", "brandBrain", "tone", "industry", "audience",
    "businessDescription", "locationDetails", "updatedAt",
  ]),
  contentPiecesTable: makeTable("content_pieces", [
    "id", "userId", "clientId", "campaignId", "status", "qualityStatus", "qualityReport", "qualityScore",
    "title", "caption", "hashtags", "ctaText", "platforms", "socialAccountIds", "mediaUrl", "mediaType",
    "originalMediaUrl", "thumbnailUrl", "aiAnalysis", "websiteLink", "scheduledAt",
    "publishedAt", "createdAt", "updatedAt",
  ]),
  contentVariantsTable: makeTable("content_variants", [
    "id", "userId", "contentPieceId", "variantNumber", "caption", "imageUrl",
    "cropTemplate", "qualityStatus", "createdAt",
  ]),
  clientsTable: makeTable("clients", ["id", "userId", "name", "createdAt"]),
  campaignsTable: makeTable("campaigns", ["id", "userId", "name", "objective", "status"]),
  mediaAssetsTable: makeTable("media_assets", [
    "id", "userId", "objectPath", "publicUrl", "mediaType", "metadata", "usedCount", "lastUsedAt", "updatedAt",
  ]),
  subscriptionsTable: makeTable("subscriptions", [
    "id", "userId", "status", "plan", "demosUsed", "demoUnlocked", "lifetimeAccess",
    "lifetimeGrantedAt", "lifetimeGrantedBy", "currentPeriodEnd", "createdAt", "updatedAt",
  ]),
  activityLogsTable: makeTable("activity_logs", ["id", "userId", "action", "message"]),
  supportConversationsTable: makeTable("support_conversations", [
    "id", "userId", "status", "lastMessage", "lastMessageRole", "createdAt", "updatedAt",
  ]),
  supportMessagesTable: makeTable("support_messages", [
    "id", "conversationId", "userId", "role", "content", "clientMessageId",
    "replyToClientMessageId", "createdAt",
  ]),
  paymentsTable: makeTable("payments", [
    "id", "userId", "plan", "amountUsdCents", "currency", "status", "paymentMethod", "paidUntil", "createdAt",
  ]),
  plusWaitlistTable: makeTable("plus_waitlist", ["id", "userId", "plan", "status", "createdAt"]),
  paidCampaignsTable: makeTable("paid_campaigns", [
    "id", "userId", "mediaAssetId", "campaignName", "platform", "objective", "dailyBudgetCents",
    "location", "targetAudience", "creative", "status", "clicks", "spendCents", "createdAt", "updatedAt",
  ]),
  contentPlansTable: makeTable("content_plans", ["id", "userId", "title", "summary", "items", "createdAt"]),
  analyticsTable: makeTable("analytics", [
    "id", "userId", "socialAccountId", "externalPostId", "contentPieceId", "status",
    "platform", "note", "source", "createdAt",
    "reach", "views", "likes", "comments", "insightsStatus", "insightsNote",
    "unsupportedMetrics", "metricsCheckedAt", "metricsRefreshedAt",
  ]),
  publishJobsTable: makeTable("publish_jobs", [
    "id", "userId", "contentPieceId", "status", "scheduledAt", "publishedAt",
    "errorMessage", "updatedAt",
  ]),
  scheduledPostsTable: makeTable("scheduled_posts", [
    "id", "userId", "contentPieceId", "caption", "hashtags", "mediaUrl",
    "platform", "scheduledAt", "status", "createdAt", "updatedAt",
  ]),
  socialAccountsTable: makeTable("social_accounts", [
    "id", "userId", "platform", "status", "accessToken", "metadata", "updatedAt",
    "accountId", "pageId", "accountName", "connectedAt", "expiresAt",
  ]),
  optimizationLogsTable: makeTable("optimization_logs", [
    "id", "userId", "contentPieceId", "action", "rationale", "beforeValue", "afterValue", "createdAt",
  ]),
};

const rows = Object.fromEntries(Object.values(tables).map((table) => [table.__tableName, []]));
let failEndCard = false;
let mockUploadedContentType = "image/jpeg";
let mockVisionDescription = null;
let mockEndCardMediaUrl = null;
let endCardCalls = [];
let structuredGenerationResult = { configured: false };
let lastStructuredSystemPrompt = "";
let mockSocialProviderResponse = null;

function matches(row, condition) {
  if (!condition) return true;
  if (condition.op === "and") return condition.conditions.every((item) => matches(row, item));
  if (condition.op === "eq") return row[condition.column.name] === condition.value;
  if (condition.op === "isNull") return row[condition.column.name] == null;
  if (condition.op === "in") return condition.values.includes(row[condition.column.name]);
  if (condition.op === "lt" || condition.op === "gt") {
    const left = row[condition.column.name];
    const right = condition.value;
    const leftValue = left instanceof Date ? left.getTime() : Number(left);
    const rightValue = right instanceof Date ? right.getTime() : Number(right);
    return condition.op === "lt" ? leftValue < rightValue : leftValue > rightValue;
  }
  if (condition.op === "gte") {
    return row[condition.column.name] >= condition.value;
  }
  if (condition.op === "lte") {
    return new Date(row[condition.column.name]).getTime() <= new Date(condition.value).getTime();
  }
  return true;
}

function project(row, projection) {
  if (!projection) return { ...row };
  return Object.fromEntries(
    Object.entries(projection).map(([key, column]) => [key, row[column.name]]),
  );
}

function defaults(table, values) {
  const now = new Date();
  if (table.__tableName === "support_conversations") {
    return {
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
      status: "open",
      lastMessage: "",
      lastMessageRole: null,
      ...values,
    };
  }
  if (table.__tableName === "support_messages") {
    return {
      id: randomUUID(),
      createdAt: new Date(now.getTime() + (rows.support_messages?.length ?? 0)),
      ...values,
    };
  }
  if (table.__tableName === "content_pieces") {
    return {
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
      caption: null,
      hashtags: [],
      platforms: [],
      socialAccountIds: null,
      ctaText: null,
      mediaUrl: null,
      mediaType: null,
      thumbnailUrl: null,
      originalMediaUrl: null,
      aiAnalysis: null,
      websiteLink: null,
      qualityScore: null,
      qualityStatus: "HUMAN_REVIEW",
      qualityReport: {},
      whatsappCtaUrl: null,
      scheduledAt: null,
      publishedAt: null,
      ...values,
    };
  }
  return { id: randomUUID(), createdAt: now, ...values };
}

class SelectQuery {
  constructor(projection) {
    this.projection = projection;
  }
  from(table) { this.table = table; return this; }
  where(condition) { this.condition = condition; return this; }
  leftJoin() { return this; }
  limit() { return this; }
  for() { return this; }
  orderBy(...ordering) { this.ordering = ordering; return this; }
  then(resolve, reject) {
    const source = (rows[this.table.__tableName] ?? []).filter((row) => matches(row, this.condition));
    if (this.ordering?.length) {
      source.sort((left, right) => {
        for (const item of this.ordering) {
          const column = item?.column ?? item;
          const direction = item?.direction ?? "asc";
          const a = left[column.name];
          const b = right[column.name];
          const result = a instanceof Date && b instanceof Date
            ? a.getTime() - b.getTime()
            : String(a ?? "").localeCompare(String(b ?? ""));
          if (result) return direction === "desc" ? -result : result;
        }
        return 0;
      });
    }
    const result = source.map((row) => project(row, this.projection));
    return Promise.resolve(result).then(resolve, reject);
  }
}

class InsertQuery {
  constructor(table) { this.table = table; }
  values(values) { this.insertValues = values; return this; }
  onConflictDoUpdate(config) { this.conflict = config; return this; }
  onConflictDoNothing() { return this; }
  execute() {
    if (this.result) return this.result;
    if (this.conflict?.target && this.table.__tableName === "brand_profiles") {
      const target = Array.isArray(this.conflict.target) ? this.conflict.target[0] : this.conflict.target;
      const existing = rows[this.table.__tableName].find(
        (row) => row[target.name] === this.insertValues[target.name],
      );
      if (existing) {
        Object.assign(existing, this.conflict.set);
        this.result = [existing];
        return this.result;
      }
    }
    const inserted = (Array.isArray(this.insertValues) ? this.insertValues : [this.insertValues])
      .map((value) => defaults(this.table, value));
    rows[this.table.__tableName].push(...inserted);
    this.result = inserted;
    return inserted;
  }
  returning() { return Promise.resolve(this.execute()); }
  then(resolve, reject) { return Promise.resolve(this.execute()).then(resolve, reject); }
}

class UpdateQuery {
  constructor(table) { this.table = table; }
  set(values) { this.values = values; return this; }
  where(condition) { this.condition = condition; return this; }
  execute() {
    const updated = [];
    for (const row of rows[this.table.__tableName] ?? []) {
      if (!matches(row, this.condition)) continue;
      const values = { ...this.values };
      if (values.demosUsed?.__operation === "increment") {
        values.demosUsed = (row.demosUsed ?? 0) + 1;
      } else if (values.demosUsed?.__operation === "decrement") {
        values.demosUsed = Math.max(0, (row.demosUsed ?? 0) - 1);
      }
      if (values.usedCount?.__operation === "increment") {
        values.usedCount = (row.usedCount ?? 0) + 1;
      }
      Object.assign(row, values);
      updated.push({ ...row });
    }
    return updated;
  }
  returning() { return Promise.resolve(this.execute()); }
  then(resolve, reject) { return Promise.resolve(this.execute()).then(resolve, reject); }
}

class DeleteQuery {
  constructor(table) { this.table = table; }
  where(condition) { this.condition = condition; return this; }
  returning(projection) {
    const tableRows = rows[this.table.__tableName] ?? [];
    const removed = tableRows.filter((row) => matches(row, this.condition));
    rows[this.table.__tableName] = tableRows.filter((row) => !matches(row, this.condition));
    return Promise.resolve(removed.map((row) => project(row, projection)));
  }
}

const db = {
  select: (projection) => new SelectQuery(projection),
  insert: (table) => new InsertQuery(table),
  update: (table) => new UpdateQuery(table),
  delete: (table) => new DeleteQuery(table),
  transaction: (callback) => callback(db),
};

function eq(column, value) { return { op: "eq", column, value }; }
function isNull(column) { return { op: "isNull", column }; }
function and(...conditions) {
  return { op: "and", conditions: conditions.filter(Boolean) };
}
function inArray(column, values) { return { op: "in", column, values }; }
function lte(column, value) { return { op: "lte", column, value }; }
function lt(column, value) { return { op: "lt", column, value }; }
function gt(column, value) { return { op: "gt", column, value }; }
function sql(strings) {
  return { __operation: strings.join(" ").toLowerCase().includes("greatest") ? "decrement" : "increment" };
}
class MockFreeAiUnavailableError extends Error {
  status = 503;
}

mock.module(import.meta.resolve("@workspace/db"), {
  namedExports: {
    ...tables,
    SOCIAL_PLATFORMS: ["instagram", "facebook", "tiktok", "linkedin", "x"],
    db,
  },
});
mock.module(import.meta.resolve("drizzle-orm"), {
  namedExports: {
    eq,
    isNull,
    and,
    count: () => ({ name: "count" }),
    inArray,
    asc: (column) => ({ direction: "asc", column }),
    desc: (column) => ({ direction: "desc", column }),
    lte,
    lt,
    gt,
    sql,
    sum: () => ({ name: "sum" }),
    gte: (column, value) => ({ op: "gte", column, value }),
  },
});
mock.module(new URL("../src/lib/workspace-user.ts", import.meta.url).href, {
  namedExports: { upsertWorkspaceUser: async () => undefined },
});
mock.module(new URL("../src/lib/app-storage.ts", import.meta.url).href, {
  namedExports: {
    ALLOWED_MEDIA_TYPES: new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/webm"]),
    createPrivateUpload: async (userId) => ({
      uploadURL: "https://upload.integration.test/put",
      objectPath: `/objects/uploads/${userId}/${mediaId}`,
    }),
    deleteOwnedMediaFile: async () => undefined,
    completePrivateUpload: async () => {
      throw new Error("The test must reject cross-account upload paths before storage access.");
    },
    getOwnedMediaFile: async () => ({
      contentType: mockUploadedContentType,
      size: 1024,
      file: { createReadStream() { throw new Error("not expected in these tests"); } },
    }),
    savePrivateDerivedMedia: async () => `/api/storage/objects/uploads/${ownerId}/${otherMediaId}`,
  },
});
mock.module(new URL("../src/lib/media-processing.ts", import.meta.url).href, {
  namedExports: {
    createVisionImageFromPrivateMedia: async () => "data:image/jpeg;base64,dGVzdA==",
    createVisionImageFromPrivateThumbnail: async () => "data:image/jpeg;base64,dGVzdA==",
    appendWhatsAppEndCard: async (userId, mediaUrl, mediaType, businessName, normalizedPhone) => {
      endCardCalls.push({ userId, mediaUrl, mediaType, businessName, normalizedPhone });
      if (failEndCard) throw new Error("spawn ffprobe ENOENT");
      return {
        mediaUrl: mockEndCardMediaUrl ?? mediaUrl,
        mediaType: mockEndCardMediaUrl ? "video/mp4" : mediaType,
      };
    },
    prepareUploadedMedia: async () => ({ thumbnailBytes: Buffer.from("test"), durationSeconds: null, sizeBytes: 1024 }),
  },
});
mock.module(new URL("../src/lib/ai-provider.ts", import.meta.url).href, {
  namedExports: {
    analyzeImage: async () => {
      if (mockVisionDescription) return { configured: true, data: mockVisionDescription };
      throw new Error("Vision unavailable in this regression test.");
    },
    generateStructured: async (systemPrompt) => {
      lastStructuredSystemPrompt = systemPrompt;
      return structuredGenerationResult;
    },
  },
});
mock.module(new URL("../src/lib/support-ai.ts", import.meta.url).href, {
  namedExports: {
    FreeAiUnavailableError: MockFreeAiUnavailableError,
    generateSupportReply: async (messages) => `Support reply to: ${messages.at(-1)?.content ?? ""}`,
  },
});
mock.module(new URL("../src/lib/social-account-tokens.ts", import.meta.url).href, {
  namedExports: {
    accountWithUsableToken: async (account) => ({ ...account, accessToken: "owner-account-token" }),
    refreshInstagramAccountsExpiringSoon: async () => {},
  },
});
let platformPublishCalls = [];
let platformPublishImpl = async ({ account }) => ({
  platform: account.platform,
  success: false,
  externalId: null,
  note: "Test publish failure.",
});
mock.module(new URL("../src/lib/platform-publisher.ts", import.meta.url).href, {
  namedExports: {
    publishToPlatform: async (input) => {
      platformPublishCalls.push({
        userId: input.post.userId,
        contentPieceId: input.post.id,
        socialAccountId: input.account.id,
      });
      return platformPublishImpl(input);
    },
  },
});
const [{ default: profileRouter }, { default: clientsRouter }, { default: contentRouter }, { default: storageRouter }, { default: socialAccountsRouter }, { default: productsRouter }, { default: smartEngineRouter }, { default: supportRouter }, { default: adminRouter }] =
  await Promise.all([
    import("../src/routes/profile.ts"),
    import("../src/routes/clients.ts"),
    import("../src/routes/content.ts"),
    import("../src/routes/storage.ts"),
    import("../src/routes/social-accounts.ts"),
    import("../src/routes/products.ts"),
    import("../src/routes/smart-engine.ts"),
    import("../src/routes/support.ts"),
    import("../src/routes/admin.ts"),
  ]);
const { nextKampalaSlot, processDuePublishJobs } = await import("../src/lib/content-scheduler.ts");
const { selectPublishAccounts } = await import("../src/lib/social-account-selection.ts");

const app = express();
app.use(express.json());
app.use(cookieParser("test-session-secret"));
app.use((req, _res, next) => {
  req.log = { error() {}, warn() {} };
  next();
});
app.use("/api", profileRouter, clientsRouter, contentRouter, storageRouter, socialAccountsRouter, productsRouter, smartEngineRouter, supportRouter, adminRouter);

const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input);
  if (url.startsWith(`${process.env.SUPABASE_URL}/auth/v1/user`)) {
    const token = new Headers(init?.headers).get("authorization")?.replace(/^Bearer\s+/i, "");
    const id = token === "owner-token" ? ownerId : token === "other-token" ? otherId : null;
    return id
      ? new Response(JSON.stringify({ id, email: `${id}@test.invalid` }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      : new Response("unauthorized", { status: 401 });
  }
  if (url.startsWith("https://api.x.com/2/tweets/")) {
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer owner-account-token");
    return new Response(JSON.stringify({
      data: { public_metrics: { impression_count: 82, like_count: 9, reply_count: 2 } },
    }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (mockSocialProviderResponse && (
    url.startsWith("https://api.telegram.org/") ||
    url.startsWith("https://graph.facebook.com/")
  )) return mockSocialProviderResponse(url, init);
  return originalFetch(input, init);
};

let server;
let baseUrl;
before(async () => {
  server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  globalThis.fetch = originalFetch;
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});
beforeEach(() => {
  for (const tableRows of Object.values(rows)) tableRows.splice(0);
  mockSocialProviderResponse = null;
  failEndCard = false;
  mockUploadedContentType = "image/jpeg";
  mockVisionDescription = null;
  mockEndCardMediaUrl = null;
  endCardCalls = [];
  structuredGenerationResult = { configured: false };
  lastStructuredSystemPrompt = "";
  platformPublishCalls = [];
  platformPublishImpl = async ({ account }) => ({
    platform: account.platform,
    success: false,
    externalId: null,
    note: "Test publish failure.",
  });
  rows.users.push(
    {
      id: ownerId,
      phone: null,
      email: `${ownerId}@test.invalid`,
      whatsappNumber: null,
      businessName: "Owner Business",
      location: "Kampala",
      googleFlowEmail: null,
      googleFlowConnected: false,
      website1: null,
      website2: null,
      logoUrl: null,
      brandColors: [],
      platforms: [],
      defaultSocialAccountIds: [],
      timezone: "Africa/Kampala",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    },
    {
      id: otherId,
      phone: null,
      email: `${otherId}@test.invalid`,
      whatsappNumber: null,
      businessName: "Other Business",
      location: "Entebbe",
      googleFlowEmail: null,
      googleFlowConnected: false,
      website1: null,
      website2: null,
      logoUrl: null,
      brandColors: [],
      platforms: [],
      defaultSocialAccountIds: [],
      timezone: "Africa/Kampala",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    },
  );
  rows.subscriptions.push(
    {
      id: randomUUID(),
      userId: ownerId,
      status: "active",
      plan: "STARTER",
      demosUsed: 0,
      demoUnlocked: true,
      lifetimeAccess: false,
      lifetimeGrantedAt: null,
      lifetimeGrantedBy: null,
      currentPeriodEnd: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
    {
      id: randomUUID(),
      userId: otherId,
      status: "active",
      plan: "STARTER",
      demosUsed: 0,
      demoUnlocked: true,
      lifetimeAccess: false,
      lifetimeGrantedAt: null,
      lifetimeGrantedBy: null,
      currentPeriodEnd: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    },
  );
  rows.brand_profiles.push(
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      userId: ownerId,
      industry: "Retail",
      tone: "Warm",
      audience: "Local families",
      businessDescription: "Owner business description",
      locationDetails: "Kampala",
      brandBrain: { summary: "Owner's saved brand", voice: "Owner voice", audience: "Owner audience", contentPillars: [], guardrails: [] },
    },
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      userId: otherId,
      industry: "Travel",
      tone: "Formal",
      audience: "Visitors",
      businessDescription: "Other business description",
      locationDetails: "Entebbe",
      brandBrain: { summary: "Other saved brand", voice: "Other voice", audience: "Other audience", contentPillars: [], guardrails: [] },
    },
  );
  rows.content_plans.push({
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    userId: otherId,
    title: "Other business plan",
    summary: "Private plan",
    items: [],
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
  });
});

async function request(path, token, options = {}) {
  return originalFetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
}

test("social connection cards are owner-scoped and expose no stored credentials", async () => {
  const unauthenticated = await request("/accounts");
  assert.equal(unauthenticated.status, 401);

  const response = await request("/accounts", "owner-token");
  assert.equal(response.status, 200);
  const accounts = await response.json();
  assert.equal(accounts.length, 10);
  assert.deepEqual(new Set(accounts.map((account) => account.platform)), new Set([
    "instagram", "facebook", "twitter", "linkedin", "tiktok",
    "youtube", "whatsapp", "threads", "pinterest", "telegram",
  ]));
  assert.ok(accounts.every((account) => !("accessToken" in account) && !("token" in account)));
});

test("manual WhatsApp and Telegram connections encrypt tokens and return status-only tests", async () => {
  const previousSecret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "test-social-token-encryption-secret";
  mockSocialProviderResponse = (url, init) => {
    if (url.startsWith("https://api.telegram.org/")) {
      return new Response(JSON.stringify({ ok: true, result: { username: "demo_bot" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    assert.match(url, /\/1234567890\?fields=display_phone_number,verified_name$/);
    assert.ok([
      "Bearer whatsapp-test-token-for-checks-123456",
      "Bearer owner-account-token",
    ].includes(new Headers(init?.headers).get("authorization")));
    return new Response(JSON.stringify({ display_phone_number: "+256700000000", verified_name: "Test Business" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    const botToken = `12345:${"a".repeat(25)}`;
    const telegram = await request("/accounts/telegram", "owner-token", {
      method: "POST",
      body: JSON.stringify({ botToken, chatId: "-100123456", businessName: "Owner Business" }),
    });
    assert.equal(telegram.status, 201);
    const telegramResult = await telegram.json();
    assert.deepEqual(telegramResult, { platform: "telegram", username: "@demo_bot", status: "connected" });
    assert.doesNotMatch(JSON.stringify(telegramResult), /12345:|accessToken/i);

    const telegramAccount = rows.social_accounts.find((account) => account.platform === "telegram");
    assert.ok(telegramAccount.accessToken.startsWith("enc:v1:"));
    assert.notEqual(telegramAccount.accessToken, botToken);
    const telegramTest = await request("/telegram/test", "owner-token");
    assert.deepEqual(await telegramTest.json(), { platform: "telegram", statusCode: 200, result: "PASS" });

    const whatsappToken = "whatsapp-test-token-for-checks-123456";
    const whatsapp = await request("/accounts/whatsapp", "owner-token", {
      method: "POST",
      body: JSON.stringify({
        phoneNumberId: "1234567890",
        accessToken: whatsappToken,
        businessName: "Owner Business",
      }),
    });
    assert.equal(whatsapp.status, 201);
    const whatsappResult = await whatsapp.json();
    assert.deepEqual(whatsappResult, { platform: "whatsapp", username: "Owner Business", status: "connected" });
    assert.doesNotMatch(JSON.stringify(whatsappResult), /whatsapp-test-token|accessToken/i);

    const whatsappAccount = rows.social_accounts.find((account) => account.platform === "whatsapp");
    assert.ok(whatsappAccount.accessToken.startsWith("enc:v1:"));
    assert.notEqual(whatsappAccount.accessToken, whatsappToken);
    const whatsappTest = await request("/whatsapp/test", "owner-token");
    assert.deepEqual(await whatsappTest.json(), { platform: "whatsapp", statusCode: 200, result: "PASS" });

    const disconnected = await request(`/accounts/${telegramAccount.id}/disconnect`, "owner-token", { method: "POST" });
    assert.equal(disconnected.status, 204);
    assert.equal(rows.social_accounts.some((account) => account.id === telegramAccount.id), false);
    const accountsResponse = await request("/accounts", "owner-token");
    const listed = await accountsResponse.json();
    assert.equal(listed.find((account) => account.platform === "telegram").status, "not_connected");
  } finally {
    if (previousSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = previousSecret;
    mockSocialProviderResponse = null;
  }
});

test("profile reads are scoped to the authenticated business account", async () => {
  const response = await request("/profile", "owner-token");
  assert.equal(response.status, 200);
  const profile = await response.json();
  assert.equal(profile.id, ownerId);
  assert.equal(profile.businessName, "Owner Business");
  assert.deepEqual(profile.defaultSocialAccountIds, []);

  const otherProfileResponse = await request("/profile", "other-token");
  assert.equal(otherProfileResponse.status, 200);
  const otherProfile = await otherProfileResponse.json();
  assert.equal(otherProfile.id, otherId);
  assert.equal(otherProfile.businessName, "Other Business");

  const unauthenticated = await request("/profile");
  assert.equal(unauthenticated.status, 401);
});

test("profile edits and generated brand plans only affect the authenticated business", async () => {
  const foreignAddressAttempt = await request(`/profile/${otherId}`, "owner-token", {
    method: "PATCH",
    body: JSON.stringify({ businessName: "Unauthorized takeover" }),
  });
  assert.equal(foreignAddressAttempt.status, 404);
  assert.equal(rows.users.find((user) => user.id === otherId).businessName, "Other Business");

  const planItems = Array.from({ length: 30 }, (_, index) => ({
    day: index + 1,
    category: "Education",
    topic: `Practical business tip ${index + 1}`,
    objective: "Help local customers make an informed choice.",
    callToAction: "Ask us for more details.",
    caption: `Owner Business shares a practical tip for local customers. Message us to learn more about option ${index + 1}.`,
    hashtags: ["#KampalaBusiness", "#ShopLocal", "#SmallBusiness", "#CustomerCare", "#BusinessTips"],
    bestTime: ["07:00", "12:30", "19:00"][index % 3],
  }));
  structuredGenerationResult = {
    configured: true,
    data: {
      brandBrain: {
        summary: "Owner's updated brand",
        voice: "Clear and welcoming",
        audience: "Local customers",
        contentPillars: ["Product education", "Customer care", "Community"],
        guardrails: ["Do not invent product claims."],
      },
      plan: {
        title: "Owner's 30-day plan",
        summary: "A practical month of content for the owner business.",
        items: planItems,
      },
    },
  };

  const response = await request("/profile", "owner-token", {
    method: "PATCH",
    body: JSON.stringify({
      userId: otherId,
      businessName: "Owner Business Updated",
      location: "Jinja",
      logoUrl: "https://assets.test/owner-logo.png",
      brandColors: ["#123456"],
    }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.profile.id, ownerId);
  assert.equal(result.profile.businessName, "Owner Business Updated");
  assert.equal(result.planGenerated, true);

  assert.equal(rows.users.find((user) => user.id === ownerId).location, "Jinja");
  assert.equal(rows.users.find((user) => user.id === ownerId).logoUrl, "https://assets.test/owner-logo.png");
  assert.equal(rows.users.find((user) => user.id === otherId).businessName, "Other Business");
  assert.equal(rows.users.find((user) => user.id === otherId).location, "Entebbe");
  assert.equal(rows.users.find((user) => user.id === otherId).logoUrl, null);

  const ownerBrand = rows.brand_profiles.find((brand) => brand.userId === ownerId);
  const otherBrand = rows.brand_profiles.find((brand) => brand.userId === otherId);
  assert.equal(ownerBrand.locationDetails, "Jinja");
  assert.equal(ownerBrand.brandBrain.summary, "Owner's updated brand");
  assert.equal(otherBrand.locationDetails, "Entebbe");
  assert.equal(otherBrand.brandBrain.summary, "Other saved brand");

  const ownerPlans = rows.content_plans.filter((plan) => plan.userId === ownerId);
  assert.equal(ownerPlans.length, 1);
  assert.equal(ownerPlans[0].title, "Owner Business Updated — 30-Day Content Plan");
  assert.equal(ownerPlans[0].items.length, 30);
  assert.equal(ownerPlans[0].items[0].topic, planItems[0].topic);
  assert.ok(ownerPlans[0].items[0].hashtags.length >= 5);
  assert.ok(["07:00", "12:30", "19:00"].includes(ownerPlans[0].items[0].bestTime));
  assert.equal(rows.content_plans.find((plan) => plan.userId === otherId).title, "Other business plan");
  assert.equal(rows.content_plans.length, 2);

  const unauthenticated = await request("/profile", null, {
    method: "PATCH",
    body: JSON.stringify({ businessName: "Unauthenticated edit" }),
  });
  assert.equal(unauthenticated.status, 401);
  assert.equal(rows.users.find((user) => user.id === ownerId).businessName, "Owner Business Updated");
});

test("client initialization persists the four starter clients per workspace without creating sample posts", async () => {
  const response = await request("/clients/initialize", "owner-token", { method: "POST" });
  assert.equal(response.status, 200);
  const clients = await response.json();
  assert.deepEqual(clients.map((client) => client.name), [
    "Nile Eats",
    "Kampala Coffee Co",
    "Pearl Logistics",
    "Safari Goods",
  ]);
  assert.ok(clients.every((client) => client.id && client.createdAt));
  assert.ok(rows.clients.every((client) => client.userId === ownerId));
  assert.equal(rows.content_pieces.length, 0);

  const repeated = await request("/clients/initialize", "owner-token", { method: "POST" });
  assert.equal(repeated.status, 200);
  assert.equal((await repeated.json()).length, 4);
  assert.equal(rows.clients.length, 4);

  rows.clients.push({
    id: "88888888-8888-4888-8888-888888888888",
    userId: otherId,
    name: "Nile Eats",
    createdAt: new Date(),
  });
  const completedPartialWorkspace = await request("/clients/initialize", "other-token", { method: "POST" });
  assert.equal(completedPartialWorkspace.status, 200);
  assert.deepEqual((await completedPartialWorkspace.json()).map((client) => client.name), [
    "Nile Eats",
    "Kampala Coffee Co",
    "Pearl Logistics",
    "Safari Goods",
  ]);

  const otherWorkspace = await request("/clients", "other-token");
  assert.equal(otherWorkspace.status, 200);
  assert.equal((await otherWorkspace.json()).length, 4);
});

test("support chats are private to clients and visible to the allowlisted admin inbox", async () => {
  const previousAdminEmails = process.env.ADMIN_EMAILS;
  try {
    process.env.ADMIN_EMAILS = "not-the-owner@example.test";
    const ownerReply = await request("/support/chat", "owner-token", {
      method: "POST",
      body: JSON.stringify({
        messages: [{ role: "user", content: "Please help with scheduling.", clientMessageId: "owner-message-1" }],
      }),
    });
    assert.equal(ownerReply.status, 200);
    assert.equal((await ownerReply.json()).reply, "Support reply to: Please help with scheduling.");
    const retriedOwnerReply = await request("/support/chat", "owner-token", {
      method: "POST",
      body: JSON.stringify({
        messages: [{ role: "user", content: "Please help with scheduling.", clientMessageId: "owner-message-1" }],
      }),
    });
    assert.equal(retriedOwnerReply.status, 200);
    assert.equal(rows.support_messages.length, 2);

    const otherReply = await request("/support/chat", "other-token", {
      method: "POST",
      body: JSON.stringify({
        messages: [{ role: "user", content: "How do I update my profile?", clientMessageId: "other-message-1" }],
      }),
    });
    assert.equal(otherReply.status, 200);

    const ownerHistory = await request("/support/conversation", "owner-token");
    const ownerData = await ownerHistory.json();
    assert.equal(ownerHistory.status, 200);
    assert.equal(ownerData.messages.length, 2);
    assert.deepEqual(ownerData.messages.map((message) => message.role), ["user", "assistant"]);
    assert.ok(ownerData.messages.every((message) => message.content !== "How do I update my profile?"));

    const otherHistory = await request("/support/conversation", "other-token");
    const otherData = await otherHistory.json();
    assert.equal(otherHistory.status, 200);
    assert.equal(otherData.messages.length, 2);
    assert.ok(otherData.messages.every((message) => message.content !== "Please help with scheduling."));

    const deniedAdminInbox = await request("/admin/support/conversations", "owner-token");
    assert.equal(deniedAdminInbox.status, 403);

    process.env.ADMIN_EMAILS = `${ownerId}@test.invalid`;
    const adminInbox = await request("/admin/support/conversations", "owner-token");
    const inboxData = await adminInbox.json();
    assert.equal(adminInbox.status, 200);
    assert.equal(inboxData.conversations.length, 2);
    const otherConversation = inboxData.conversations.find((item) => item.userId === otherId);
    assert.ok(otherConversation);

    const adminDetail = await request(`/admin/support/conversations/${otherConversation.id}`, "owner-token");
    const detailData = await adminDetail.json();
    assert.equal(adminDetail.status, 200);
    assert.ok(detailData.messages.some((message) => message.content === "How do I update my profile?"));

    const resolveResponse = await request(`/admin/support/conversations/${otherConversation.id}`, "owner-token", {
      method: "PATCH",
      body: JSON.stringify({ status: "resolved" }),
    });
    assert.equal(resolveResponse.status, 200);
    assert.equal((await resolveResponse.json()).conversation.status, "resolved");
  } finally {
    if (previousAdminEmails === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = previousAdminEmails;
  }
});

test("ordinary clients cannot add managed client workspaces", async () => {
  const previousAdminEmails = process.env.ADMIN_EMAILS;
  delete process.env.ADMIN_EMAILS;
  try {
    const response = await request("/clients", "owner-token", {
      method: "POST",
      body: JSON.stringify({
        name: "Unauthorized client",
        niche: "Retail",
        services: ["Products"],
      }),
    });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, "Only administrators can add client workspaces.");
    assert.equal(rows.clients.some((client) => client.name === "Unauthorized client"), false);
  } finally {
    if (previousAdminEmails === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = previousAdminEmails;
  }
});

test("client post reads reject a client owned by another workspace", async () => {
  const foreignClientId = "66666666-6666-4666-8666-666666666666";
  rows.clients.push({
    id: foreignClientId,
    userId: otherId,
    name: "Private client",
    createdAt: new Date(),
  });

  const response = await request(`/clients/${foreignClientId}/posts`, "owner-token");
  assert.equal(response.status, 403);
  const analyticsResponse = await request(
    `/analytics/platform-results?clientId=${foreignClientId}`,
    "owner-token",
  );
  assert.equal(analyticsResponse.status, 403);
});

test("platform result insights use only the owner's linked account and never return credentials", async () => {
  const ownerAccountId = "88888888-8888-4888-8888-888888888888";
  const otherAccountId = "99999999-9999-4999-8999-999999999999";
  rows.social_accounts.push(
    { id: ownerAccountId, userId: ownerId, platform: "x", status: "connected", accessToken: "encrypted-owner-token", metadata: {} },
    { id: otherAccountId, userId: otherId, platform: "x", status: "connected", accessToken: "encrypted-other-token", metadata: {} },
  );
  rows.analytics.push(
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      userId: ownerId,
      socialAccountId: ownerAccountId,
      externalPostId: "owner-post-id",
      platform: "x",
      status: "PUBLISHED",
      note: "Published",
      source: "platform_api",
      createdAt: new Date("2026-10-17T00:00:00.000Z"),
      title: "Owner post",
      reach: 0,
      views: 0,
      likes: 0,
      comments: 0,
      unsupportedMetrics: [],
      insightsStatus: "pending",
      insightsNote: null,
      metricsCheckedAt: null,
      metricsRefreshedAt: null,
    },
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      userId: otherId,
      socialAccountId: otherAccountId,
      externalPostId: "other-post-id",
      platform: "x",
      status: "PUBLISHED",
      note: "Published",
      source: "platform_api",
      createdAt: new Date("2026-10-17T00:00:00.000Z"),
      title: "Other post",
      reach: 0,
      views: 0,
      likes: 0,
      comments: 0,
      unsupportedMetrics: [],
      insightsStatus: "pending",
      insightsNote: null,
      metricsCheckedAt: null,
      metricsRefreshedAt: null,
    },
  );

  const response = await request("/analytics/platform-results", "owner-token");
  assert.equal(response.status, 200);
  const results = await response.json();
  assert.equal(results.length, 1);
  assert.equal(results[0].id, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  assert.deepEqual(
    { reach: results[0].reach, views: results[0].views, likes: results[0].likes, comments: results[0].comments },
    { reach: null, views: 82, likes: 9, comments: 2 },
  );
  assert.deepEqual(results[0].unsupportedMetrics, ["reach"]);
  assert.ok(results[0].metricsRefreshedAt);
  assert.equal(JSON.stringify(results).includes("owner-account-token"), false);
  assert.equal(JSON.stringify(results).includes("owner-post-id"), false);
  assert.equal(rows.analytics.find((row) => row.userId === ownerId).views, 82);
});

test("profile defaults reject accounts that belong to another business", async () => {
  const otherAccountId = "77777777-7777-4777-8777-777777777777";
  rows.social_accounts.push({
    id: otherAccountId,
    userId: otherId,
    platform: "facebook",
    status: "connected",
  });
  const response = await request("/profile", "owner-token", {
    method: "PATCH",
    body: JSON.stringify({ defaultSocialAccountIds: [otherAccountId] }),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /connected to this business/);
  assert.deepEqual(rows.users[0].defaultSocialAccountIds, []);
});

test("a user receives 403 when editing another account's post", async () => {
  rows.content_pieces.push({
    id: postId,
    userId: otherId,
    status: "DRAFT",
    qualityStatus: "HUMAN_REVIEW",
    title: "Other account post",
    platforms: [],
    scheduledAt: null,
  });
  const response = await request(`/posts/${postId}`, "owner-token", {
    method: "PATCH",
    body: JSON.stringify({ caption: "Unauthorized edit" }),
  });
  assert.equal(response.status, 403);
  assert.equal(rows.content_pieces[0].title, "Other account post");
});

test("product lists are scoped to the authenticated workspace", async () => {
  const ownerProductId = randomUUID();
  const otherProductId = randomUUID();
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  rows.products.push(
    {
      id: ownerProductId,
      userId: ownerId,
      clientId: null,
      name: "Owner product",
      description: "Verified owner description",
      price: "25000.00",
      currency: "UGX",
      imageUrl: null,
      stockQuantity: null,
      isActive: true,
      createdAt,
      updatedAt: createdAt,
    },
    {
      id: otherProductId,
      userId: otherId,
      clientId: null,
      name: "Other product",
      description: "Private detail",
      price: "50000.00",
      currency: "UGX",
      imageUrl: null,
      stockQuantity: null,
      isActive: true,
      createdAt,
      updatedAt: createdAt,
    },
  );

  const response = await request("/products", "owner-token");
  assert.equal(response.status, 200);
  const products = await response.json();
  assert.deepEqual(products.map((product) => product.id), [ownerProductId]);
  assert.equal(JSON.stringify(products).includes("Private detail"), false);
});

test("a user receives 403 when editing another workspace's product", async () => {
  const productId = randomUUID();
  const now = new Date("2026-01-01T00:00:00.000Z");
  rows.products.push({
    id: productId,
    userId: otherId,
    clientId: null,
    name: "Private product",
    description: "Private detail",
    price: "50000.00",
    currency: "UGX",
    imageUrl: null,
    stockQuantity: null,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  });

  const response = await request(`/products/${productId}`, "owner-token", {
    method: "PATCH",
    body: JSON.stringify({ name: "Attempted edit" }),
  });
  assert.equal(response.status, 403);
  assert.equal(rows.products[0]?.name, "Private product");
});

test("private thumbnails and upload completion reject another user's media with 403", async () => {
  const thumbnail = await request(`/storage/objects/uploads/${otherId}/${otherMediaId}`, "owner-token");
  assert.equal(thumbnail.status, 403);

  const completion = await request("/storage/uploads/complete", "owner-token", {
    method: "POST",
    body: JSON.stringify({ objectPath: `/objects/uploads/${otherId}/${otherMediaId}` }),
  });
  assert.equal(completion.status, 403);

  const ownUpload = await request("/storage/uploads/request-url", "owner-token", {
    method: "POST",
    body: JSON.stringify({ name: "photo.jpg", size: 1024, contentType: "image/jpeg" }),
  });
  assert.equal(ownUpload.status, 200);
  assert.match((await ownUpload.json()).objectPath, new RegExp(`/uploads/${ownerId}/`));
});

test("generation rejects a media URL owned by another account", async () => {
  const response = await request("/posts/generate", "owner-token", {
    method: "POST",
    body: JSON.stringify({
      topic: "A fresh product launch",
      mediaUrl: `/api/storage/objects/uploads/${otherId}/${otherMediaId}`,
    }),
  });
  assert.equal(response.status, 403);
  assert.equal(rows.content_pieces.length, 0);
});

test("Vision failure saves one DRAFT and retry updates that same draft", async () => {
  const mediaUrl = `/api/storage/objects/uploads/${ownerId}/${mediaId}`;
  const firstResponse = await request("/posts/generate", "owner-token", {
    method: "POST",
    body: JSON.stringify({ topic: "Seasonal fruit baskets", mediaUrl }),
  });
  assert.equal(firstResponse.status, 201);
  const firstPost = await firstResponse.json();
  assert.equal(firstPost.status, "DRAFT");
  assert.match(firstPost.aiAnalysis, /^Vision failed:/);
  assert.match(firstPost.caption, /contact us to explore the right option/i);
  assert.equal(rows.content_pieces.length, 1);

  const retryResponse = await request("/posts/generate", "owner-token", {
    method: "POST",
    body: JSON.stringify({
      topic: "Fresh mango baskets this week",
      mediaUrl,
      replaceDraftId: firstPost.id,
    }),
  });
  assert.equal(retryResponse.status, 201);
  const retryPost = await retryResponse.json();
  assert.equal(retryPost.id, firstPost.id);
  assert.equal(retryPost.status, "DRAFT");
  assert.equal(retryPost.title, "Fresh mango baskets this week");
  assert.equal(rows.content_pieces.length, 1);
});

test("a normal account can save one demo post and is then blocked from generating another", async () => {
  const subscription = rows.subscriptions.find((row) => row.userId === ownerId);
  Object.assign(subscription, {
    status: "free_demo",
    demoUnlocked: false,
    lifetimeAccess: false,
    demosUsed: 0,
    createdAt: new Date(Date.now() - 1000),
  });

  const first = await request("/posts/generate", "owner-token", {
    method: "POST",
    body: JSON.stringify({ topic: "Fresh coffee beans for local cafes" }),
  });
  assert.equal(first.status, 201);
  assert.equal(subscription.demosUsed, 1);

  const second = await request("/posts/generate", "owner-token", {
    method: "POST",
    body: JSON.stringify({ topic: "Another coffee post" }),
  });
  assert.equal(second.status, 402);
  assert.match((await second.json()).error, /free post has been used/i);
  assert.equal(rows.content_pieces.length, 1);
});

test("an administrator can generate on their own account without consuming the demo allowance", async () => {
  const previousAllowlist = process.env.ADMIN_EMAILS;
  process.env.ADMIN_EMAILS = `${ownerId}@test.invalid`;
  const subscription = rows.subscriptions.find((row) => row.userId === ownerId);
  Object.assign(subscription, {
    status: "free_demo",
    demoUnlocked: false,
    lifetimeAccess: false,
    demosUsed: 1,
    createdAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
  });

  try {
    const response = await request("/posts/generate", "owner-token", {
      method: "POST",
      body: JSON.stringify({ topic: "A new product offer" }),
    });
    assert.equal(response.status, 201);
    assert.equal(subscription.demosUsed, 1);
    assert.equal(rows.content_pieces.length, 1);
  } finally {
    if (previousAllowlist === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = previousAllowlist;
  }
});

test("Vision failure still attempts AI caption generation from the topic and profile", async () => {
  structuredGenerationResult = {
    configured: true,
    data: {
      category: "Travel",
      caption: "Explore Uganda with thoughtful local guides and memorable journeys.",
      hashtags: ["#UgandaTravel", "#LocalGuides", "#ExploreUganda", "#Travel"],
      cta: "Chat on WhatsApp",
      quality: { grammar: "PASS", brandTone: "PASS", status: "READY", notes: [] },
    },
  };
  const response = await request("/posts/generate", "owner-token", {
    method: "POST",
    body: JSON.stringify({
      topic: "Elhameman tours and travel",
      mediaUrl: `/api/storage/objects/uploads/${ownerId}/${mediaId}`,
    }),
  });
  assert.equal(response.status, 201);
  const saved = await response.json();
  assert.equal(saved.status, "DRAFT");
  assert.match(saved.caption, /thoughtful local guides/i);
  assert.ok(saved.hashtags.some((tag) => /uganda|travel/i.test(tag)));
  assert.match(lastStructuredSystemPrompt, /primary goal is sales and qualified inquiries/i);
  assert.match(lastStructuredSystemPrompt, /Never invent prices, discounts/i);
  assert.match(saved.generationWarning, /Caption generated from the available topic and brand details/i);
  assert.match(saved.generationWarning, /Vision failed/i);
});

test("video processing failure keeps the uploaded video and still saves a DRAFT", async () => {
  const videoUrl = `/api/storage/objects/uploads/${ownerId}/${mediaId}`;
  const owner = rows.users.find((user) => user.id === ownerId);
  owner.whatsappNumber = "+256773924299";
  mockUploadedContentType = "video/mp4";
  failEndCard = true;

  const response = await request("/posts/generate", "owner-token", {
    method: "POST",
    body: JSON.stringify({
      topic: "Elhameman tours and travel",
      mediaUrl: videoUrl,
      originalMediaUrl: videoUrl,
      mediaType: "video/mp4",
    }),
  });

  assert.equal(response.status, 201);
  const saved = await response.json();
  assert.equal(saved.status, "DRAFT");
  assert.equal(saved.mediaUrl, videoUrl);
  assert.equal(saved.mediaType, "video/mp4");
  assert.match(saved.generationWarning, /original uploaded video was kept/i);
  assert.equal(rows.content_pieces.length, 1);
});

test("generation still requires a topic when no media is uploaded", async () => {
  const response = await request("/posts/generate", "owner-token", {
    method: "POST",
    body: JSON.stringify({}),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /topic or upload an image or video/i);
  assert.equal(rows.content_pieces.length, 0);
});

test("media-only image and video drafts use Vision without a written topic or visible phone number", async () => {
  const owner = rows.users.find((user) => user.id === ownerId);
  owner.whatsappNumber = "+256773924299";
  mockVisionDescription = "A cup of coffee is poured beside roasted beans.";
  const mediaUrl = `/api/storage/objects/uploads/${ownerId}/${mediaId}`;

  for (const mediaType of ["image/jpeg", "video/mp4"]) {
    mockUploadedContentType = mediaType;
    if (mediaType === "video/mp4") {
      mockEndCardMediaUrl = `/api/storage/objects/uploads/${ownerId}/${otherMediaId}`;
    }
    const response = await request("/posts/generate", "owner-token", {
      method: "POST",
      body: JSON.stringify({
        mediaUrl,
        originalMediaUrl: mediaUrl,
        mediaType,
      }),
    });

    assert.equal(response.status, 201);
    const saved = await response.json();
    assert.equal(saved.status, "DRAFT");
    assert.match(saved.title, /coffee|poured|beans/i);
    assert.match(saved.caption, /coffee|poured|beans/i);
    assert.ok(saved.hashtags.some((tag) => /coffee|beans/i.test(tag)));
    assert.equal(saved.ctaText, "Chat on WhatsApp");
    const whatsappLink = new URL(saved.whatsappCtaUrl);
    assert.equal(whatsappLink.origin + whatsappLink.pathname, "https://wa.me/256773924299");
    assert.equal(
      whatsappLink.searchParams.get("text"),
      `Hello! I want to order from this business.\nBusiness: Owner Business\nProduct: ${saved.title}\nPost caption:\n${saved.caption}`,
    );
    assert.doesNotMatch(saved.caption, /256773924299|wa\.me/i);
  }

  assert.equal(rows.content_pieces.length, 2);
});

test("saving a trimmed Create-flow video edit adds one ending and keeps the original upload linked", async () => {
  const owner = rows.users.find((user) => user.id === ownerId);
  owner.whatsappNumber = "+256773924299";
  mockUploadedContentType = "video/webm";
  const originalUrl = `/api/storage/objects/uploads/${ownerId}/${mediaId}`;
  const editedUrl = `/api/storage/objects/uploads/${ownerId}/${otherMediaId}`;
  const endedUrl = `/api/storage/objects/uploads/${ownerId}/edited-with-whatsapp-card.mp4`;
  mockEndCardMediaUrl = endedUrl;
  rows.content_pieces.push(defaults(tables.contentPiecesTable, {
    id: postId,
    userId: ownerId,
    status: "DRAFT",
    qualityStatus: "HUMAN_REVIEW",
    title: "A short video edit",
    caption: "A trimmed video.",
    hashtags: ["#localbusiness", "#video"],
    ctaText: "Message us today",
    platforms: ["instagram"],
    mediaUrl: originalUrl,
    mediaType: "video/mp4",
    originalMediaUrl: originalUrl,
  }));

  const response = await request(`/posts/${postId}`, "owner-token", {
    method: "PATCH",
    body: JSON.stringify({
      mediaUrl: editedUrl,
      mediaType: "video/webm",
      originalMediaUrl: originalUrl,
    }),
  });

  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(saved.mediaUrl, endedUrl);
  assert.equal(saved.mediaType, "video/mp4");
  assert.equal(saved.originalMediaUrl, originalUrl);
  assert.equal(
    new URL(saved.whatsappCtaUrl).searchParams.get("text"),
    `Hello! I want to order from this business.\nPost caption:\n${saved.caption}`,
  );
  assert.deepEqual(endCardCalls, [{
    userId: ownerId,
    mediaUrl: editedUrl,
    mediaType: "video/webm",
    businessName: "Owner Business",
    normalizedPhone: "256773924299",
  }]);
  assert.equal(rows.content_pieces[0].mediaUrl, endedUrl);
  assert.equal(rows.content_pieces[0].originalMediaUrl, originalUrl);
});

test("legacy post responses prefill WhatsApp with that post's own sanitized caption", () => {
  const response = toPostResponse(defaults(tables.contentPiecesTable, {
    userId: ownerId,
    title: "Fresh coffee",
    caption: "Fresh coffee. Message us on WhatsApp: https://wa.me/256773924299",
    whatsappCtaUrl: "https://wa.me/256773924299",
  }));
  const link = new URL(response.whatsappCtaUrl);
  assert.equal(link.searchParams.get("text"), "Hello! I'm interested in this post:\nFresh coffee.");
  assert.doesNotMatch(link.searchParams.get("text"), /wa\.me|256773924299/i);
});

test("approval without a confirmed platform returns 400 and does not schedule", async () => {
  rows.content_pieces.push({
    id: postId,
    userId: ownerId,
    status: "DRAFT",
    qualityStatus: "HUMAN_REVIEW",
    title: "Approval requires a platform",
    platforms: [],
    scheduledAt: null,
  });
  const response = await request(`/posts/${postId}/status`, "owner-token", {
    method: "PATCH",
    body: JSON.stringify({ status: "APPROVED", platforms: [] }),
  });
  assert.equal(response.status, 400);
  assert.equal(rows.content_pieces[0].status, "DRAFT");
  assert.equal(rows.publish_jobs.length, 0);
});

test("approval schedules selected platforms even when no social account is connected", async () => {
  rows.users[0].platforms = ["instagram"];
  rows.content_pieces.push(defaults(tables.contentPiecesTable, {
    id: postId,
    userId: ownerId,
    status: "DRAFT",
    qualityStatus: "HUMAN_REVIEW",
    title: "Schedule without account",
  }));

  const response = await request(`/posts/${postId}/status`, "owner-token", {
    method: "PATCH",
    body: JSON.stringify({
      status: "APPROVED",
      platforms: ["instagram"],
      socialAccountIds: [],
    }),
  });

  assert.equal(response.status, 200);
  const scheduled = await response.json();
  assert.equal(scheduled.status, "SCHEDULED");
  assert.deepEqual(scheduled.platforms, ["instagram"]);
  assert.equal(scheduled.socialAccountIds, null);
  assert.equal(rows.content_pieces[0].status, "SCHEDULED");
  assert.equal(rows.publish_jobs.length, 1);
});

test("request changes returns a review post to the queue with the owner's note", async () => {
  const id = "77777777-7777-4777-8777-777777777777";
  rows.content_pieces.push(defaults(tables.contentPiecesTable, {
    id,
    userId: ownerId,
    status: "REVIEW",
    title: "Review request",
  }));

  const response = await request(`/posts/${id}/status`, "owner-token", {
    method: "PATCH",
    body: JSON.stringify({
      status: "REQUEST_CHANGES",
      changeNote: "Please make the opening clearer.",
    }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.status, "AWAITING_APPROVAL");
  assert.equal(rows.content_pieces[0].status, "REVIEW");
  assert.equal(rows.content_pieces[0].qualityReport.changeRequest, "Please make the opening clearer.");
  assert.equal(rows.publish_jobs.length, 0);
});

test("post destination selection rejects accounts owned by another business", async () => {
  const otherAccountId = "66666666-6666-4666-8666-666666666666";
  rows.social_accounts.push({
    id: otherAccountId,
    userId: otherId,
    platform: "instagram",
    status: "connected",
  });
  rows.content_pieces.push({
    id: postId,
    userId: ownerId,
    status: "DRAFT",
    qualityStatus: "HUMAN_REVIEW",
    title: "Account ownership check",
    platforms: ["instagram"],
    socialAccountIds: null,
    scheduledAt: null,
  });

  const response = await request(`/posts/${postId}/status`, "owner-token", {
    method: "PATCH",
    body: JSON.stringify({
      status: "APPROVED",
      platforms: ["instagram"],
      socialAccountIds: [otherAccountId],
    }),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /connected to this business/);
  assert.equal(rows.content_pieces[0].status, "DRAFT");
  assert.equal(rows.publish_jobs.length, 0);
});

test("legacy posts use saved account defaults, or all platform accounts when no defaults exist", () => {
  const accounts = [
    { id: "fb-one", platform: "facebook", status: "connected" },
    { id: "fb-two", platform: "facebook", status: "connected" },
    { id: "ig-one", platform: "instagram", status: "connected" },
    { id: "fb-offline", platform: "facebook", status: "disconnected" },
  ];
  const platforms = ["facebook", "instagram"];

  assert.deepEqual(
    selectPublishAccounts({
      postAccountIds: null,
      defaultAccountIds: ["fb-two"],
      platforms,
      accounts,
    }).map((account) => account.id),
    ["fb-two"],
  );
  assert.deepEqual(
    selectPublishAccounts({
      postAccountIds: null,
      defaultAccountIds: [],
      platforms,
      accounts,
    }).map((account) => account.id),
    ["fb-one", "fb-two", "ig-one"],
  );
  assert.deepEqual(
    selectPublishAccounts({
      postAccountIds: ["ig-one"],
      defaultAccountIds: ["fb-two"],
      platforms,
      accounts,
    }).map((account) => account.id),
    ["ig-one"],
  );
});

test("next schedule slots are 07:00, 12:30, and 19:00 EAT in Africa/Kampala", () => {
  const cases = [
    ["2026-10-16T03:59:00.000Z", "2026-10-16T04:00:00.000Z", "07:00"],
    ["2026-10-16T04:00:00.000Z", "2026-10-16T09:30:00.000Z", "12:30"],
    ["2026-10-16T09:30:00.000Z", "2026-10-16T16:00:00.000Z", "19:00"],
    ["2026-10-16T16:00:00.000Z", "2026-10-17T04:00:00.000Z", "07:00"],
  ];
  for (const [after, expected, localTime] of cases) {
    const slot = nextKampalaSlot(new Date(after));
    assert.equal(slot.toISOString(), expected);
    const formattedTime = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Kampala",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(slot);
    assert.equal(formattedTime, localTime);
  }
});

test("failed publish jobs and duplicate jobs are not sent again on a later scheduler tick", async () => {
  const now = new Date("2026-10-17T10:00:00.000Z");
  const ownerAccountId = "aaaaaaaa-1111-4111-8111-111111111111";
  const otherAccountId = "bbbbbbbb-2222-4222-8222-222222222222";
  const ownerPostId = "cccccccc-3333-4333-8333-333333333333";
  const otherPostId = "dddddddd-4444-4444-8444-444444444444";
  rows.social_accounts.push(
    { id: ownerAccountId, userId: ownerId, platform: "x", accountName: "Owner X", status: "connected", connectedAt: now },
    { id: otherAccountId, userId: otherId, platform: "x", accountName: "Other X", status: "connected", connectedAt: now },
  );
  rows.users[0].platforms = ["x"];
  rows.users[1].platforms = ["x"];
  rows.content_pieces.push(
    {
      id: ownerPostId, userId: ownerId, status: "SCHEDULED", title: "Owner post",
      caption: "Owner caption", hashtags: [], platforms: ["x"], socialAccountIds: [ownerAccountId],
      scheduledAt: new Date("2026-10-17T09:00:00.000Z"),
    },
    {
      id: otherPostId, userId: otherId, status: "SCHEDULED", title: "Other post",
      caption: "Other caption", hashtags: [], platforms: ["x"], socialAccountIds: [otherAccountId],
      scheduledAt: new Date("2026-10-17T09:00:00.000Z"),
    },
  );
  rows.publish_jobs.push(
    {
      id: "eeeeeeee-5555-4555-8555-555555555555", userId: ownerId, contentPieceId: ownerPostId,
      status: "queued", scheduledAt: new Date("2026-10-17T09:00:00.000Z"), updatedAt: now,
    },
    {
      id: "ffffffff-6666-4666-8666-666666666666", userId: ownerId, contentPieceId: ownerPostId,
      status: "queued", scheduledAt: new Date("2026-10-17T09:00:00.000Z"), updatedAt: now,
    },
    {
      id: "77777777-7777-4777-8777-777777777777", userId: otherId, contentPieceId: otherPostId,
      status: "queued", scheduledAt: new Date("2026-10-17T09:00:00.000Z"), updatedAt: now,
    },
  );
  platformPublishImpl = async ({ account }) => ({
    platform: account.platform,
    success: account.id === ownerAccountId,
    externalId: account.id === ownerAccountId ? "owner-published-id" : null,
    note: account.id === ownerAccountId ? "Published." : "Temporary platform error.",
  });

  await processDuePublishJobs(now);
  await processDuePublishJobs(new Date(now.getTime() + 5 * 60_000));

  assert.equal(platformPublishCalls.length, 2);
  assert.deepEqual(
    platformPublishCalls.map((call) => [call.userId, call.contentPieceId]),
    [[ownerId, ownerPostId], [otherId, otherPostId]],
  );
  assert.equal(rows.content_pieces.find((post) => post.id === ownerPostId).status, "PUBLISHED");
  assert.equal(rows.content_pieces.find((post) => post.id === otherPostId).status, "FAILED");
  assert.deepEqual(
    rows.publish_jobs.map((job) => job.status),
    ["published", "failed", "failed"],
  );
});

test("scheduled platforms without accounts are logged as successful simulated publishes", async () => {
  const now = new Date("2026-10-17T10:00:00.000Z");
  const simulatedPostId = "abababab-1212-4212-8212-abababababab";
  rows.users[0].platforms = ["instagram"];
  rows.content_pieces.push(defaults(tables.contentPiecesTable, {
    id: simulatedPostId,
    userId: ownerId,
    status: "SCHEDULED",
    title: "Simulated Instagram post",
    caption: "A Kampala business update.",
    platforms: ["instagram"],
    socialAccountIds: null,
    scheduledAt: new Date("2026-10-17T09:00:00.000Z"),
  }));
  rows.publish_jobs.push(defaults(tables.publishJobsTable, {
    id: "cdcdcdcd-1212-4212-8212-cdcdcdcdcdcd",
    userId: ownerId,
    contentPieceId: simulatedPostId,
    status: "queued",
    scheduledAt: new Date("2026-10-17T09:00:00.000Z"),
    updatedAt: now,
  }));

  await processDuePublishJobs(now);

  assert.equal(platformPublishCalls.length, 0);
  assert.equal(rows.content_pieces[0].status, "PUBLISHED");
  assert.equal(rows.publish_jobs[0].status, "published");
  const event = rows.analytics.find((item) => item.contentPieceId === simulatedPostId);
  assert.equal(event.status, "PUBLISHED_SIMULATED");
  assert.equal(event.platform, "instagram");
  assert.equal(event.source, "simulated");
  assert.match(event.note, /no connected account/i);
});

test("an interrupted publish attempt is finalized as failed and is not retried", async () => {
  const now = new Date("2026-10-17T10:00:00.000Z");
  const interruptedPostId = "88888888-8888-4888-8888-888888888888";
  rows.content_pieces.push({
    id: interruptedPostId,
    userId: ownerId,
    status: "SCHEDULED",
    title: "Interrupted post",
    scheduledAt: new Date("2026-10-17T09:00:00.000Z"),
  });
  rows.publish_jobs.push({
    id: "99999999-9999-4999-8999-999999999999",
    userId: ownerId,
    contentPieceId: interruptedPostId,
    status: "processing",
    scheduledAt: new Date("2026-10-17T09:00:00.000Z"),
    updatedAt: new Date(now.getTime() - 16 * 60_000),
  });

  await processDuePublishJobs(now);
  await processDuePublishJobs(new Date(now.getTime() + 5 * 60_000));

  assert.equal(platformPublishCalls.length, 0);
  assert.equal(rows.publish_jobs[0].status, "failed");
  assert.match(rows.publish_jobs[0].errorMessage, /not retried to avoid duplicate delivery/);
  assert.equal(rows.content_pieces[0].status, "FAILED");
});

test("stock alerts return only explicitly out-of-stock products from the signed-in account", async () => {
  rows.products.push(
    defaults(tables.productsTable, {
      id: "abababab-aaaa-4aaa-8aaa-abababababab",
      userId: ownerId,
      clientId: null,
      name: "Owner hoodie",
      stockQuantity: 0,
      isActive: true,
      updatedAt: new Date(),
    }),
    defaults(tables.productsTable, {
      id: "bcbcbcbc-bbbb-4bbb-8bbb-bcbcbcbcbcbc",
      userId: otherId,
      clientId: null,
      name: "Other hoodie",
      stockQuantity: 0,
      isActive: true,
      updatedAt: new Date(),
    }),
    defaults(tables.productsTable, {
      id: "cdcdcdcd-cccc-4ccc-8ccc-cdcdcdcdcdcd",
      userId: ownerId,
      clientId: null,
      name: "Untracked item",
      stockQuantity: null,
      isActive: true,
      updatedAt: new Date(),
    }),
  );
  const response = await request("/stock-alerts", "owner-token");
  assert.equal(response.status, 200);
  const alerts = await response.json();
  assert.deepEqual(alerts.map((item) => item.productName), ["Owner hoodie"]);
  assert.equal(alerts[0].stockQuantity, 0);
});

test("smart follow-up is a preview and never sends a message", async () => {
  const response = await request("/smart-followup", "owner-token", {
    method: "POST",
    body: JSON.stringify({ message: "How much does this product cost?" }),
  });
  assert.equal(response.status, 200);
  const preview = await response.json();
  assert.equal(preview.mode, "preview_only");
  assert.equal(preview.sendable, false);
  assert.match(preview.message, /current price and product details/i);
  assert.equal(rows.analytics.length, 0);
});

test("saved queue is isolated to the authenticated account", async () => {
  rows.content_pieces.push(
    defaults(tables.contentPiecesTable, {
      id: "dededede-dddd-4ddd-8ddd-dededededede",
      userId: ownerId,
      clientId: null,
      status: "SCHEDULED",
      title: "Owner scheduled post",
      scheduledAt: new Date("2026-10-19T06:00:00.000Z"),
    }),
    defaults(tables.contentPiecesTable, {
      id: "efefefef-eeee-4eee-8eee-efefefefefef",
      userId: otherId,
      clientId: null,
      status: "SCHEDULED",
      title: "Other scheduled post",
      scheduledAt: new Date("2026-10-19T06:00:00.000Z"),
    }),
  );
  const response = await request("/queue", "owner-token");
  assert.equal(response.status, 200);
  const queue = await response.json();
  assert.deepEqual(queue.map((post) => post.title), ["Owner scheduled post"]);
});

test("hook feedback rejects cross-account posts and updates one owner-scoped record", async () => {
  const feedbackPostId = "f1f1f1f1-1111-4111-8111-f1f1f1f1f1f1";
  rows.content_pieces.push(defaults(tables.contentPiecesTable, {
    id: feedbackPostId,
    userId: otherId,
    clientId: null,
    qualityReport: { smartHookPatternId: "question" },
  }));
  const foreign = await request("/hook-learn", "owner-token", {
    method: "POST",
    body: JSON.stringify({ contentPieceId: feedbackPostId, result: "effective" }),
  });
  assert.equal(foreign.status, 403);
  assert.equal(rows.optimization_logs.length, 0);

  rows.content_pieces[0].userId = ownerId;
  const first = await request("/hook-learn", "owner-token", {
    method: "POST",
    body: JSON.stringify({ contentPieceId: feedbackPostId, result: "effective" }),
  });
  assert.equal(first.status, 200);
  const second = await request("/hook-learn", "owner-token", {
    method: "POST",
    body: JSON.stringify({ contentPieceId: feedbackPostId, result: "not_effective" }),
  });
  assert.equal(second.status, 200);
  assert.equal(rows.optimization_logs.length, 1);
  assert.equal(rows.optimization_logs[0].userId, ownerId);
  assert.equal(rows.optimization_logs[0].afterValue.result, "not_effective");
});

test("smart generation saves a draft and records safe hook metadata", async () => {
  const response = await request("/smart-generate", "owner-token", {
    method: "POST",
    body: JSON.stringify({ topic: "New hoodie collection", language: "en" }),
  });
  assert.equal(response.status, 201);
  const post = await response.json();
  assert.equal(post.status, "DRAFT");
  assert.equal(post.smartEngine.selectedLanguage, "en");
  assert.equal(post.smartEngine.stockStatus, "not_tracked");
  assert.ok(post.smartEngine.hooks.length > 0);
  assert.equal(rows.content_pieces.length, 1);
  assert.equal(rows.optimization_logs[0].action, "smart_hook_used");
  assert.equal(rows.optimization_logs[0].userId, ownerId);
  assert.doesNotMatch(post.caption, /only 5 left|last chance/i);
});

test("confirmed zero stock creates a human-review inquiry without claiming availability or price", async () => {
  rows.products.push(defaults(tables.productsTable, {
    id: "abababab-1212-4212-8212-ababababab12",
    userId: ownerId,
    clientId: null,
    name: "Hoodie",
    description: "Saved product record",
    price: "35000.00",
    currency: "UGX",
    stockQuantity: 0,
    isActive: true,
  }));
  const response = await request("/posts/generate", "owner-token", {
    method: "POST",
    body: JSON.stringify({ topic: "Hoodie" }),
  });
  assert.equal(response.status, 201);
  const post = await response.json();
  assert.equal(post.qualityStatus, "HUMAN_REVIEW");
  assert.match(post.caption, /ask about availability/i);
  assert.doesNotMatch(post.caption, /35000|order now|shop now/i);
});
