const OPTIONAL_DEV_KEYS = [
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
  "HF_TOKEN",
  "POLLINATIONS_KEY",
  "META_PAGE_ID",
  "META_PAGE_TOKEN",
] as const;

export type DevFoundationKeyStatus = Record<(typeof OPTIONAL_DEV_KEYS)[number], boolean>;

export function getDevFoundationKeyStatus(
  env: Record<string, string | undefined> = process.env,
): DevFoundationKeyStatus {
  return Object.fromEntries(
    OPTIONAL_DEV_KEYS.map((name) => [name, Boolean(env[name]?.trim())]),
  ) as DevFoundationKeyStatus;
}

export function logDevFoundationKeyPresence(): void {
  const status = getDevFoundationKeyStatus();
  console.info("[dev-foundation] optional key presence", status);
}
