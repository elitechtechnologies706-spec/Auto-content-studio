import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";

const sandboxDir = mkdtempSync(join(tmpdir(), "acs-dev-foundation-"));
const databasePath = join(sandboxDir, "foundation.sqlite");
process.env.NODE_ENV = "test";
process.env.ACS_DEV_SANDBOX_ENABLED = "true";
process.env.ACS_DEV_SANDBOX_PATH = databasePath;
delete process.env.NETLIFY;
for (const key of ["GEMINI_API_KEY", "GROQ_API_KEY", "HF_TOKEN", "POLLINATIONS_KEY", "META_PAGE_ID", "META_PAGE_TOKEN"]) {
  process.env[key] = "";
}

const [{ default: devSandboxRouter }, { DatabaseSync }, devUtils] = await Promise.all([
  import("../src/routes/dev-sandbox.ts"),
  import("node:sqlite"),
  import("../src/lib/dev-foundation/utils.ts"),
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
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  rmSync(sandboxDir, { recursive: true, force: true });
});

test("public local health reports only key presence and SQLite readiness", async () => {
  const response = await fetch(`${baseUrl}/health`);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.status, "ok");
  assert.equal(data.db_status, "ok");
  assert.deepEqual(data.keys_present, {
    GEMINI_API_KEY: false,
    GROQ_API_KEY: false,
    HF_TOKEN: false,
    POLLINATIONS_KEY: false,
    META_PAGE_ID: false,
    META_PAGE_TOKEN: false,
  });
  assert.doesNotMatch(JSON.stringify(data), /secret|token-value/i);
});

test("the local SQLite sandbox is not exposed to a normal development preview", async () => {
  process.env.NODE_ENV = "development";
  const health = await fetch(`${baseUrl}/health`);
  const generate = await fetch(`${baseUrl}/generate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ topic: "test video" }),
  });
  assert.equal(health.status, 404);
  assert.equal(generate.status, 404);
  process.env.NODE_ENV = "test";
});

test("DEV provider status exposes only status codes and provider configuration", async () => {
  const response = await fetch(`${baseUrl}/dev/provider-status`);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(data, {
    gemini: { status: "fail", status_code: 0 },
    groq: { status: "fail", status_code: 0 },
    pollinations: { configured: false },
    hf: { configured: false },
  });
  assert.doesNotMatch(JSON.stringify(data), /key|secret|token-value/i);
});

test("foundation helpers sanitize input, retry failures, and rate-limit generation", async () => {
  assert.equal(devUtils.sanitizeTopic("  New\nshoes\u0000 today  "), "New shoes today");
  assert.equal(devUtils.sanitizeTopic("x".repeat(510)).length, 500);
  let attempts = 0;
  const retried = await devUtils.retry(async () => {
    attempts += 1;
    if (attempts === 1) throw new Error("temporary");
    return "ready";
  }, 2, 1);
  assert.equal(retried, "ready");
  assert.equal(attempts, 2);
  const limiterKey = `foundation-test-${Date.now()}`;
  assert.equal(devUtils.allowRateLimitedRequest(limiterKey, { limit: 2, now: 100 }), true);
  assert.equal(devUtils.allowRateLimitedRequest(limiterKey, { limit: 2, now: 101 }), true);
  assert.equal(devUtils.allowRateLimitedRequest(limiterKey, { limit: 2, now: 102 }), false);
});

test("unauthenticated local generation returns captions and six safe thumbnails, then persists full history", async () => {
  const response = await fetch(`${baseUrl}/generate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ topic: "New shoes" }),
  });
  const data = await response.json();
  assert.equal(response.status, 201);
  assert.equal(data.generation.topic, "New shoes");
  assert.equal(data.generation.ai.captions.length, 3);
  assert.match(data.generation.ai.captions[0], /New shoes/);
  assert.equal(data.generation.ai.hashtags.length, 15);
  assert.equal(data.generation.ai.keywords.length, 5);
  assert.equal(data.generation.ai.titles.length, 3);
  assert.equal(data.generation.ai.provider_used, "local");
  assert.equal(data.generation.ai.status, "fallback");
  assert.equal(Object.keys(data.generation.ai.platforms).length, 7);
  assert.equal(data.generation.images.images.length, 6);
  assert.equal(data.generation.images.status, "fallback");
  assert.ok(data.generation.images.images.every((image) => image.status === "placeholder"));

  const generatedImageResponse = await fetch(new URL(data.generation.images.images[0].url, baseUrl));
  assert.equal(generatedImageResponse.status, 200);
  assert.match(generatedImageResponse.headers.get("content-type"), /image\/svg\+xml/);

  const historyResponse = await fetch(`${baseUrl}/dev-sandbox/history`);
  const history = await historyResponse.json();
  assert.equal(historyResponse.status, 200);
  assert.equal(history.generations.length, 1);
  assert.equal(history.generations[0].id, data.generation.id);
  assert.equal(history.generations[0].images.images.length, 6);
  const historyPath = join(sandboxDir, "history.json");
  assert.equal(existsSync(historyPath), true);
  assert.equal(JSON.parse(readFileSync(historyPath, "utf8"))[0].id, data.generation.id);
  assert.equal(JSON.parse(readFileSync(historyPath, "utf8"))[0].result.ai.captions.length, 3);

  const db = new DatabaseSync(databasePath);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name);
  assert.ok(tables.includes("dev_generations"));
  assert.ok(tables.includes("dev_schedules"));
  assert.ok(tables.includes("dev_posts"));
  assert.ok(tables.includes("dev_analytics"));
  const events = db.prepare("SELECT COUNT(*) AS count FROM dev_analytics WHERE event_type = 'generation'").get();
  assert.equal(events.count, 1);
  db.close();
});

