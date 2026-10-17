export type AiResult<T> =
  | { configured: false }
  | { configured: true; data: T };

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const TEXT_MODEL = process.env.AI_MODEL || "llama-3.1-8b-instant";
const VISION_MODEL =
  process.env.GROQ_VISION_MODEL || "meta-llama/llama-4-scout-17b-16e-instruct";

function isConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY);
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
  const text = await requestGroq(TEXT_MODEL, [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ]);
  return { configured: true, data: text };
}

export async function analyzeImage(imageDataUrl: string): Promise<AiResult<string>> {
  if (!isConfigured()) return { configured: false };
  const text = await requestGroq(VISION_MODEL, [
    {
      role: "system",
      content: [
        "Describe only what is visibly present in the supplied image.",
        "Identify people, clothing, actions, objects, setting, visible location clues, lighting, and mood.",
        "Do not infer a location, identity, event, or cultural detail that is not visibly supported.",
        "Do not transcribe phone numbers, WhatsApp links, or private contact details visible in the media.",
        "Return a concise factual description, not a caption or hashtags.",
      ].join(" "),
    },
    {
      role: "user",
      content: [
        { type: "text", text: "What is actually visible in this media frame?" },
        { type: "image_url", image_url: { url: imageDataUrl, detail: "high" } },
      ],
    },
  ]);
  return { configured: true, data: text.trim() };
}

export async function generateStructured<T>(
  systemPrompt: string,
  userPrompt: string,
  parse: (value: unknown) => T,
): Promise<AiResult<T>> {
  if (!isConfigured()) return { configured: false };
  const text = await requestGroq(TEXT_MODEL, [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ], { type: "json_object" });
  return { configured: true, data: parse(JSON.parse(text) as unknown) };
}
