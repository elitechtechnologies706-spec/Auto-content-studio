import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isSocialProviderConfigured,
  missingSocialOAuthConfiguration,
  missingSocialOAuthCredentials,
  socialPlatform,
  startSocialOAuth,
} from "../src/lib/social-oauth.ts";

const testCredentials = {
  SESSION_SECRET: "test-session-secret",
  FACEBOOK_APP_ID: "test-facebook-id",
  FACEBOOK_APP_SECRET: "test-facebook-secret",
  INSTAGRAM_APP_ID: "test-instagram-id",
  INSTAGRAM_APP_SECRET: "test-instagram-secret",
  TIKTOK_CLIENT_KEY: "test-tiktok-key",
  TIKTOK_CLIENT_SECRET: "test-tiktok-secret",
  GOOGLE_CLIENT_ID: "test-google-id",
  GOOGLE_CLIENT_SECRET: "test-google-secret",
  TWITTER_API_KEY: "test-twitter-key",
  TWITTER_API_SECRET: "test-twitter-secret",
  LINKEDIN_CLIENT_ID: "test-linkedin-id",
  LINKEDIN_CLIENT_SECRET: "test-linkedin-secret",
  META_APP_ID: "test-meta-id",
  META_APP_SECRET: "test-meta-secret",
  PINTEREST_APP_ID: "test-pinterest-id",
  PINTEREST_APP_SECRET: "test-pinterest-secret",
};
const callbackPaths = {
  facebook: "facebook",
  instagram: "instagram",
  tiktok: "tiktok",
  youtube: "youtube",
  x: "twitter",
  linkedin: "linkedin",
  threads: "threads",
  pinterest: "pinterest",
};
const authorizationHosts = {
  facebook: "www.facebook.com",
  instagram: "www.facebook.com",
  tiktok: "www.tiktok.com",
  youtube: "accounts.google.com",
  x: "twitter.com",
  linkedin: "www.linkedin.com",
  threads: "www.threads.net",
  pinterest: "www.pinterest.com",
};

test("all configured providers start OAuth with the exact platform callback URL", () => {
  const previousValues = new Map(Object.keys(testCredentials).map((key) => [key, process.env[key]]));
  Object.assign(process.env, testCredentials);
  try {
    for (const [platform, callbackSuffix] of Object.entries(callbackPaths)) {
      assert.equal(isSocialProviderConfigured(platform), true, `${platform} should be configured`);
      assert.deepEqual(missingSocialOAuthCredentials(platform), []);

      let cookie;
      const authorizationUrl = startSocialOAuth(
        { secure: true },
        { cookie: (_name, value, options) => { cookie = { value, options }; } },
        "11111111-1111-4111-8111-111111111111",
        platform,
      );
      assert.ok(authorizationUrl, `${platform} should return an authorization URL`);
      const parsed = new URL(authorizationUrl);
      assert.equal(parsed.hostname, authorizationHosts[platform]);
      assert.equal(
        parsed.searchParams.get("redirect_uri"),
        `https://autocontentstudio.site/api/auth/callback/${callbackSuffix}`,
      );
      assert.ok(parsed.searchParams.get("state"));
      assert.ok(cookie);
      assert.equal(cookie.options.httpOnly, true);
      assert.equal(cookie.options.path, "/api/auth/callback");
      assert.equal(JSON.parse(cookie.value).platform, platform);
    }
  } finally {
    for (const [key, value] of previousValues) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("missing provider or token-encryption secrets prevent an OAuth start and list names only", () => {
  const keys = [
    "SESSION_SECRET",
    "SUPABASE_SERVICE_ROLE_KEY",
    "PINTEREST_APP_ID",
    "PINTEREST_CLIENT_ID",
    "PINTEREST_APP_SECRET",
    "PINTEREST_CLIENT_SECRET",
  ];
  const previousValues = new Map(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  try {
    const missing = missingSocialOAuthConfiguration("pinterest");
    assert.ok(missing.includes("PINTEREST_APP_ID"));
    assert.ok(missing.includes("PINTEREST_APP_SECRET"));
    assert.ok(missing.some((key) => key.includes("SESSION_SECRET")));
    assert.equal(isSocialProviderConfigured("pinterest"), false);
    assert.equal(
      startSocialOAuth(
        { secure: true },
        { cookie: () => undefined },
        "11111111-1111-4111-8111-111111111111",
        "pinterest",
      ),
      null,
    );
  } finally {
    for (const [key, value] of previousValues) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("the legacy Twitter callback segment resolves to the X connection", () => {
  assert.equal(socialPlatform("twitter"), "x");
});
