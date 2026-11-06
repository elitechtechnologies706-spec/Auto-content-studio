// TODO: Rotate META_APP_SECRET, SUPABASE_SERVICE_ROLE_KEY, DATABASE_URL before production launch
import { createHash, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Request, Response as ExpressResponse } from "express";
import {
  db,
  socialAccountsTable,
} from "@workspace/db";
import {
  encryptMetadataTokens,
  encryptSocialToken,
} from "./social-token-crypto";
import { expiryFromDuration } from "./social-account-expiry";

const META_VERSION = process.env.META_GRAPH_API_VERSION || "v26.0";
const FLOW_COOKIE = "social_oauth_flow";
const FLOW_COOKIE_PATH = "/api/auth";
type SocialPlatform =
  | "facebook"
  | "instagram"
  | "tiktok"
  | "linkedin"
  | "twitter"
  | "x"
  | "youtube"
  | "whatsapp"
  | "threads"
  | "pinterest"
  | "telegram";
const REQUIRED_SCOPES: Record<SocialPlatform, string[]> = {
  facebook: ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "pages_manage_metadata"],
  instagram: [
    "instagram_basic",
    "instagram_content_publish",
    "instagram_manage_comments",
    "instagram_manage_messages",
    "pages_show_list",
    "pages_read_engagement",
  ],
  tiktok: ["user.info.basic", "video.list", "video.publish"],
  linkedin: ["openid", "profile", "w_member_social", "w_organization_social"],
  twitter: ["tweet.read", "tweet.write", "users.read", "offline.access"],
  x: ["tweet.read", "tweet.write", "users.read", "offline.access"],
  youtube: ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"],
  whatsapp: ["whatsapp_business_messaging", "whatsapp_business_management"],
  threads: ["threads_basic", "threads_content_publish"],
  pinterest: ["user_accounts:read", "boards:read", "pins:read", "pins:write"],
  telegram: [],
};

type OAuthFlow = {
  state: string;
  platform: SocialPlatform;
  userId: string;
  verifier?: string;
  expiresAt: number;
};
type OAuthToken = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_expires_in?: number;
  refresh_token_expires_in?: number;
  scope?: string;
  open_id?: string;
  user_id?: string;
  data?: Record<string, unknown>;
};
type ConnectedAccount = {
  platform: SocialPlatform;
  accountId: string;
  pageId?: string | null;
  accountName: string;
  accessToken: string;
  refreshToken?: string | null;
  expiresIn?: number | null;
  refreshExpiresIn?: number | null;
  scopes: string[];
  metadata?: Record<string, unknown>;
};

