import { eq } from "drizzle-orm";
import {
  db,
  socialAccountsTable,
  type SocialAccount,
  type SocialPlatform,
} from "@workspace/db";
import {
  decryptMetadataToken,
  decryptSocialToken,
  encryptMetadataTokens,
  encryptSocialToken,
} from "./social-token-crypto";
import { expiryFromDuration, shouldRefreshForRefreshTokenExpiry } from "./social-account-expiry";

type RefreshedToken = {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  refreshExpiresIn?: number;
};

async function refreshToken(
  platform: SocialPlatform,
  refresh: string,
): Promise<RefreshedToken> {
  const form = new URLSearchParams({ grant_type: "refresh_token", refresh_token: refresh });
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded" };
  let url: string;
  if (platform === "tiktok") {
    const clientKey = process.env.TIKTOK_CLIENT_KEY;
    const clientSecret = process.env.TIKTOK_CLIENT_SECRET;
    if (!clientKey || !clientSecret) throw new Error("TikTok reconnect required: account credentials are not configured.");
    url = "https://open.tiktokapis.com/v2/oauth/token/";
    form.set("client_key", clientKey);
    form.set("client_secret", clientSecret);
  } else if (platform === "linkedin") {
    const clientId = process.env.LINKEDIN_CLIENT_ID;
    const clientSecret = process.env.LINKEDIN_CLIENT_SECRET;
    if (!clientId || !clientSecret) throw new Error("LinkedIn reconnect required: account credentials are not configured.");
    url = "https://www.linkedin.com/oauth/v2/accessToken";
    form.set("client_id", clientId);
    form.set("client_secret", clientSecret);
  } else if (platform === "x") {
    const clientId = process.env.X_CLIENT_ID;
    if (!clientId) throw new Error("X reconnect required: account credentials are not configured.");
    url = "https://api.x.com/2/oauth2/token";
    form.set("client_id", clientId);
    if (process.env.X_CLIENT_SECRET) {
      headers.Authorization = `Basic ${Buffer.from(`${clientId}:${process.env.X_CLIENT_SECRET}`).toString("base64")}`;
    }
  } else {
    throw new Error(`${platform} account expired. Reconnect this account to continue publishing.`);
  }

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: form,
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  const data = body.data && typeof body.data === "object"
    ? body.data as Record<string, unknown>
    : body;
  if (!response.ok || typeof data.access_token !== "string") {
    throw new Error(`${platform} account expired or its permissions changed. Reconnect the account to continue publishing.`);
  }
  return {
    accessToken: data.access_token,
    ...(typeof data.refresh_token === "string" ? { refreshToken: data.refresh_token } : {}),
    ...(typeof data.expires_in === "number" ? { expiresIn: data.expires_in } : {}),
    ...(typeof data.refresh_expires_in === "number" ? { refreshExpiresIn: data.refresh_expires_in } : {}),
  };
}

export async function accountWithUsableToken(account: SocialAccount): Promise<SocialAccount> {
  const platform = account.platform as SocialPlatform;
  if (account.status === "needs_permissions") {
    throw new Error(`${platform} is missing publishing permissions. Reconnect and approve the requested permissions.`);
  }
  if (!account.accessToken) {
    await db.update(socialAccountsTable)
      .set({ status: "reconnect_required", updatedAt: new Date() })
      .where(eq(socialAccountsTable.id, account.id));
    throw new Error(`${platform} has no saved access token. Reconnect this account to publish.`);
  }

  let accessToken: string;
  try {
    const decoded = decryptSocialToken(account.accessToken);
    accessToken = decoded.token;
    if (!decoded.wasEncrypted) {
      await db.update(socialAccountsTable)
        .set({ accessToken: encryptSocialToken(decoded.token), updatedAt: new Date() })
        .where(eq(socialAccountsTable.id, account.id));
    }
  } catch {
    await db.update(socialAccountsTable)
      .set({ status: "reconnect_required", updatedAt: new Date() })
      .where(eq(socialAccountsTable.id, account.id));
    throw new Error(`${platform} token could not be decrypted. Reconnect this account to publish.`);
  }

  const metadata = account.metadata ?? {};
  const expiry = typeof metadata.expiresAt === "string" ? Date.parse(metadata.expiresAt) : NaN;
  const shouldRefresh = account.status === "expired" ||
    (Number.isFinite(expiry) && expiry <= Date.now() + 5 * 60_000) ||
    shouldRefreshForRefreshTokenExpiry(metadata);
  if (!shouldRefresh) {
    return { ...account, accessToken };
  }
  const refresh = decryptMetadataToken(metadata, "refreshToken");
  if (!refresh) {
    await db.update(socialAccountsTable)
      .set({ status: "expired", updatedAt: new Date() })
      .where(eq(socialAccountsTable.id, account.id));
    throw new Error(`${platform} access has expired. Reconnect this account to continue publishing.`);
  }
  try {
    const refreshed = await refreshToken(platform, refresh);
    const refreshedAt = Date.now();
    const nextMetadata = encryptMetadataTokens({
      ...metadata,
      ...(refreshed.refreshToken ? { refreshToken: refreshed.refreshToken } : {}),
      expiresAt: expiryFromDuration(refreshed.expiresIn, refreshedAt),
      refreshExpiresAt: expiryFromDuration(refreshed.refreshExpiresIn, refreshedAt) ??
        (typeof metadata.refreshExpiresAt === "string" ? metadata.refreshExpiresAt : null),
      refreshExpiryCheckedAt: new Date(refreshedAt).toISOString(),
      refreshExpiresIn: refreshed.refreshExpiresIn ?? metadata.refreshExpiresIn ?? null,
      lastError: null,
    });
    await db.update(socialAccountsTable)
      .set({
        accessToken: encryptSocialToken(refreshed.accessToken),
        metadata: nextMetadata,
        status: "connected",
        updatedAt: new Date(),
      })
      .where(eq(socialAccountsTable.id, account.id));
    return {
      ...account,
      accessToken: refreshed.accessToken,
      metadata: nextMetadata,
      status: "connected",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Reconnect this account to continue publishing.";
    await db.update(socialAccountsTable)
      .set({
        status: "expired",
        metadata: { ...metadata, lastError: message },
        updatedAt: new Date(),
      })
      .where(eq(socialAccountsTable.id, account.id));
    throw new Error(message);
  }
}
