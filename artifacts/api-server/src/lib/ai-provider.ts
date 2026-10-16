export type AiResult<T> =
  | { configured: false }
  | { configured: true; data: T };

const OPENAI_MODEL = process.env.OPENAI_MODEL || "gpt-5-mini";

function isConfigured(): boolean {
  return Boolean(
    process.env.AI_INTEGRATIONS_OPENAI_BASE_URL &&
      process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
  );
}

async function getOpenAiClient() {
  if (!isConfigured()) return null;
  const integration = await import("@workspace/integrations-openai-ai-server");
  return integration.openai;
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

export async function generateText(
  systemPrompt: string,
  userPrompt: string,
): Promise<AiResult<string>> {
  const client = await getOpenAiClient();
  if (!client) return { configured: false };

  const response = await withRetry(() =>
    client.chat.completions.create({
      model: OPENAI_MODEL,
      max_completion_tokens: 1200,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  );
  const text = response.choices[0]?.message.content;
  if (!text) throw new Error("OpenAI returned an empty response.");
  return { configured: true, data: text };
}

export async function generateStructured<T>(
  systemPrompt: string,
  userPrompt: string,
  parse: (value: unknown) => T,
): Promise<AiResult<T>> {
  const client = await getOpenAiClient();
  if (!client) return { configured: false };

  const response = await withRetry(() =>
    client.chat.completions.create({
      model: OPENAI_MODEL,
      max_completion_tokens: 2200,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  );
  const text = response.choices[0]?.message.content;
  if (!text) throw new Error("OpenAI returned an empty structured response.");
  return { configured: true, data: parse(JSON.parse(text) as unknown) };
}