function providerCredentials(platform: SocialPlatform): { clientId: string; clientSecret?: string } | null {
  if (platform === "facebook") {
    const clientId = process.env.FACEBOOK_APP_ID || process.env.FACEBOOK_CLIENT_ID || process.env.META_APP_ID;
    const clientSecret = process.env.FACEBOOK_APP_SECRET || process.env.FACEBOOK_CLIENT_SECRET || process.env.META_APP_SECRET;
    return clientId && clientSecret ? { clientId, clientSecret } : null;
  }
  if (platform === "instagram") {
    const clientId = process.env.META_APP_ID || process.env.INSTAGRAM_APP_ID || process.env.INSTAGRAM_CLIENT_ID;
    const clientSecret = process.env.META_APP_SECRET || process.env.INSTAGRAM_APP_SECRET || process.env.INSTAGRAM_CLIENT_SECRET;
    return clientId && clientSecret ? { clientId, clientSecret } : null;
  }
  if (platform === "tiktok") {
    const clientId = process.env.TIKTOK_CLIENT_KEY || process.env.CLIENT_TIKTOK_KEY;
    const clientSecret = process.env.TIKTOK_CLIENT_SECRET || process.env.CLIENT_TIKTOK_SECRET;
    return clientId && clientSecret ? { clientId, clientSecret } : null;
  }
  if (platform === "linkedin") {
    const clientId = process.env.LINKEDIN_CLIENT_ID;
    const clientSecret = process.env.LINKEDIN_CLIENT_SECRET;
    return clientId && clientSecret ? { clientId, clientSecret } : null;
  }
  if (platform === "youtube") {
    const clientId = process.env.YOUTUBE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.YOUTUBE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET;
    return clientId && clientSecret ? { clientId, clientSecret } : null;
  }
  if (platform === "threads") {
    const clientId = process.env.THREADS_CLIENT_ID || process.env.META_APP_ID;
    const clientSecret = process.env.THREADS_CLIENT_SECRET || process.env.META_APP_SECRET;
    return clientId && clientSecret ? { clientId, clientSecret } : null;
  }
  if (platform === "pinterest") {
    const clientId = process.env.PINTEREST_APP_ID || process.env.PINTEREST_CLIENT_ID;
    const clientSecret = process.env.PINTEREST_APP_SECRET || process.env.PINTEREST_CLIENT_SECRET;
    return clientId && clientSecret ? { clientId, clientSecret } : null;
  }
  if (platform === "telegram" || platform === "whatsapp") return null;
  if (platform === "twitter" || platform === "x") {
    const clientId = process.env.TWITTER_CLIENT_ID || process.env.TWITTER_API_KEY || process.env.X_CLIENT_ID;
    const clientSecret = process.env.TWITTER_CLIENT_SECRET || process.env.TWITTER_API_SECRET || process.env.X_CLIENT_SECRET;
    return clientId && clientSecret ? { clientId, clientSecret } : null;
  }
  const clientId = process.env.TWITTER_API_KEY || process.env.X_CLIENT_ID;
  const clientSecret = process.env.TWITTER_API_SECRET || process.env.X_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function missingSocialOAuthCredentials(platform: SocialPlatform): string[] {
  if (platform === "facebook") {
    return [
      !process.env.FACEBOOK_APP_ID && !process.env.FACEBOOK_CLIENT_ID && !process.env.META_APP_ID ? "FACEBOOK_APP_ID (or META_APP_ID)" : null,
      !process.env.FACEBOOK_APP_SECRET && !process.env.FACEBOOK_CLIENT_SECRET && !process.env.META_APP_SECRET ? "FACEBOOK_APP_SECRET (or META_APP_SECRET)" : null,
      !process.env.FACEBOOK_REDIRECT_URI && !process.env.META_REDIRECT_URI ? "FACEBOOK_REDIRECT_URI (or META_REDIRECT_URI)" : null,
    ].filter((key): key is string => Boolean(key));
  }
  if (platform === "instagram") {
    return [
      !process.env.INSTAGRAM_APP_ID && !process.env.INSTAGRAM_CLIENT_ID && !process.env.META_APP_ID ? "INSTAGRAM_APP_ID (or META_APP_ID)" : null,
      !process.env.INSTAGRAM_APP_SECRET && !process.env.INSTAGRAM_CLIENT_SECRET && !process.env.META_APP_SECRET ? "INSTAGRAM_APP_SECRET (or META_APP_SECRET)" : null,
      !process.env.INSTAGRAM_REDIRECT_URI?.trim() && !process.env.META_REDIRECT_URI?.trim() ? "INSTAGRAM_REDIRECT_URI (or META_REDIRECT_URI)" : null,
    ].filter((key): key is string => Boolean(key));
  }
  if (platform === "tiktok") {
    return [
      !process.env.TIKTOK_CLIENT_KEY && !process.env.CLIENT_TIKTOK_KEY ? "TIKTOK_CLIENT_KEY (or CLIENT_TIKTOK_KEY)" : null,
      !process.env.TIKTOK_CLIENT_SECRET && !process.env.CLIENT_TIKTOK_SECRET ? "TIKTOK_CLIENT_SECRET" : null,
      !process.env.TIKTOK_REDIRECT_URI?.trim() ? "TIKTOK_REDIRECT_URI" : null,
    ].filter((key): key is string => Boolean(key));
  }
  if (platform === "linkedin") {
    return ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET", "LINKEDIN_REDIRECT_URI"].filter((key) => !process.env[key]?.trim());
  }
  if (platform === "youtube") {
    return [
      !process.env.YOUTUBE_CLIENT_ID && !process.env.GOOGLE_CLIENT_ID ? "YOUTUBE_CLIENT_ID (or GOOGLE_CLIENT_ID)" : null,
      !process.env.YOUTUBE_CLIENT_SECRET && !process.env.GOOGLE_CLIENT_SECRET ? "YOUTUBE_CLIENT_SECRET (or GOOGLE_CLIENT_SECRET)" : null,
      !process.env.YOUTUBE_REDIRECT_URI?.trim() ? "YOUTUBE_REDIRECT_URI" : null,
    ].filter((key): key is string => Boolean(key));
  }
  if (platform === "whatsapp") {
    return ["Phone Number ID and WhatsApp token are entered manually."];
  }
  if (platform === "threads") {
    return [
      !process.env.THREADS_CLIENT_ID && !process.env.META_APP_ID ? "META_APP_ID (or THREADS_CLIENT_ID)" : null,
      !process.env.THREADS_CLIENT_SECRET && !process.env.META_APP_SECRET ? "META_APP_SECRET (or THREADS_CLIENT_SECRET)" : null,
      !process.env.THREADS_REDIRECT_URI?.trim() && !process.env.META_REDIRECT_URI?.trim() ? "THREADS_REDIRECT_URI (or META_REDIRECT_URI)" : null,
    ].filter((key): key is string => Boolean(key));
  }
  if (platform === "pinterest") {
    return [
      !process.env.PINTEREST_APP_ID && !process.env.PINTEREST_CLIENT_ID ? "PINTEREST_APP_ID" : null,
      !process.env.PINTEREST_APP_SECRET && !process.env.PINTEREST_CLIENT_SECRET ? "PINTEREST_APP_SECRET" : null,
      !process.env.PINTEREST_REDIRECT_URI?.trim() ? "PINTEREST_REDIRECT_URI" : null,
    ].filter((key): key is string => Boolean(key));
  }
  if (platform === "telegram") return [];
  return [
    !process.env.TWITTER_CLIENT_ID && !process.env.TWITTER_API_KEY && !process.env.X_CLIENT_ID ? "TWITTER_CLIENT_ID (or X_CLIENT_ID)" : null,
    !process.env.TWITTER_CLIENT_SECRET && !process.env.TWITTER_API_SECRET && !process.env.X_CLIENT_SECRET ? "TWITTER_CLIENT_SECRET (or X_CLIENT_SECRET)" : null,
    !process.env.TWITTER_REDIRECT_URI?.trim() ? "TWITTER_REDIRECT_URI" : null,
  ].filter((key): key is string => Boolean(key));
}

export function missingSocialOAuthConfiguration(platform: SocialPlatform): string[] {
  const missing = missingSocialOAuthCredentials(platform);
  if (!process.env.SESSION_SECRET && !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    missing.push("SESSION_SECRET (or SUPABASE_SERVICE_ROLE_KEY) for encrypted token storage");
  }
  return missing;
}

export function socialPlatform(value: unknown): SocialPlatform | null {
  return value === "instagram" || value === "facebook" || value === "tiktok" ||
    value === "linkedin" || value === "x" || value === "twitter" || value === "youtube" ||
    value === "whatsapp" || value === "threads" || value === "pinterest" || value === "telegram"
    ? value
    : null;
}

export function socialOAuthFlowPlatform(req: Request): SocialPlatform | null {
  const rawFlow = req.signedCookies?.[FLOW_COOKIE];
  if (typeof rawFlow !== "string") return null;
  try {
    const flow = JSON.parse(rawFlow) as Partial<OAuthFlow>;
    return socialPlatform(flow.platform);
  } catch {
    return null;
  }
}

export function clearSocialOAuthFlowCookie(res: ExpressResponse): void {
  res.clearCookie(FLOW_COOKIE, { path: FLOW_COOKIE_PATH });
}

function callbackUrl(platform: SocialPlatform): string {
  const configured = platform === "instagram"
    ? process.env.INSTAGRAM_REDIRECT_URI || process.env.META_REDIRECT_URI
    : platform === "facebook"
      ? process.env.FACEBOOK_REDIRECT_URI || process.env.META_REDIRECT_URI
      : platform === "twitter" || platform === "x"
        ? process.env.TWITTER_REDIRECT_URI || process.env.X_REDIRECT_URI
        : platform === "linkedin"
          ? process.env.LINKEDIN_REDIRECT_URI
          : platform === "tiktok"
            ? process.env.TIKTOK_REDIRECT_URI
            : platform === "youtube"
              ? process.env.YOUTUBE_REDIRECT_URI
              : platform === "threads"
                ? process.env.THREADS_REDIRECT_URI || process.env.META_REDIRECT_URI
                : platform === "pinterest"
                  ? process.env.PINTEREST_REDIRECT_URI
                  : undefined;
  if (!configured?.trim()) throw new Error(`${platform} production redirect URI is not configured.`);
  let parsed: URL;
  try {
    parsed = new URL(configured);
  } catch {
    throw new Error(`${platform} production redirect URI is invalid.`);
  }
  if (parsed.protocol !== "https:") throw new Error(`${platform} production redirect URI must use HTTPS.`);
  if (
    process.env.NODE_ENV === "production" &&
    (!/^(?:autocontentstudio\.site|www\.autocontentstudio\.site|[a-z0-9-]+\.netlify\.app)$/i.test(parsed.hostname) ||
      /\.replit\.dev$|\.repl\.co$/i.test(parsed.hostname))
  ) {
    throw new Error(`${platform} callback must use the configured Netlify production domain.`);
  }
  return configured.trim();
}

function appDashboardUrl(): URL {
  const raw = process.env.SOCIAL_OAUTH_APP_URL || process.env.APP_URL || "https://autocontentstudio.site";
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new Error("SOCIAL_OAUTH_APP_URL must use HTTPS.");
  }
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/dashboard`;
  url.search = "";
  url.hash = "";
  return url;
}

function makeAuthorizeUrl(
  platform: SocialPlatform,
  clientId: string,
  state: string,
  verifier?: string,
): string {
  const callback = callbackUrl(platform);
  const scopes = REQUIRED_SCOPES[platform].join(
    ["facebook", "instagram", "tiktok", "threads", "pinterest"].includes(platform) ? "," : " ",
  );
  if (platform === "facebook" || platform === "instagram") {
    const url = new URL(`https://www.facebook.com/${META_VERSION}/dialog/oauth`);
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callback,
      response_type: "code",
      state,
      scope: scopes,
    }).toString();
    return url.toString();
  }
  if (platform === "tiktok") {
    const url = new URL("https://www.tiktok.com/v2/auth/authorize/");
    url.search = new URLSearchParams({
      client_key: clientId,
      redirect_uri: callback,
      response_type: "code",
      state,
      scope: scopes,
    }).toString();
    return url.toString();
  }
  if (platform === "threads") {
    const url = new URL("https://www.threads.net/oauth/authorize");
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callback,
      response_type: "code",
      state,
      scope: scopes,
    }).toString();
    return url.toString();
  }
  if (platform === "youtube") {
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callback,
      response_type: "code",
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      state,
      scope: scopes,
    }).toString();
    return url.toString();
  }
  if (platform === "pinterest") {
    const url = new URL("https://www.pinterest.com/oauth/");
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callback,
      response_type: "code",
      state,
      scope: scopes,
    }).toString();
    return url.toString();
  }
  if (platform === "linkedin") {
    const url = new URL("https://www.linkedin.com/oauth/v2/authorization");
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: callback,
      state,
      scope: scopes,
    }).toString();
    return url.toString();
  }
  const url = new URL("https://twitter.com/i/oauth2/authorize");
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: callback,
    state,
    scope: scopes,
    code_challenge: createHash("sha256").update(verifier ?? "").digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

