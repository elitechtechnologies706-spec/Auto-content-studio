import assert from "node:assert/strict";
import { test } from "node:test";
import { getEnvironmentHealth } from "../src/routes/health.ts";

const keys = [
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_KEY",
  "SUPABASE_DB_URL",
  "DATABASE_URL",
  "VITE_SUPABASE_URL",
  "VITE_SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SESSION_SECRET",
  "JWT_SECRET",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "CLOUDINARY_UPLOAD_PRESET",
  "VITE_GOOGLE_CLIENT_ID",
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
];

test("environment health reports the requested variables without exposing values", () => {
  const original = new Map(keys.map((key) => [key, process.env[key]]));
  try {
    for (const key of keys) process.env[key] = `test-${key}`;
    const complete = getEnvironmentHealth();

    assert.equal(complete.all_ready, true);
    assert.deepEqual(complete.supabase, {
      url: true,
      key: true,
      db_url: true,
      database_url: true,
      vite_url: true,
      anon_key: true,
      service_role: true,
    });
    assert.deepEqual(complete.runtime_environment, {
      SUPABASE_URL: true,
      SUPABASE_ANON_KEY: true,
      SUPABASE_KEY: true,
      VITE_SUPABASE_URL: true,
      VITE_SUPABASE_ANON_KEY: true,
      NEXT_PUBLIC_SUPABASE_URL: true,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: true,
      SUPABASE_SERVICE_ROLE_KEY: true,
      DATABASE_URL: true,
      SUPABASE_DB_URL: true,
      SESSION_SECRET: true,
      JWT_SECRET: true,
      CLOUDINARY_CLOUD_NAME: true,
      CLOUDINARY_API_KEY: true,
      CLOUDINARY_API_SECRET: true,
    });
    assert.deepEqual(complete.cloudinary, {
      cloud_name: true,
      api_key: true,
      api_secret: true,
      upload_preset: true,
    });
    assert.deepEqual(complete.google, { client_id: true });
    assert.deepEqual(complete.ai, { gemini_api_key: true, groq_api_key: true });
    assert.equal(JSON.stringify(complete).includes("test-"), false);

    delete process.env.GROQ_API_KEY;
    const incomplete = getEnvironmentHealth();
    assert.equal(incomplete.ai.groq_api_key, false);
    assert.equal(incomplete.all_ready, true);

    delete process.env.CLOUDINARY_API_SECRET;
    assert.equal(getEnvironmentHealth().all_ready, false);
  } finally {
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
