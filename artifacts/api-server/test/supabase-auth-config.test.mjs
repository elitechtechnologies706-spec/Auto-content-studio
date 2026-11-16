import assert from "node:assert/strict";
import { test } from "node:test";
import { getSupabaseConfig } from "../src/lib/supabase-auth.ts";

const envKeys = [
  "SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "VITE_SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_KEY",
  "VITE_SUPABASE_ANON_KEY",
];

function withCleanSupabaseEnv(run) {
  const original = new Map(envKeys.map((key) => [key, process.env[key]]));
  for (const key of envKeys) delete process.env[key];
  try {
    run();
  } finally {
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("Supabase auth accepts the URL and anon-key names configured in Netlify", () => {
  withCleanSupabaseEnv(() => {
    process.env.VITE_SUPABASE_URL = "https://project.supabase.co";
    process.env.SUPABASE_ANON_KEY = "publishable-key";

    assert.deepEqual(getSupabaseConfig(), {
      url: "https://project.supabase.co",
      key: "publishable-key",
    });
  });
});

test("Supabase auth accepts the NEXT_PUBLIC aliases used by Netlify builds", () => {
  withCleanSupabaseEnv(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "publishable-key";

    assert.deepEqual(getSupabaseConfig(), {
      url: "https://project.supabase.co",
      key: "publishable-key",
    });
  });
});

test("Supabase auth keeps supporting the existing server key names", () => {
  withCleanSupabaseEnv(() => {
    process.env.SUPABASE_URL = "https://project.supabase.co/";
    process.env.SUPABASE_KEY = "server-anon-key";
    process.env.VITE_SUPABASE_ANON_KEY = "browser-anon-key";

    assert.deepEqual(getSupabaseConfig(), {
      url: "https://project.supabase.co",
      key: "server-anon-key",
    });
  });
});