export function startSocialOAuth(
  req: Request,
  res: ExpressResponse,
  userId: string,
  platform: SocialPlatform,
): string | null {
  if (platform === "telegram" || platform === "whatsapp") return null;
  if (missingSocialOAuthConfiguration(platform).length > 0) return null;
  const credentials = providerCredentials(platform);
  if (!credentials) return null;
  const state = randomBytes(32).toString("base64url");
  const verifier = platform === "x" || platform === "twitter" ? randomBytes(48).toString("base64url") : undefined;
  const flow: OAuthFlow = {
    state,
    platform,
    userId,
    ...(verifier ? { verifier } : {}),
    expiresAt: Date.now() + 10 * 60_000,
  };
  res.cookie(FLOW_COOKIE, JSON.stringify(flow), {
    signed: true,
    httpOnly: true,
    secure: req.secure || process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: FLOW_COOKIE_PATH,
    maxAge: 10 * 60_000,
  });
  return makeAuthorizeUrl(platform, credentials.clientId, state, verifier);
}

function safeProviderError(status: number): Error {
  return new Error(
    status === 401 || status === 403
      ? "The platform rejected the account permissions. Reconnect and approve the requested publishing permissions."
      : "The platform could not complete account verification. Please try connecting again.",
  );
}

async function readJson(response: globalThis.Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = {};
  }
  if (!response.ok) throw safeProviderError(response.status);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("The platform returned an unexpected account response.");
  }
  const result = parsed as Record<string, unknown>;
  const error = result.error;
  const errorCode = result.error_code ?? (error && typeof error === "object" ? (error as Record<string, unknown>).code : null);
  if (errorCode && errorCode !== "ok" && errorCode !== 0) {
    throw new Error("The platform rejected account verification. Check its app permissions and try again.");
  }
  return result;
}

