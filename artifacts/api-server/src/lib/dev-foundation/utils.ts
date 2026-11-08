const requestWindows = new Map<string, number[]>();
type DevEvent =
  | "generation_requested"
  | "generation_saved"
  | "generation_failed"
  | "images_pollinations_failed"
  | "images_huggingface_failed";

export function sanitizeTopic(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}

export async function retry<T>(
  operation: () => Promise<T>,
  attempts = 3,
  delayMs = 150,
): Promise<T> {
  const maxAttempts = Math.max(1, Math.min(5, Math.floor(attempts)));
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt + 1 < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, delayMs * 2 ** attempt));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("The operation could not be completed.");
}

export function logDevEvent(event: DevEvent): void {
  console.info(`[dev-foundation] ${event}`);
}

export function allowRateLimitedRequest(
  key: string,
  { limit = 20, windowMs = 60_000, now = Date.now() } = {},
): boolean {
  const recent = (requestWindows.get(key) || []).filter((timestamp) => now - timestamp < windowMs);
  if (recent.length >= limit) {
    requestWindows.set(key, recent);
    return false;
  }
  recent.push(now);
  requestWindows.set(key, recent);
  return true;
}

export async function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error("The local generation timed out.")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