test("health and generation routes disappear outside the local isolated DEV sandbox", async () => {
  process.env.NETLIFY = "true";
  try {
    assert.equal((await fetch(`${baseUrl}/health`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/dev/provider-status`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/generate`, { method: "POST" })).status, 404);
    assert.equal((await fetch(`${baseUrl}/history`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/templates`)).status, 404);
  } finally {
    delete process.env.NETLIFY;
  }
});

test("content tools support bulk, calendar, series, history, scheduling and local-only Post Now", async () => {
  const post = (path, body) => fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const generatedResponse = await post("/generate", { topic: "Test video", language: "English", includeEmoji: false });
  assert.equal(generatedResponse.status, 201);
  const generated = (await generatedResponse.json()).generation;
  const answerWords = generated.ai.aeo.direct_answer.split(/\s+/).length;
  assert.ok(answerWords >= 40 && answerWords <= 60);
  assert.equal(generated.ai.aeo.faqs.length, 3);
  assert.equal(generated.ai.aeo.people_also_ask.length, 5);
  assert.ok(generated.ai.seo.title.length < 60);
  assert.ok(generated.ai.seo.meta_description.length < 155);
  assert.equal(generated.ai.seo.primary_keywords.length, 5);
  assert.equal(generated.ai.seo.long_tail_keywords.length, 5);
  assert.equal(generated.ai.seo.blog_paragraph.split(/\s+/).length, 150);
  assert.equal(generated.ai.viral.hooks.controversial_safe.length > 0, true);
  assert.equal(generated.ai.sales.objections.length, 3);
  assert.equal(generated.ai.competitor.repurposed_posts.length, 7);

  const bulkResponse = await post("/generate-bulk", { topics: ["Bulk one", "Bulk two", "Bulk three"] });
  const bulk = await bulkResponse.json();
  assert.equal(bulkResponse.status, 201);
  assert.equal(bulk.generations.length, 3);

  const calendarResponse = await post("/generate-calendar", { niche: "Education", days: 3 });
  const calendar = await calendarResponse.json();
  assert.equal(calendarResponse.status, 201);
  assert.equal(calendar.entries.length, 3);
  const seriesResponse = await post("/generate-series", { topic: "Test video", days: 7 });
  const series = await seriesResponse.json();
  assert.equal(seriesResponse.status, 201);
  assert.equal(series.entries.length, 7);

  const templateResponse = await fetch(`${baseUrl}/templates`);
  assert.equal(templateResponse.status, 200);
  assert.ok((await templateResponse.json()).templates.length >= 7);
  const historyResponse = await fetch(`${baseUrl}/history?q=Test`);
  const history = await historyResponse.json();
  assert.equal(historyResponse.status, 200);
  assert.ok(history.generations.some((entry) => entry.id === generated.id));
  assert.equal((await fetch(`${baseUrl}/history/${generated.id}`)).status, 200);

  const regeneratedResponse = await post("/regenerate", { id: generated.id });
  assert.equal(regeneratedResponse.status, 201);
  const regenerated = (await regeneratedResponse.json()).generation;

  const scheduleResponse = await post("/schedule", {
    generationId: generated.id,
    scheduledAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  });
  assert.equal(scheduleResponse.status, 201);
  const scheduleAllResponse = await post("/schedule-all", {
    generationIds: [regenerated.id],
    startAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
  });
  assert.equal(scheduleAllResponse.status, 201);
  const schedules = await (await fetch(`${baseUrl}/schedules`)).json();
  assert.ok(schedules.schedules.length >= 2);

  const previewResponse = await post("/post-now", { generationId: generated.id });
  const preview = await previewResponse.json();
  assert.equal(previewResponse.status, 201);
  assert.equal(preview.publish.status, "preview_only");
  assert.match(preview.publish.message, /no external post was sent/i);
  assert.equal((await fetch(`${baseUrl}/stats`)).status, 200);
  const trends = await (await fetch(`${baseUrl}/trends?niche=Education`)).json();
  assert.equal(trends.live_data, false);

  const deleted = await fetch(`${baseUrl}/history/${regenerated.id}`, { method: "DELETE" });
  assert.equal(deleted.status, 200);
  assert.equal((await fetch(`${baseUrl}/history/${regenerated.id}`)).status, 404);
});
