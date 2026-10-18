import assert from "node:assert/strict";
import test from "node:test";
import { FreeAiUnavailableError, generateSupportReply } from "../src/lib/support-ai.ts";

test("free support AI fails explicitly when Groq is not configured", async () => {
  const previousKey = process.env.GROQ_API_KEY;
  const previousGeminiKey = process.env.GEMINI_API_KEY;
  const previousFetch = globalThis.fetch;
  delete process.env.GROQ_API_KEY;
  delete process.env.GEMINI_API_KEY;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("fetch should not run without a provider key");
  };

  try {
    await assert.rejects(
      generateSupportReply([{ role: "user", content: "How do I approve a post?" }]),
      FreeAiUnavailableError,
    );
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
    if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGeminiKey;
  }
});

test("free support AI calls Groq and returns its reply", async () => {
  const previousKey = process.env.GROQ_API_KEY;
  const previousGeminiKey = process.env.GEMINI_API_KEY;
  const previousModel = process.env.GROQ_MODEL;
  const previousFetch = globalThis.fetch;
  process.env.GROQ_API_KEY = "test-groq-key";
  delete process.env.GEMINI_API_KEY;
  process.env.GROQ_MODEL = "test-free-model";
  let requestUrl = "";
  let requestInit;
  globalThis.fetch = async (url, init) => {
    requestUrl = String(url);
    requestInit = init;
    return new Response(
      JSON.stringify({ choices: [{ message: { content: "Open Approvals and review the draft." } }] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  try {
    const reply = await generateSupportReply([
      { role: "user", content: "How do I approve a post?" },
    ]);
    assert.equal(requestUrl, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(requestInit.headers.authorization, "Bearer test-groq-key");
    assert.equal(JSON.parse(requestInit.body).model, "test-free-model");
    assert.equal(reply, "Open Approvals and review the draft.");
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
    if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGeminiKey;
    if (previousModel === undefined) delete process.env.GROQ_MODEL;
    else process.env.GROQ_MODEL = previousModel;
  }
});

test("free support AI defaults to the active free-tier replacement model", async () => {
  const previousKey = process.env.GROQ_API_KEY;
  const previousGeminiKey = process.env.GEMINI_API_KEY;
  const previousModel = process.env.GROQ_MODEL;
  const previousAiModel = process.env.AI_MODEL;
  const previousFetch = globalThis.fetch;
  process.env.GROQ_API_KEY = "test-groq-key";
  delete process.env.GEMINI_API_KEY;
  delete process.env.GROQ_MODEL;
  process.env.AI_MODEL = "llama-3.1-8b-instant";
  let requestedModel = "";
  globalThis.fetch = async (_url, init) => {
    requestedModel = JSON.parse(init.body).model;
    return new Response(
      JSON.stringify({ choices: [{ message: { content: "Hello." } }] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  try {
    await generateSupportReply([{ role: "user", content: "Say hello." }]);
    assert.equal(requestedModel, "llama-3.1-8b-instant");
  } finally {
    globalThis.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
    if (previousGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousGeminiKey;
    if (previousModel === undefined) delete process.env.GROQ_MODEL;
    else process.env.GROQ_MODEL = previousModel;
    if (previousAiModel === undefined) delete process.env.AI_MODEL;
    else process.env.AI_MODEL = previousAiModel;
  }
});
