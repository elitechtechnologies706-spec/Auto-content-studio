import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const [{ checkProviderStatus, generateContent }, { generateThumbnail }] = await Promise.all([
  import("../src/lib/dev-foundation/ai.ts"),
  import("../src/lib/dev-foundation/images.ts"),
]);

test("AI retries Gemini once, falls back to Groq, and returns the required content pack", async () => {
  let geminiAttempts = 0;
  let groqAttempts = 0;
  const fetcher = async (input) => {
    if (String(input).includes("generativelanguage.googleapis.com")) {
      geminiAttempts += 1;
      return new Response("{}", { status: 503 });
    }
    groqAttempts += 1;
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        captions: ["Caption A", "Caption B", "Caption C"],
        hashtags: Array.from({ length: 15 }, (_, index) => `#tag${index}`),
        keywords: ["one", "two", "three", "four", "five"],
        hook: "A verified opening",
        titles: ["Title A", "Title B", "Title C"],
        script_outline: "Open, explain, invite.",
        platforms: {
          facebook: "Facebook copy",
          instagram: "Instagram copy",
          tiktok: "TikTok copy",
          youtube: "YouTube copy",
          x: "X copy",
          linkedin: "LinkedIn copy",
          whatsapp: "WhatsApp copy",
        },
      }) } }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  const result = await generateContent("test video", {
    env: { GEMINI_API_KEY: "test-gemini-key", GROQ_API_KEY: "test-groq-key" },
    fetcher,
    retryDelayMs: 0,
  });

  assert.equal(geminiAttempts, 2);
  assert.equal(groqAttempts, 1);
  assert.equal(result.provider_used, "groq");
  assert.equal(result.status, "success");
  assert.equal(result.captions.length, 3);
  assert.equal(result.hashtags.length, 15);
  assert.equal(result.keywords.length, 5);
  assert.equal(result.titles.length, 3);
  assert.deepEqual(Object.keys(result.platforms), [
    "facebook", "instagram", "tiktok", "youtube", "x", "linkedin", "whatsapp",
  ]);
});

test("AI returns a useful local fallback without exposing provider errors", async () => {
  let calls = 0;
  const result = await generateContent("test video", {
    env: {},
    fetcher: async () => {
      calls += 1;
      throw new Error("should not call a provider");
    },
  });
  assert.equal(calls, 0);
  assert.equal(result.provider_used, "local");
  assert.equal(result.status, "fallback");
  assert.equal(result.captions.length, 3);
  assert.equal(result.hashtags.length, 15);
  assert.doesNotMatch(JSON.stringify(result), /should not call a provider/i);
});

test("Gemini 1.5 is tried when Gemini 2.0 returns 404", async () => {
  let primaryAttempts = 0;
  let fallbackAttempts = 0;
  const content = JSON.stringify({
    captions: ["A", "B", "C"],
    hashtags: Array.from({ length: 15 }, (_, index) => `#tag${index}`),
    keywords: ["one", "two", "three", "four", "five"],
    titles: ["A", "B", "C"],
  });
  const result = await generateContent("test video", {
    env: { GEMINI_API_KEY: "test-gemini-key" },
    retryDelayMs: 0,
    fetcher: async (input) => {
      if (String(input).includes("gemini-2.0-flash")) {
        primaryAttempts += 1;
        return new Response("not exposed", { status: 404 });
      }
      fallbackAttempts += 1;
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: content }] } }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  assert.equal(primaryAttempts, 2);
  assert.equal(fallbackAttempts, 1);
  assert.equal(result.provider_used, "gemini");
  assert.equal(result.status, "success");
});

test("Groq HTTP 401 returns the safe action message and keeps local fallback available", async () => {
  let attempts = 0;
  const result = await generateContent("test video", {
    env: { GROQ_API_KEY: "test-groq-key" },
    retryDelayMs: 0,
    fetcher: async () => {
      attempts += 1;
      return new Response("not exposed", { status: 401 });
    },
  });
  assert.equal(attempts, 2);
  assert.equal(result.provider_used, "local");
  assert.equal(result.status, "fallback");
  assert.equal(result.warning, "Groq key invalid - check Secrets");
  assert.doesNotMatch(JSON.stringify(result), /not exposed/i);
});

test("provider status reports model fallback, HTTP codes, and key presence only", async () => {
  const requests = [];
  const result = await checkProviderStatus({
    env: {
      GEMINI_API_KEY: "test-gemini-key",
      GROQ_API_KEY: "test-groq-key",
      POLLINATIONS_KEY: "test-pollinations-key",
    },
    fetcher: async (input) => {
      requests.push(String(input));
      if (String(input).endsWith("/models/gemini-2.0-flash")) {
        return new Response("not exposed", { status: 404 });
      }
      if (String(input).endsWith("/models/gemini-1.5-flash")) {
        return new Response("{}", { status: 200 });
      }
      return new Response("not exposed", { status: 401 });
    },
  });
  assert.deepEqual(result, {
    gemini: { status: "ok", status_code: 200 },
    groq: { status: "fail", status_code: 401 },
    pollinations: { configured: true },
    hf: { configured: false },
  });
  assert.equal(requests.length, 3);
  assert.ok(requests.every((url) => !url.includes("test-")));
});

test("six image variants retry Pollinations and use Hugging Face as the fallback", async () => {
  const directory = mkdtempSync(join(tmpdir(), "acs-image-provider-"));
  let pollinationsAttempts = 0;
  let huggingFaceAttempts = 0;
  const pngSignature = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const fetcher = async (input, init) => {
    if (String(input).startsWith("https://gen.pollinations.ai/")) {
      pollinationsAttempts += 1;
      assert.equal(new URL(String(input)).searchParams.has("key"), false);
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-pollinations-key");
      return new Response("provider unavailable", { status: 503 });
    }
    huggingFaceAttempts += 1;
    return new Response(pngSignature, { status: 200, headers: { "content-type": "image/png" } });
  };
  try {
    const result = await generateThumbnail("test video", "12345678-1234-1234-1234-123456789abc", "dev-workspace-1", directory, {
      env: { POLLINATIONS_KEY: "test-pollinations-key", HF_TOKEN: "test-hf-token" },
      fetcher,
      retryDelayMs: 0,
    });
    assert.equal(pollinationsAttempts, 12);
    assert.equal(huggingFaceAttempts, 6);
    assert.equal(result.images.length, 6);
    assert.equal(result.status, "success");
    assert.equal(result.provider_used, "huggingface");
    assert.deepEqual(
      result.images.map((image) => `${image.aspect_ratio}:${image.style}`).sort(),
      ["16:9:Bold", "16:9:Minimal", "1:1:Bold", "1:1:Minimal", "9:16:Bold", "9:16:Minimal"].sort(),
    );
    for (const image of result.images) {
      const bytes = readFileSync(join(directory, image.fileName));
      assert.deepEqual([...bytes], [...pngSignature]);
      assert.equal(image.provider, "huggingface");
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("image generation creates all six local placeholders when both providers are missing", async () => {
  const directory = mkdtempSync(join(tmpdir(), "acs-image-placeholder-"));
  let calls = 0;
  try {
    const result = await generateThumbnail("test video", "12345678-1234-1234-1234-123456789abc", "dev-workspace-1", directory, {
      env: {},
      fetcher: async () => {
        calls += 1;
        throw new Error("should not call a provider");
      },
    });
    assert.equal(calls, 0);
    assert.equal(result.status, "fallback");
    assert.equal(result.provider_used, "placeholder");
    assert.equal(result.images.length, 6);
    assert.ok(result.images.every((image) => image.mimeType === "image/svg+xml"));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
