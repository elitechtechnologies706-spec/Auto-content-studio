export const SOCIAL_TOKEN_EXPIRY_WARNING_MS = 7 * 24 * 60 * 60_000;

function validExpiry(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

export function expiryFromDuration(
  durationSeconds: unknown,
  nowMs = Date.now(),
): string | null {
  if (typeof durationSeconds !== "number" || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return null;
  }
  const timestamp = nowMs + durationSeconds * 1000;
  if (!Number.isFinite(timestamp) || Math.abs(timestamp) > 8.64e15) return null;
  return new Date(timestamp).toISOString();
}

export function getSocialAccountExpiryInfo(
  metadata: Record<string, unknown>,
  nowMs = Date.now(),
) {
  const expiresAt = validExpiry(metadata.expiresAt);
  const refreshExpiresAt = validExpiry(metadata.refreshExpiresAt);
  const expiryTimes = [expiresAt, refreshExpiresAt]
    .filter((value): value is string => value !== null)
    .map((value) => Date.parse(value));

  return {
    expiresAt,
    refreshExpiresAt,
    expiresSoon: expiryTimes.some((expiry) => expiry <= nowMs + SOCIAL_TOKEN_EXPIRY_WARNING_MS),
    expiryDataAvailable: expiryTimes.length > 0,
  };
}

export function refreshTokenExpiresSoon(
  metadata: Record<string, unknown>,
  nowMs = Date.now(),
): boolean {
  const refreshExpiresAt = validExpiry(metadata.refreshExpiresAt);
  return refreshExpiresAt !== null &&
    Date.parse(refreshExpiresAt) <= nowMs + SOCIAL_TOKEN_EXPIRY_WARNING_MS;
}

export function shouldRefreshForRefreshTokenExpiry(
  metadata: Record<string, unknown>,
  nowMs = Date.now(),
): boolean {
  if (!refreshTokenExpiresSoon(metadata, nowMs)) return false;
  const checkedAt = validExpiry(metadata.refreshExpiryCheckedAt);
  return checkedAt === null || Date.parse(checkedAt) <= nowMs - 24 * 60 * 60_000;
}