async function requestJson(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  return readJson(await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) }));
}

function parseScopes(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((scope): scope is string => typeof scope === "string");
  return typeof value === "string" ? value.split(/[,\s]+/).filter(Boolean) : [];
}

async function exchangeCode(
  platform: SocialPlatform,
  code: string,
  flow: OAuthFlow,
): Promise<OAuthToken> {
  const credentials = providerCredentials(platform);
  if (!credentials) throw new Error("This platform is not configured for account connections.");
  const redirectUri = callbackUrl(platform);
  if (platform === "facebook" || platform === "instagram") {
    const url = new URL(`https://graph.facebook.com/${META_VERSION}/oauth/access_token`);
    url.search = new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret ?? "",
      redirect_uri: redirectUri,
      code,
    }).toString();
    const shortLivedToken = await requestJson(url.toString()) as OAuthToken;
    if (platform !== "instagram") return shortLivedToken;

    const longLivedUrl = new URL(`https://graph.facebook.com/${META_VERSION}/oauth/access_token`);
    longLivedUrl.search = new URLSearchParams({
      grant_type: "fb_exchange_token",
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret ?? "",
      fb_exchange_token: typeof shortLivedToken.access_token === "string" ? shortLivedToken.access_token : "",
    }).toString();
    const longLivedToken = await requestJson(longLivedUrl.toString()) as OAuthToken;
    if (typeof longLivedToken.access_token !== "string") {
      throw new Error("Meta did not issue a long-lived Instagram access token.");
    }
    return {
      ...shortLivedToken,
      ...longLivedToken,
      scope: longLivedToken.scope ?? shortLivedToken.scope,
    };
  }
  if (platform === "tiktok") {
    const result = await requestJson("https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_key: credentials.clientId,
        client_secret: credentials.clientSecret ?? "",
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
      }),
    });
    return (result.data as OAuthToken | undefined) ?? {};
  }
  if (platform === "threads") {
    const shortLived = await requestJson("https://graph.threads.net/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret ?? "",
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
      }),
    }) as OAuthToken;
    if (typeof shortLived.access_token !== "string") return shortLived;
    const longLivedUrl = new URL("https://graph.threads.net/access_token");
    longLivedUrl.search = new URLSearchParams({
      grant_type: "th_exchange_token",
      client_secret: credentials.clientSecret ?? "",
      access_token: shortLived.access_token,
    }).toString();
    return {
      ...shortLived,
      ...await requestJson(longLivedUrl.toString()) as OAuthToken,
    };
  }
  if (platform === "youtube") {
    return await requestJson("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret ?? "",
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
      }),
    }) as OAuthToken;
  }
  if (platform === "pinterest") {
    return await requestJson("https://api.pinterest.com/v5/oauth/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${Buffer.from(`${credentials.clientId}:${credentials.clientSecret ?? ""}`).toString("base64")}`,
      },
      body: new URLSearchParams({
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
      }),
    }) as OAuthToken;
  }
  if (platform === "linkedin") {
    const result = await requestJson("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret ?? "",
      }),
    });
    return result as OAuthToken;
  }
  const params = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    code_verifier: flow.verifier ?? "",
    client_id: credentials.clientId,
  });
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded" };
  if (credentials.clientSecret) {
    headers.Authorization = `Basic ${Buffer.from(`${credentials.clientId}:${credentials.clientSecret}`).toString("base64")}`;
  }
  return await requestJson("https://api.x.com/2/oauth2/token", {
    method: "POST",
    headers,
    body: params,
  }) as OAuthToken;
}

