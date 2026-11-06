import { readFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

const ENV_NAMES = [
  "META_APP_ID",
  "META_APP_SECRET",
  "META_REDIRECT_URI",
  "INSTAGRAM_ACCESS_TOKEN",
  "FACEBOOK_PAGE_ACCESS_TOKEN",
  "FACEBOOK_PAGE_ID",
  "TIKTOK_CLIENT_KEY",
  "TIKTOK_CLIENT_SECRET",
  "WHATSAPP_TOKEN",
  "WHATSAPP_PHONE_NUMBER_ID",
  "DATABASE_URL",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "OPENAI_API_KEY",
];

const LIVE_API_ENABLED = process.argv.includes("--live-api");
const databasePath = resolve(
  "artifacts/api-server/.dev-sandbox/social-config-checks.sqlite",
);
const runId = randomUUID();
const checkedAt = new Date().toISOString();

function readDotEnv() {
  let content = "";
  try {
    content = readFileSync(resolve(".env"), "utf8");
  } catch {
    return {};
  }

  const values = {};
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || match[1].startsWith("#")) continue;
    let value = match[2];
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/^\s*#.*$/, "").replace(/\s+#.*$/, "").trim();
    }
    values[match[1]] = value;
  }
  return values;
}

const dotenvValues = readDotEnv();
const envValue = (name) => process.env[name]?.trim() || dotenvValues[name]?.trim() || "";
const statusRows = ENV_NAMES.map((name) => ({
  check_name: name,
  result: envValue(name) ? "FOUND" : "MISSING",
  status_code: null,
}));

async function probe(checkName, url, options = {}) {
  let statusCode = null;
  let result = "FAIL";
  try {
    const response = await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(12000),
      redirect: "error",
    });
    statusCode = response.status;
    result = response.ok ? "PASS" : "FAIL";
    if (response.body) await response.body.cancel().catch(() => {});
  } catch {
    // No exception text, URL, headers, or response body is persisted.
  }
  statusRows.push({ check_name: checkName, result, status_code: statusCode });
}

async function runLiveApiChecks() {
  const version = "v26.0";

  if (envValue("INSTAGRAM_ACCESS_TOKEN")) {
    await probe(
      "Instagram API",
      `https://graph.facebook.com/${version}/me?fields=id`,
      { headers: { Authorization: `Bearer ${envValue("INSTAGRAM_ACCESS_TOKEN")}` } },
    );
  }

  if (envValue("FACEBOOK_PAGE_ACCESS_TOKEN") && envValue("FACEBOOK_PAGE_ID")) {
    await probe(
      "Facebook Page API",
      `https://graph.facebook.com/${version}/${encodeURIComponent(envValue("FACEBOOK_PAGE_ID"))}?fields=id`,
      { headers: { Authorization: `Bearer ${envValue("FACEBOOK_PAGE_ACCESS_TOKEN")}` } },
    );
  }

  if (envValue("WHATSAPP_TOKEN") && envValue("WHATSAPP_PHONE_NUMBER_ID")) {
    await probe(
      "WhatsApp Business API",
      `https://graph.facebook.com/${version}/${encodeURIComponent(envValue("WHATSAPP_PHONE_NUMBER_ID"))}?fields=id`,
      { headers: { Authorization: `Bearer ${envValue("WHATSAPP_TOKEN")}` } },
    );
  }

  const supabaseUrl = envValue("SUPABASE_URL").replace(/\/+$/, "");
  const serviceRoleKey = envValue("SUPABASE_SERVICE_ROLE_KEY");
  if (supabaseUrl && serviceRoleKey) {
    await probe("Supabase REST API", `${supabaseUrl}/rest/v1/`, {
      method: "HEAD",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
    });
  }
}

if (LIVE_API_ENABLED) await runLiveApiChecks();

mkdirSync(dirname(databasePath), { recursive: true });
const database = new DatabaseSync(databasePath);
try {
  database.exec(`
    CREATE TABLE IF NOT EXISTS social_config_check_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL,
      check_name TEXT NOT NULL,
      result TEXT NOT NULL CHECK (result IN ('FOUND', 'MISSING', 'PASS', 'FAIL')),
      status_code INTEGER,
      checked_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS social_config_check_results_run_id_idx
      ON social_config_check_results (run_id, id);
  `);

  const insert = database.prepare(`
    INSERT INTO social_config_check_results
      (run_id, check_name, result, status_code, checked_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const transaction = database.transaction((rows) => {
    for (const row of rows) {
      insert.run(runId, row.check_name, row.result, row.status_code, checkedAt);
    }
  });
  transaction(statusRows);
} finally {
  database.close();
}
