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

const INSTAGRAM_REFRESH_WINDOW_MS = 10 * 24 * 60 * 60_000;
const INSTAGRAM_REFRESH_RETRY_MS = 12 * 60 * 60_000;
const INSTAGRAM_REFRESH_SCAN_INTERVAL_MS = 45 * 60_000;
let lastInstagramRefreshScanAt = 0;

type RefreshedToken = {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  refreshExpiresIn?: number;
};

async function readInstagramRefreshJson(response: Response): Promise<Record<string, unknown>> {
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new Error("Instagram token refresh was rejected.");
  return body;
}

async function refreshInstagramAccount(account: SocialAccount): Promise<SocialAccount> {
  const metadata = account.metadata ?? {};
  const userToken = decryptMetadataToken(metadata, "instagramUserToken");
  const appId = process.env.META_APP_ID || process.env.INSTAGRAM_APP_ID || process.env.INSTAGRAM_CLIENT_ID;
  const appSecret = process.env.META_APP_SECRET || process.env.INSTAGRAM_APP_SECRET || process.env.INSTAGRAM_CLIENT_SECRET;
  if (!userToken || !appId || !appSecret || !account.pageId || !account.accountId) {
    throw new Error("Instagram token refresh is not configured.");
  }

  const version = process.env.META_GRAPH_API_VERSION || "v26.0";
  const refreshUrl = new URL(`https://graph.facebook.com/${version}/oauth/access_token`);
  refreshUrl.search = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: userToken,
  }).toString();
  const refreshedUser = await readInstagramRefreshJson(await fetch(refreshUrl, {
    signal: AbortSignal.timeout(20_000),
  }));
  if (typeof refreshedUser.access_token !== "string") {
    throw new Error("Instagram token refresh did not return an access token.");
  }

  const pagesUrl = new URL(`https://graph.facebook.com/${version}/me/accounts`);
  pagesUrl.searchParams.set("fields", "id,access_token,instagram_business_account{id,username,profile_picture_url}");
  const pagesResult = await readInstagramRefreshJson(await fetch(pagesUrl, {
    headers: { Authorization: `Bearer ${refreshedUser.access_token}` },
    signal: AbortSignal.timeout(20_000),
  }));
  const pages = Array.isArray(pagesResult.data) ? pagesResult.data as Record<string, unknown>[] : [];
  const matchingPage = pages.find((page) => {
    const instagram = page.instagram_business_account;
    return page.id === account.pageId &&
      typeof instagram === "object" &&
      instagram !== null &&
      "id" in instagram &&
      instagram.id === account.accountId;
  });
  const pageToken = typeof matchingPage?.access_token === "string" ? matchingPage.access_token : "";
  if (!pageToken) throw new Error("Instagram account could not be refreshed.");

  const now = Date.now();
  const nextMetadata = encryptMetadataTokens({
    ...metadata,
    instagramUserToken: refreshedUser.access_token,
    expiresAt: expiryFromDuration(refreshedUser.expires_in, now),
    instagramRefreshAttemptAt: new Date(now).toISOString(),
    lastError: null,
  });
  await db.update(socialAccountsTable)
    .set({
      accessToken: encryptSocialToken(pageToken),
      metadata: nextMetadata,
      status: "connected",
      updatedAt: new Date(now),
    })
    .where(eq(socialAccountsTable.id, account.id));
  return {
    ...account,
    accessToken: pageToken,
    metadata: nextMetadata,
    status: "connected",
  };
}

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
  if (
    platform === "instagram" &&
    Number.isFinite(expiry) &&
    expiry <= Date.now() + INSTAGRAM_REFRESH_WINDOW_MS
  ) {
    const lastAttempt = typeof metadata.instagramRefreshAttemptAt === "string"
      ? Date.parse(metadata.instagramRefreshAttemptAt)
      : NaN;
    if (!Number.isFinite(lastAttempt) || lastAttempt <= Date.now() - INSTAGRAM_REFRESH_RETRY_MS) {
      try {
        return await refreshInstagramAccount({ ...account, accessToken });
      } catch {
        const expired = expiry <= Date.now();
        const failedMetadata = encryptMetadataTokens({
          ...metadata,
          instagramRefreshAttemptAt: new Date().toISOString(),
          lastError: "Instagram token refresh failed; automatic retry is scheduled.",
        });
        await db.update(socialAccountsTable)
          .set({
            status: expired ? "expired" : account.status,
            metadata: failedMetadata,
            updatedAt: new Date(),
          })
          .where(eq(socialAccountsTable.id, account.id));
        if (expired) {
          throw new Error("Instagram access expired and could not be refreshed. Reconnect the account.");
        }
        return { ...account, accessToken, metadata: failedMetadata };
      }
    }
    if (expiry <= Date.now()) {
      await db.update(socialAccountsTable)
        .set({ status: "expired", updatedAt: new Date() })
        .where(eq(socialAccountsTable.id, account.id));
      throw new Error("Instagram access expired. Reconnect the account.");
    }
    return { ...account, accessToken };
  }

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

export async function refreshInstagramAccountsExpiringSoon(): Promise<void> {
  if (Date.now() - lastInstagramRefreshScanAt < INSTAGRAM_REFRESH_SCAN_INTERVAL_MS) return;
  lastInstagramRefreshScanAt = Date.now();
  const accounts = await db.select().from(socialAccountsTable)
    .where(eq(socialAccountsTable.platform, "instagram"));
  const now = Date.now();
  for (const account of accounts) {
    const expiry = typeof account.metadata?.expiresAt === "string"
      ? Date.parse(account.metadata.expiresAt)
      : NaN;
    if (!Number.isFinite(expiry) || expiry > now + INSTAGRAM_REFRESH_WINDOW_MS) continue;
    try {
      await accountWithUsableToken(account);
    } catch {
      // The account route keeps the last safe status; never expose provider payloads here.
    }
  }
}
