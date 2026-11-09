import assert from "node:assert/strict";
import { test } from "node:test";
import {
  selectSupabaseRestRows,
  withSupabaseRestFallback,
} from "../src/lib/supabase-rest.ts";
import { getPublicDebugEnvironment } from "../src/routes/health.ts";

function createLog() {
  const entries = [];
  return {
    entries,
    info: (message) => entries.push(`INFO ${message}`),
    warn: (message) => entries.push(`WARN ${message}`),
  };
}

test("REST selection uses the server key and constrains media to one user and client", async () => {
  const log = createLog();
  let requestUrl;
  let requestHeaders;
  const rows = await selectSupabaseRestRows(
    "media_assets",
    {
      user_id: "eq.11111111-1111-4111-8111-111111111111",
      client_id: "eq.22222222-2222-4222-8222-222222222222",
      order: "used_count.asc,created_at.desc",
      limit: "200",
    },
    log,
    async (input, init) => {
      requestUrl = new URL(input);
      requestHeaders = new Headers(init?.headers);
      return new Response(JSON.stringify([{ id: "media-id" }]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
    {
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "test-only-not-a-real-key",
    },
  );

  assert.deepEqual(rows, [{ id: "media-id" }]);
  assert.equal(requestUrl.pathname, "/rest/v1/media_assets");
  assert.equal(requestUrl.searchParams.get("select"), "*");
  assert.equal(requestUrl.searchParams.get("user_id"), "eq.11111111-1111-4111-8111-111111111111");
  assert.equal(requestUrl.searchParams.get("client_id"), "eq.22222222-2222-4222-8222-222222222222");
  assert.equal(requestHeaders.get("apikey"), "test-only-not-a-real-key");
  assert.equal(requestHeaders.get("authorization"), "Bearer test-only-not-a-real-key");
  assert.deepEqual(log.entries, ["INFO SUPABASE_URL FOUND", "INFO SUPABASE_SERVICE_ROLE_KEY FOUND"]);
  assert.ok(!log.entries.join(" ").includes("test-only-not-a-real-key"));
});

test("REST selection logs missing key presence without issuing a request", async () => {
  const log = createLog();
  const rows = await selectSupabaseRestRows(
    "clients",
    { user_id: "eq.11111111-1111-4111-8111-111111111111" },
    log,
    async () => {
      assert.fail("REST fetch should not run without both server configuration values");
    },
    { SUPABASE_URL: "https://example.supabase.co" },
  );

  assert.equal(rows, null);
  assert.deepEqual(log.entries, ["INFO SUPABASE_URL FOUND", "INFO SUPABASE_SERVICE_ROLE_KEY MISSING"]);
});

test("REST is tried first and bypasses PostgreSQL when it succeeds", async () => {
  const log = createLog();
  let postgresCalled = false;
  const result = await withSupabaseRestFallback(
    async () => [{ id: "workspace-id" }],
    async () => {
      postgresCalled = true;
      throw new Error("The server does not support SSL connections");
    },
    log,
  );

  assert.deepEqual(result, [{ id: "workspace-id" }]);
  assert.equal(postgresCalled, false);
  assert.deepEqual(log.entries, ["INFO REST_OK"]);
});

test("REST failure falls back to PostgreSQL and exposes only sanitized diagnostics", async () => {
  const log = createLog();
  const diagnostics = [];
  const result = await withSupabaseRestFallback(
    async () => {
      throw new Error("SUPABASE_SERVICE_ROLE_KEY=fake-service-key-123 must never be returned");
    },
    async () => {
      throw new Error("Failed query: select * from clients params: 1: The server does not support SSL connections");
    },
    log,
    diagnostics,
  );

  assert.equal(result, null);
  assert.deepEqual(log.entries, ["WARN REST_FAILED", "WARN PG_FAILED"]);
  assert.ok(!JSON.stringify(diagnostics).includes("fake-service-key-123"));
  assert.deepEqual(diagnostics.map((entry) => entry.source), ["supabase_rest", "postgres"]);
  assert.match(diagnostics[1].message, /server does not support SSL/i);
  assert.ok(!diagnostics[1].message.includes("select *"));
  assert.ok(!diagnostics[1].message.includes("params"));
});

test("debug output reports presence and the database hostname without values", () => {
  const result = getPublicDebugEnvironment({
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_ANON_KEY: "fake-anon-value",
    SUPABASE_SERVICE_ROLE_KEY: "fake-service-value",
    DATABASE_URL: "postgresql://dbuser:fake-password@db.pooler.example:6543/postgres",
    SUPABASE_DB_URL: "postgresql://postgres.project@aws-0-eu-west-1.pooler.supabase.com:6543/postgres",
  });
  const serialized = JSON.stringify(result);

  assert.deepEqual(result, {
    SUPABASE_URL: "FOUND",
    SUPABASE_ANON_KEY: "FOUND",
    SUPABASE_SERVICE_ROLE_KEY: "FOUND",
    DATABASE_URL: "FOUND",
    SUPABASE_DB_URL: "FOUND",
    DATABASE_URL_HOST: "aws-0-eu-west-1.pooler.supabase.com",
  });
  assert.ok(!serialized.includes("fake"));
  assert.ok(!serialized.includes("postgresql://"));
});
