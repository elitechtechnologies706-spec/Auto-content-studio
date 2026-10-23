import assert from "node:assert/strict";
import { test } from "node:test";
import {
  selectSupabaseRestRows,
  withSupabaseRestFallback,
} from "../src/lib/supabase-rest.ts";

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

test("PostgreSQL failures use REST and emit only fixed status labels", async () => {
  const log = createLog();
  const result = await withSupabaseRestFallback(
    async () => {
      throw new Error("The server does not support SSL connections");
    },
    async () => [{ id: "workspace-id" }],
    log,
  );

  assert.deepEqual(result, [{ id: "workspace-id" }]);
  assert.deepEqual(log.entries, ["WARN PG_FAILED", "INFO REST_OK"]);
});

test("REST failures return null and do not expose provider error details", async () => {
  const log = createLog();
  const result = await withSupabaseRestFallback(
    async () => {
      throw new Error("SSL error with a fake credential that must never be logged");
    },
    async () => {
      throw new Error("fake service key must never be logged");
    },
    log,
  );

  assert.equal(result, null);
  assert.deepEqual(log.entries, ["WARN PG_FAILED", "WARN REST_FAILED"]);
  assert.ok(!log.entries.join(" ").includes("credential"));
  assert.ok(!log.entries.join(" ").includes("service key"));
});
