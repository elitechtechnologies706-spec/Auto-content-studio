import { logger } from "./logger";

export type AiResult<T> =
  | { configured: false }
  | { configured: true; data: T };

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-1.5-flash";
function groqTextModel(): string {
  return process.env.GROQ_MODEL || process.env.AI_MODEL || "llama-3.1-8b-instant";
}
const VISION_MODEL =
  process.env.GROQ_VISION_MODEL || "meta-llama/llama-4-scout-17b-16e-instruct";

function isConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY);
}

function getErrorStatus(error: unknown): number | null {
  return error && typeof error === "object" && "status" in error
    ? Number((error as { status?: unknown }).status) || null
    : null;
}

async function requestGemini(
  systemPrompt: string,
  userPrompt: string,
  options: { json?: boolean; imageDataUrl?: string } = {},
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Gemini is not configured.");

  const parts: Array<Record<string, unknown>> = [{ text: userPrompt }];
  if (options.imageDataUrl) {
    const match = options.imageDataUrl.match(/^data:([^;,]+);base64,([\s\S]+)$/);
    if (!match) throw new Error("The image could not be prepared for Gemini.");
    parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
  }

  const response = await withRetry(() =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": apiKey,
      },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts }],
        generationConfig: {
          maxOutputTokens: 8192,
          ...(options.json ? { responseMimeType: "application/json" } : {}),
        },
      }),
    }).then(async (result) => {
      if (!result.ok) {
        const detail = (await result.text()).slice(0, 600).replaceAll(apiKey, "[redacted]");
        const error = new Error(`Gemini returned ${result.status}: ${detail}`) as Error & { status: number };
        error.status = result.status;
        throw error;
      }
      return result.json() as Promise<{
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      }>;
    }),
  );
  const text = response.candidates?.[0]?.content?.parts
    ?.map((part) => part.text ?? "")
    .join("")
    .trim();
  if (!text) throw new Error("Gemini returned an empty response.");
  return text;
}

async function withProviderFallback<T>(
  operation: string,
  primary: () => Promise<T>,
  fallback: () => Promise<T>,
): Promise<AiResult<T>> {
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasGroq = Boolean(process.env.GROQ_API_KEY);
  if (!hasGemini && !hasGroq) return { configured: false };

  let primaryError: unknown;
  if (hasGemini) {
    try {
      return { configured: true, data: await primary() };
    } catch (error) {
      primaryError = error;
      logger.warn(
        { provider: "gemini", operation, status: getErrorStatus(error), model: GEMINI_MODEL },
        "Gemini request failed; trying the Groq fallback.",
      );
    }
  }

  if (hasGroq) {
    try {
      return { configured: true, data: await fallback() };
    } catch (error) {
      logger.warn(
        { provider: "groq", operation, status: getErrorStatus(error) },
        "Groq fallback request failed.",
      );
      const fallbackMessage = error instanceof Error ? error.message : "unknown provider error";
      const primaryMessage = primaryError instanceof Error ? primaryError.message : null;
      throw new Error(
        [primaryMessage, fallbackMessage].filter(Boolean).join(" | ").slice(0, 900),
      );
    }
  }

  throw primaryError instanceof Error ? primaryError : new Error("Gemini request failed.");
}

async function withRetry<T>(call: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await call();
    } catch (error) {
      lastError = error;
      const status =
        error && typeof error === "object" && "status" in error
          ? Number(error.status)
          : 0;
      if (attempt === 2 || (status !== 429 && status < 500)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 350 * 2 ** attempt));
    }
  }
  throw lastError;
}

async function requestGroq(
  model: string,
  messages: Array<Record<string, unknown>>,
  responseFormat?: { type: "json_object" },
): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error("Groq is not configured.");
  const response = await withRetry(() =>
    fetch(GROQ_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        model,
        max_tokens: 8192,
        ...(responseFormat ? { response_format: responseFormat } : {}),
        messages,
      }),
    }).then(async (result) => {
      if (!result.ok) {
        const detail = (await result.text()).slice(0, 1000);
        const error = new Error(`Groq returned ${result.status}: ${detail}`) as Error & { status: number };
        error.status = result.status;
        throw error;
      }
      return result.json() as Promise<{
        choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
      }>;
    }),
  );
  const content = response.choices?.[0]?.message?.content;
  const text = Array.isArray(content)
    ? content.map((part) => part.text ?? "").join("")
    : content;
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("Groq returned an empty response.");
  }
  return text.trim();
}

export async function generateText(
  systemPrompt: string,
  userPrompt: string,
): Promise<AiResult<string>> {
  if (!isConfigured()) return { configured: false };
  return withProviderFallback(
    "text",
    () => requestGemini(systemPrompt, userPrompt),
    () => requestGroq(groqTextModel(), [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ]),
  );
}

export async function analyzeImage(imageDataUrl: string): Promise<AiResult<string>> {
  if (!isConfigured()) return { configured: false };
  const systemPrompt = [
        "Describe only what is visibly present in the supplied image.",
        "Identify people, clothing, actions, objects, setting, visible location clues, lighting, and mood.",
        "Do not infer a location, identity, event, or cultural detail that is not visibly supported.",
        "Do not transcribe phone numbers, WhatsApp links, or private contact details visible in the media.",
        "Return a concise factual description, not a caption or hashtags.",
  ].join(" ");
  const userPrompt = "What is actually visible in this media frame?";
  return withProviderFallback(
    "vision",
    () => requestGemini(systemPrompt, userPrompt, { imageDataUrl }),
    () => requestGroq(VISION_MODEL, [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: [
          { type: "text", text: userPrompt },
          { type: "image_url", image_url: { url: imageDataUrl, detail: "high" } },
        ],
      },
    ]),
  );
}

export async function generateStructured<T>(
  systemPrompt: string,
  userPrompt: string,
  parse: (value: unknown) => T,
): Promise<AiResult<T>> {
  if (!isConfigured()) return { configured: false };
  return withProviderFallback(
    "structured",
    async () => parse(JSON.parse(await requestGemini(systemPrompt, userPrompt, { json: true })) as unknown),
    async () => parse(JSON.parse(await requestGroq(groqTextModel(), [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ], { type: "json_object" })) as unknown),
  );
}