async function connectedAccounts(
  platform: SocialPlatform,
  token: OAuthToken,
): Promise<ConnectedAccount[]> {
  const accessToken = typeof token.access_token === "string" ? token.access_token : "";
  if (!accessToken) throw new Error("The platform did not return an account access token.");
  const scopes = parseScopes(token.scope);
  if (platform === "facebook" || platform === "instagram") {
    const version = META_VERSION;
    const pagesResult = await requestJson(
      `https://graph.facebook.com/${version}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username,profile_picture_url}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const pages = Array.isArray(pagesResult.data) ? pagesResult.data as Record<string, unknown>[] : [];
    const permissions = await requestJson(
      `https://graph.facebook.com/${version}/me/permissions`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const permissionRows = Array.isArray(permissions.data) ? permissions.data as Record<string, unknown>[] : [];
    const granted = new Set(permissionRows.filter((item) => item.status === "granted").map((item) => String(item.permission)));
    const required = REQUIRED_SCOPES[platform];
    const missing = required.filter((scope) => !granted.has(scope));
    const accounts: ConnectedAccount[] = [];
    for (const page of pages) {
      if (typeof page.id !== "string" || typeof page.name !== "string") continue;
      const pageToken = typeof page.access_token === "string" ? page.access_token : accessToken;
      const instagramAccount = page.instagram_business_account as Record<string, unknown> | undefined;
      if (platform === "instagram") {
        if (!instagramAccount || typeof instagramAccount.id !== "string") continue;
        const name = typeof instagramAccount.username === "string" ? `@${instagramAccount.username}` : page.name;
        accounts.push({
          platform,
          accountId: instagramAccount.id,
          pageId: page.id,
          accountName: name,
          accessToken: pageToken,
          expiresIn: typeof token.expires_in === "number" ? token.expires_in : null,
          scopes: [...granted],
          metadata: {
            missingScopes: missing,
            pageName: page.name,
            profilePictureUrl: typeof instagramAccount.profile_picture_url === "string"
              ? instagramAccount.profile_picture_url
              : null,
            instagramUserToken: accessToken,
              metaUserToken: accessToken,
          },
        });
        continue;
      }
      accounts.push({
        platform,
        accountId: page.id,
        pageId: page.id,
        accountName: page.name,
        accessToken: pageToken,
        expiresIn: typeof token.expires_in === "number" ? token.expires_in : null,
        scopes: [...granted],
        metadata: { missingScopes: missing, metaUserToken: accessToken },
      });
    }
    if (!accounts.length) {
      throw new Error(platform === "instagram"
        ? "No Instagram professional account is linked to a Facebook Page with publishing access."
        : "No Facebook Pages were found with publishing access.");
    }
    return accounts;
  }

  if (platform === "threads") {
    const profile = await requestJson(
      "https://graph.threads.net/v1.0/me?fields=id,username,threads_profile_picture_url",
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const accountId = typeof profile.id === "string" ? profile.id :
      typeof token.user_id === "string" ? token.user_id : "";
    if (!accountId) throw new Error("Threads did not return the connected account ID.");
    const scopes = parseScopes(token.scope);
    const missingScopes = REQUIRED_SCOPES.threads.filter((scope) => !scopes.includes(scope));
    return [{
      platform,
      accountId,
      accountName: typeof profile.username === "string" ? `@${profile.username}` : "Threads account",
      accessToken,
      refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : null,
      expiresIn: typeof token.expires_in === "number" ? token.expires_in : null,
      refreshExpiresIn: typeof token.refresh_token_expires_in === "number" ? token.refresh_token_expires_in : null,
      scopes,
      metadata: {
        missingScopes,
        profilePictureUrl: typeof profile.threads_profile_picture_url === "string"
          ? profile.threads_profile_picture_url
          : null,
      },
    }];
  }

  if (platform === "youtube") {
    const channelsResult = await requestJson(
      "https://youtube.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const channels = Array.isArray(channelsResult.items)
      ? channelsResult.items as Record<string, unknown>[]
      : [];
    const channel = channels[0];
    const snippet = channel?.snippet as Record<string, unknown> | undefined;
    const accountId = typeof channel?.id === "string" ? channel.id : "";
    if (!accountId) throw new Error("YouTube did not return a channel for this Google account.");
    const scopes = parseScopes(token.scope);
    const missingScopes = REQUIRED_SCOPES.youtube.filter((scope) => !scopes.includes(scope));
    return [{
      platform,
      accountId,
      accountName: typeof snippet?.title === "string" ? snippet.title : "YouTube channel",
      accessToken,
      refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : null,
      expiresIn: typeof token.expires_in === "number" ? token.expires_in : null,
      scopes,
      metadata: {
        missingScopes,
        refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : null,
        profilePictureUrl: (() => {
          const thumbnails = snippet?.thumbnails as Record<string, unknown> | undefined;
          const defaultImage = thumbnails?.default as Record<string, unknown> | undefined;
          return typeof defaultImage?.url === "string" ? defaultImage.url : null;
        })(),
      },
    }];
  }

  if (platform === "pinterest") {
    const profile = await requestJson("https://api.pinterest.com/v5/user_account", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const accountId = typeof profile.account_type === "string" && typeof profile.username === "string"
      ? `${profile.account_type}:${profile.username}`
      : typeof profile.username === "string" ? profile.username : "";
    if (!accountId) throw new Error("Pinterest did not return the connected account ID.");
    const scopes = parseScopes(token.scope);
    const missingScopes = REQUIRED_SCOPES.pinterest.filter((scope) => !scopes.includes(scope));
    return [{
      platform,
      accountId,
      accountName: typeof profile.business_name === "string" && profile.business_name
        ? profile.business_name
        : typeof profile.username === "string" ? `@${profile.username}` : "Pinterest account",
      accessToken,
      refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : null,
      expiresIn: typeof token.expires_in === "number" ? token.expires_in : null,
      refreshExpiresIn: typeof token.refresh_token_expires_in === "number" ? token.refresh_token_expires_in : null,
      scopes,
      metadata: {
        missingScopes,
        profilePictureUrl: typeof profile.profile_image === "string" ? profile.profile_image : null,
      },
    }];
  }

  if (platform === "tiktok") {
    const profile = await requestJson(
      "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username,avatar_url",
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    const user = (profile.data as Record<string, unknown> | undefined)?.user as Record<string, unknown> | undefined;
    const accountId = typeof token.open_id === "string" ? token.open_id :
      typeof user?.open_id === "string" ? user.open_id : "";
    if (!accountId) throw new Error("TikTok did not return the connected account ID.");
    const name = typeof user?.display_name === "string" ? user.display_name :
      typeof user?.username === "string" ? `@${user.username}` : "TikTok account";
    const missingScopes = REQUIRED_SCOPES.tiktok.filter((scope) => !scopes.includes(scope));
    return [{
      platform, accountId, accountName: name, accessToken,
      refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : null,
      expiresIn: typeof token.expires_in === "number" ? token.expires_in : null,
      refreshExpiresIn: typeof token.refresh_expires_in === "number"
        ? token.refresh_expires_in
        : typeof token.refresh_token_expires_in === "number" ? token.refresh_token_expires_in : null,
      scopes, metadata: {
        missingScopes,
        refreshExpiresIn: token.refresh_expires_in ?? null,
        profilePictureUrl: typeof user?.avatar_url === "string" ? user.avatar_url : null,
      },
    }];
  }

  if (platform === "linkedin") {
    const profile = await requestJson("https://api.linkedin.com/v2/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const memberId = typeof profile.sub === "string" ? profile.sub : "";
    if (!memberId) throw new Error("LinkedIn did not return the connected member ID.");
    const displayName = [profile.given_name, profile.family_name].filter((value) => typeof value === "string").join(" ");
    const memberMissingScopes = ["openid", "profile", "w_member_social"].filter((scope) => !scopes.includes(scope));
    const accounts: ConnectedAccount[] = [{
      platform, accountId: `urn:li:person:${memberId}`,
      accountName: displayName || (typeof profile.name === "string" ? profile.name : "LinkedIn member"),
      accessToken,
      refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : null,
      expiresIn: typeof token.expires_in === "number" ? token.expires_in : null,
      refreshExpiresIn: typeof token.refresh_expires_in === "number"
        ? token.refresh_expires_in
        : typeof token.refresh_token_expires_in === "number" ? token.refresh_token_expires_in : null,
      scopes, metadata: {
        accountType: "member",
        missingScopes: memberMissingScopes,
        profilePictureUrl: typeof profile.picture === "string" ? profile.picture : null,
      },
    }];
    try {
      const organizations = await requestJson(
        "https://api.linkedin.com/rest/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&projection=(elements*(organization~))",
        { headers: {
          Authorization: `Bearer ${accessToken}`,
          "LinkedIn-Version": process.env.LINKEDIN_API_VERSION || "202606",
          "X-Restli-Protocol-Version": "2.0.0",
        } },
      );
      const elements = Array.isArray(organizations.elements) ? organizations.elements as Record<string, unknown>[] : [];
      for (const element of elements) {
        const organization = element["organization~"] as Record<string, unknown> | undefined;
        const urn = typeof element.organization === "string" ? element.organization : "";
        if (!urn) continue;
        accounts.push({
          platform, accountId: urn,
          accountName: typeof organization?.localizedName === "string" ? organization.localizedName : urn,
          accessToken,
          refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : null,
          expiresIn: typeof token.expires_in === "number" ? token.expires_in : null,
          refreshExpiresIn: typeof token.refresh_expires_in === "number" ? token.refresh_expires_in : null,
          scopes, metadata: {
            accountType: "organization",
            missingScopes: [
              ...memberMissingScopes,
              ...(!scopes.includes("w_organization_social") ? ["w_organization_social"] : []),
            ],
          },
        });
      }
    } catch {
      // Personal publishing remains available when the app is not approved for organization access.
    }
    return accounts;
  }

  const profile = await requestJson("https://api.x.com/2/users/me?user.fields=name,username,profile_image_url", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const user = profile.data as Record<string, unknown> | undefined;
  const accountId = typeof user?.id === "string" ? user.id : "";
  if (!accountId) throw new Error("X did not return the connected account ID.");
  const missingScopes = REQUIRED_SCOPES.x.filter((scope) => !scopes.includes(scope));
  return [{
    platform, accountId,
    accountName: typeof user?.username === "string" ? `@${user.username}` : "X account",
    accessToken,
    refreshToken: typeof token.refresh_token === "string" ? token.refresh_token : null,
    expiresIn: typeof token.expires_in === "number" ? token.expires_in : null,
    refreshExpiresIn: typeof token.refresh_expires_in === "number"
      ? token.refresh_expires_in
      : typeof token.refresh_token_expires_in === "number" ? token.refresh_token_expires_in : null,
    scopes, metadata: {
      missingScopes,
      profilePictureUrl: typeof user?.profile_image_url === "string" ? user.profile_image_url : null,
    },
  }];
}

async function saveConnectedAccount(userId: string, account: ConnectedAccount): Promise<void> {
  const missingScopes = Array.isArray(account.metadata?.missingScopes)
    ? account.metadata.missingScopes.filter((item): item is string => typeof item === "string")
    : [];
  const now = Date.now();
  const metadata = encryptMetadataTokens({
    ...account.metadata,
    ...(account.refreshToken ? { refreshToken: account.refreshToken } : {}),
    scopes: account.scopes,
    expiresAt: expiryFromDuration(account.expiresIn, now),
    refreshExpiresAt: expiryFromDuration(
      account.refreshExpiresIn ?? account.metadata?.refreshExpiresIn ?? account.metadata?.refresh_token_expires_in,
      now,
    ),
  });
  const status = missingScopes.length ? "needs_permissions" : "connected";
  const [existing] = await db.select({ id: socialAccountsTable.id })
    .from(socialAccountsTable)
    .where(and(
      eq(socialAccountsTable.userId, userId),
      eq(socialAccountsTable.platform, account.platform),
      eq(socialAccountsTable.accountId, account.accountId),
    ))
    .limit(1);
  if (existing) {
    await db.update(socialAccountsTable)
      .set({
        accountName: account.accountName,
        pageId: account.pageId ?? null,
        accessToken: encryptSocialToken(account.accessToken),
        metadata,
        status,
        connectedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(socialAccountsTable.id, existing.id), eq(socialAccountsTable.userId, userId)));
  } else {
    await db.insert(socialAccountsTable).values({
      userId,
      platform: account.platform,
      accountName: account.accountName,
      accountId: account.accountId,
      pageId: account.pageId ?? null,
      accessToken: encryptSocialToken(account.accessToken),
      metadata,
      status,
      connectedAt: new Date(),
    });
  }
}

export async function completeSocialOAuth(
  req: Request,
  res: ExpressResponse,
  expectedPlatform?: SocialPlatform,
): Promise<string> {
  const rawFlow = req.signedCookies?.[FLOW_COOKIE];
  clearSocialOAuthFlowCookie(res);
  if (typeof rawFlow !== "string") throw new Error("The connection request expired. Please start again.");
  let flow: OAuthFlow;
  try {
    flow = JSON.parse(rawFlow) as OAuthFlow;
  } catch {
    throw new Error("The connection request expired. Please start again.");
  }
  const platform = socialPlatform(flow.platform);
  const queryState = typeof req.query.state === "string" ? req.query.state : "";
  const code = typeof req.query.code === "string" ? req.query.code : "";
  if (
    !platform ||
    (expectedPlatform && flow.platform !== expectedPlatform) ||
    !flow.state ||
    flow.state !== queryState ||
    flow.expiresAt < Date.now() ||
    !flow.userId ||
    !code
  ) {
    throw new Error("The connection request could not be verified. Please start again.");
  }
  const token = await exchangeCode(platform, code, flow);
  const accounts = await connectedAccounts(platform, token);
  for (const account of accounts) await saveConnectedAccount(flow.userId, account);
  const url = appDashboardUrl();
  url.searchParams.set("social", "connected");
  url.searchParams.set("platform", platform);
  return url.toString();
}

export function socialOAuthFailureRedirect(platform: SocialPlatform, reason: string): string {
  const url = appDashboardUrl();
  url.searchParams.set("social", "error");
  url.searchParams.set("platform", platform);
  url.searchParams.set("error", reason === "access_denied" || reason === "permission_denied" ? "access_denied" : "connection_failed");
  return url.toString();
}

export function isSocialProviderConfigured(platform: SocialPlatform): boolean {
  return providerCredentials(platform) !== null && missingSocialOAuthConfiguration(platform).length === 0;
}

export function socialRequiredScopes(platform: SocialPlatform): string[] {
  return [...REQUIRED_SCOPES[platform]];
}
