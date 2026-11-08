import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";

const sandboxDir = mkdtempSync(join(tmpdir(), "acs-dev-foundation-"));
const databasePath = join(sandboxDir, "foundation.sqlite");
process.env.NODE_ENV = "development";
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

test("foundation helpers sanitize input, retry failures, and rate-limit generation", async () => {
  assert.equal(devUtils.sanitizeTopic("  New\nshoes\u0000 today  "), "New shoes today");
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
    assert.equal((await fetch(`${baseUrl}/generate`, { method: "POST" })).status, 404);
  } finally {
    delete process.env.NETLIFY;
  }
});
