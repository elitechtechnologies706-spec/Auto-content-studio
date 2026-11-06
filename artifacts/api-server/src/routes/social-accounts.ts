import { and, desc, eq, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  DeleteSocialAccountParams,
  GetPlatformResultsQueryParams,
  GetPlatformResultsResponse,
  PublishSocialTestPostBody,
  PublishSocialTestPostParams,
  PublishSocialTestPostResponse,
  StartSocialAccountConnectionParams,
  StartSocialAccountConnectionResponse,
} from "@workspace/api-zod";
import {
  activityLogsTable,
  analyticsTable,
  clientsTable,
  contentPiecesTable,
  db,
  mediaAssetsTable,
  socialAccountsTable,
  type SocialAccount,
  usersTable,
} from "@workspace/db";
import { getOwnedMediaFile } from "../lib/app-storage";
import { toPostResponse } from "../lib/content-response";
import { publishToPlatform } from "../lib/platform-publisher";
import { fetchPlatformInsights, PlatformInsightsError } from "../lib/platform-insights";
import { accountWithUsableToken } from "../lib/social-account-tokens";
import { getSocialAccountExpiryInfo } from "../lib/social-account-expiry";
import { decryptMetadataToken, encryptSocialToken } from "../lib/social-token-crypto";
import {
  completeSocialOAuth,
  socialOAuthFailureRedirect,
  socialOAuthFlowPlatform,
  clearSocialOAuthFlowCookie,
  missingSocialOAuthConfiguration,
  socialPlatform,
  startSocialOAuth,
} from "../lib/social-oauth";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();
const SOCIAL_PLATFORM_ORDER = [
  "instagram", "facebook", "twitter", "linkedin", "tiktok",
  "youtube", "whatsapp", "threads", "pinterest", "telegram",
] as const;

function displayPlatform(platform: string) {
  return platform === "x" ? "twitter" : platform;
}

function publicConnectionStatus(status: string, expiresAt: string | null) {
  const expired = expiresAt !== null && Date.parse(expiresAt) <= Date.now();
  return expired || ["expired", "reconnect_required", "needs_permissions"].includes(status)
    ? "needs_reconnect"
    : status === "connected" ? "connected" : status;
}

async function testStoredSocialAccount(account: SocialAccount) {
  const platform = displayPlatform(account.platform);
  let statusCode: number | null = null;
  let result: "PASS" | "FAIL" = "FAIL";
  try {
    const usable = await accountWithUsableToken(account);
    const token = usable.accessToken;
    if (!token) return { platform, statusCode: null, result: "FAIL" as const };
    const version = process.env.META_GRAPH_API_VERSION || "v26.0";
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    let url = "";
    switch (platform) {
      case "instagram":
        url = `https://graph.facebook.com/${version}/me?fields=id,username`;
        if (account.metadata && typeof account.metadata.instagramUserToken === "string") {
          const userToken = decryptMetadataToken(account.metadata, "instagramUserToken");
          if (userToken) headers.Authorization = `Bearer ${userToken}`;
        }
        break;
      case "facebook":
        url = `https://graph.facebook.com/${version}/${encodeURIComponent(account.pageId || account.accountId || "")}?fields=id,name`;
        break;
      case "twitter":
      case "x":
        url = "https://api.x.com/2/users/me";
        break;
      case "linkedin":
        url = "https://api.linkedin.com/v2/userinfo";
        break;
      case "tiktok":
        url = "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username";
        break;
      case "youtube":
        url = "https://youtube.googleapis.com/youtube/v3/channels?part=snippet&mine=true";
        break;
      case "whatsapp":
        url = `https://graph.facebook.com/${version}/${encodeURIComponent(account.accountId || "")}?fields=display_phone_number,verified_name`;
        break;
      case "threads":
        url = "https://graph.threads.net/v1.0/me?fields=id,username";
        break;
      case "pinterest":
        url = "https://api.pinterest.com/v5/user_account";
        break;
      case "telegram": {
        const response = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/getMe`, {
          signal: AbortSignal.timeout(12_000),
        });
        statusCode = response.status;
        const data = await response.json().catch(() => ({})) as { ok?: unknown };
        result = response.ok && data.ok === true ? "PASS" : "FAIL";
        break;
      }
      default:
        return { platform: displayPlatform(account.platform), statusCode: null, result: "FAIL" as const };
    }
    if (platform !== "telegram") {
      if (!url) return { platform, statusCode: null, result: "FAIL" as const };
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(12_000) });
      statusCode = response.status;
      result = response.ok ? "PASS" : "FAIL";
      if (response.body) await response.body.cancel().catch(() => {});
    }
  } catch {
    // Return only status and result; provider bodies and tokens stay private.
  }
  return { platform: displayPlatform(account.platform), statusCode, result };
}

async function saveManualSocialAccount(input: {
  userId: string;
  platform: "whatsapp" | "telegram";
  accountId: string;
  accountName: string;
  accessToken: string;
  metadata?: Record<string, unknown>;
}) {
  const encrypted = encryptSocialToken(input.accessToken);
  const [existing] = await db.select({ id: socialAccountsTable.id }).from(socialAccountsTable)
    .where(and(
      eq(socialAccountsTable.userId, input.userId),
      eq(socialAccountsTable.platform, input.platform),
      eq(socialAccountsTable.accountId, input.accountId),
    ))
    .limit(1);
  const values = {
    userId: input.userId,
    platform: input.platform,
    accountId: input.accountId,
    pageId: null,
    accountName: input.accountName,
    accessToken: encrypted,
    status: "connected",
    metadata: { connectionMethod: "manual", ...(input.metadata ?? {}) },
    connectedAt: new Date(),
    updatedAt: new Date(),
  };
  if (existing) {
    await db.update(socialAccountsTable).set(values).where(eq(socialAccountsTable.id, existing.id));
  } else {
    await db.insert(socialAccountsTable).values(values);
  }
}

router.get("/social-accounts/providers", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const publishingPlatforms = new Set(["facebook", "instagram", "tiktok", "linkedin", "x", "twitter"]);
  res.json(SOCIAL_PLATFORM_ORDER.map((entry) => {
    const platform = socialPlatform(entry)!;
    const missingCredentials = missingSocialOAuthConfiguration(platform);
    return {
      platform,
      configured: platform === "telegram"
        ? missingCredentials.length === 0
        : platform !== "whatsapp" && missingCredentials.length === 0,
      missingCredentials,
      publishingSupported: publishingPlatforms.has(platform),
    };
  }));
});

router.get("/social-accounts", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const accounts = await db.select().from(socialAccountsTable)
    .where(eq(socialAccountsTable.userId, authUser.id))
    .orderBy(desc(socialAccountsTable.connectedAt));
  res.json(accounts.map((account) => {
    const metadata = account.metadata ?? {};
    const expiryInfo = getSocialAccountExpiryInfo(metadata);
    const rawExpiry = expiryInfo.expiresAt;
    const isExpired = rawExpiry !== null && Date.parse(rawExpiry) <= Date.now();
    const status = isExpired && account.status === "connected" ? "expired" : account.status;
    return {
      id: account.id,
      platform: account.platform,
      accountName: account.accountName,
      accountId: account.accountId,
      status,
      connectedAt: account.connectedAt,
      expiresAt: rawExpiry,
      refreshExpiresAt: expiryInfo.refreshExpiresAt,
      expiresSoon: expiryInfo.expiresSoon,
      expiryDataAvailable: expiryInfo.expiryDataAvailable,
      scopes: Array.isArray(metadata.scopes) ? metadata.scopes.filter((value): value is string => typeof value === "string") : [],
      missingScopes: Array.isArray(metadata.missingScopes) ? metadata.missingScopes.filter((value): value is string => typeof value === "string") : [],
      lastError: typeof metadata.lastError === "string" ? metadata.lastError : null,
    };
  }));
});

router.post("/social-accounts/:platform/connect", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const params = StartSocialAccountConnectionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Choose one of the supported social platforms." });
    return;
  }
  const platform = socialPlatform(params.data.platform);
  if (!platform) {
    res.status(400).json({ error: "Choose one of the supported social platforms." });
    return;
  }
  let authorizationUrl: string | null = null;
  try {
    authorizationUrl = startSocialOAuth(req, res, authUser.id, platform);
  } catch {
    res.status(503).json({ error: "Platform OAuth setup is incomplete in Netlify environment variables." });
    return;
  }
  if (!authorizationUrl) {
      const missingCredentials = missingSocialOAuthConfiguration(platform);
    res.status(503).json({
      error: `${platform} account connections need these server secrets: ${missingCredentials.join(", ")}.`,
    });
    return;
  }
  res.json(StartSocialAccountConnectionResponse.parse({ authorizationUrl }));
});

router.get("/social-accounts/oauth/callback/:platform", async (req, res): Promise<void> => {
  const platform = socialPlatform(req.params.platform);
  if (!platform) {
    res.status(400).send("Unsupported social platform.");
    return;
  }
  if (typeof req.query.error === "string") {
    res.redirect(socialOAuthFailureRedirect(platform, "permission_denied"));
    return;
  }
  try {
    const destination = await completeSocialOAuth(req, res, platform);
    res.redirect(destination);
  } catch {
    req.log.warn({ platform }, "Social account OAuth callback failed");
    res.redirect(socialOAuthFailureRedirect(platform, "connection_failed"));
  }
});

router.get("/auth/callback/:platform", async (req, res): Promise<void> => {
  const platform = socialPlatform(req.params.platform);
  if (!platform) {
    res.status(400).send("Unsupported social platform.");
    return;
  }
  if (typeof req.query.error === "string") {
    clearSocialOAuthFlowCookie(res);
    res.redirect(socialOAuthFailureRedirect(platform, "permission_denied"));
    return;
  }
  try {
    const destination = await completeSocialOAuth(req, res, platform);
    res.redirect(destination);
  } catch {
    req.log.warn({ platform }, "Social account OAuth callback failed");
    res.redirect(socialOAuthFailureRedirect(platform, "connection_failed"));
  }
});

router.get("/auth/callback", async (req, res): Promise<void> => {
  const platform = socialOAuthFlowPlatform(req);
  if (!platform) {
    clearSocialOAuthFlowCookie(res);
    res.status(400).send("The social account connection request expired. Start the connection again.");
    return;
  }
  if (typeof req.query.error === "string") {
    clearSocialOAuthFlowCookie(res);
    res.redirect(socialOAuthFailureRedirect(platform, "permission_denied"));
    return;
  }
  try {
    const destination = await completeSocialOAuth(req, res, platform);
    res.redirect(destination);
  } catch {
    req.log.warn({ platform }, "Social account OAuth callback failed");
    res.redirect(socialOAuthFailureRedirect(platform, "connection_failed"));
  }
});

router.get("/auth/:platform", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const platform = socialPlatform(req.params.platform);
  if (!platform) {
    res.status(400).json({ error: "Choose one of the supported social platforms." });
    return;
  }
  if (platform === "whatsapp" || platform === "telegram") {
    res.status(400).json({ error: "This platform uses manual connection setup." });
    return;
  }
  try {
    const authorizationUrl = startSocialOAuth(req, res, authUser.id, platform);
    if (!authorizationUrl) {
      res.status(503).json({ error: "Platform OAuth setup is incomplete in Netlify environment variables." });
      return;
    }
    res.redirect(302, authorizationUrl);
  } catch {
    res.status(503).json({ error: "Platform OAuth setup is incomplete in Netlify environment variables." });
  }
});

router.get("/auth/:platform/callback", async (req, res): Promise<void> => {
  const platform = socialPlatform(req.params.platform);
  if (!platform || platform === "whatsapp" || platform === "telegram") {
    res.status(400).send("Unsupported OAuth platform.");
    return;
  }
  if (typeof req.query.error === "string") {
    clearSocialOAuthFlowCookie(res);
    const error = req.query.error === "access_denied" ? "access_denied" : "permission_denied";
    res.redirect(302, socialOAuthFailureRedirect(platform, error));
    return;
  }
  try {
    res.redirect(302, await completeSocialOAuth(req, res, platform));
  } catch {
    req.log.warn({ platform }, "Social account OAuth callback failed");
    res.redirect(302, socialOAuthFailureRedirect(platform, "connection_failed"));
  }
});

router.get("/accounts", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const accounts = await db.select().from(socialAccountsTable)
    .where(eq(socialAccountsTable.userId, authUser.id))
    .orderBy(desc(socialAccountsTable.connectedAt));
  const rows: { id: string | null; platform: string; username: string | null; status: string; configured: boolean }[] = [];
  for (const platform of SOCIAL_PLATFORM_ORDER) {
    const matching = accounts.filter((account) => displayPlatform(account.platform) === platform);
    const parsedPlatform = socialPlatform(platform)!;
    const missing = missingSocialOAuthConfiguration(parsedPlatform);
    const configured = platform === "telegram"
      ? missing.length === 0
      : platform !== "whatsapp" && missing.length === 0;
    if (matching.length === 0) {
      rows.push({
        id: null,
        platform,
        username: null,
        status: platform === "whatsapp" ? "setup_needed_manual" : configured ? "not_connected" : "setup_needed",
        configured,
      });
      continue;
    }
    rows.push(...matching.map((account) => ({
      id: account.id,
      platform,
      username: account.accountName.replace(/^@/, ""),
      status: publicConnectionStatus(
        account.status,
        getSocialAccountExpiryInfo(account.metadata ?? {}).expiresAt,
      ),
      configured: true,
    })));
  }
  res.json(rows);
});

router.post("/accounts/whatsapp", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
  const phoneNumberId = typeof body.phoneNumberId === "string" ? body.phoneNumberId.trim() : "";
  const accessToken = typeof body.accessToken === "string" ? body.accessToken.trim() : "";
  const businessName = typeof body.businessName === "string" ? body.businessName.trim() : "";
  if (!/^\d{5,30}$/.test(phoneNumberId) || accessToken.length < 20 || businessName.length < 1 || businessName.length > 120) {
    res.status(400).json({ error: "Enter a valid Phone Number ID, WhatsApp token, and business name." });
    return;
  }
  if (missingSocialOAuthConfiguration("whatsapp").some((item) => item.includes("SESSION_SECRET"))) {
    res.status(503).json({ error: "Token encryption is not configured on the server." });
    return;
  }
  try {
    const version = process.env.META_GRAPH_API_VERSION || "v26.0";
    const response = await fetch(
      `https://graph.facebook.com/${version}/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name`,
      { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(12_000) },
    );
    if (!response.ok) {
      if (response.body) await response.body.cancel().catch(() => {});
      res.status(400).json({ error: "WhatsApp could not verify this Phone Number ID and token." });
      return;
    }
    const profile = await response.json().catch(() => ({})) as {
      display_phone_number?: unknown;
      verified_name?: unknown;
    };
    await saveManualSocialAccount({
      userId: authUser.id,
      platform: "whatsapp",
      accountId: phoneNumberId,
      accountName: businessName,
      accessToken,
      metadata: {
        displayPhoneNumber: typeof profile.display_phone_number === "string" ? profile.display_phone_number : null,
        verifiedName: typeof profile.verified_name === "string" ? profile.verified_name : null,
      },
    });
    res.status(201).json({ platform: "whatsapp", username: businessName, status: "connected" });
  } catch {
    res.status(400).json({ error: "WhatsApp could not verify this Phone Number ID and token." });
  }
});

router.post("/accounts/telegram", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const body = req.body && typeof req.body === "object" ? req.body as Record<string, unknown> : {};
  const botToken = typeof body.botToken === "string" ? body.botToken.trim() : "";
  const chatId = typeof body.chatId === "string" ? body.chatId.trim() : "";
  const businessName = typeof body.businessName === "string" ? body.businessName.trim() : "";
  if (!/^\d{5,}:[A-Za-z0-9_-]{20,}$/.test(botToken) ||
      !/^(?:-?\d+|@[A-Za-z0-9_]{5,32})$/.test(chatId) ||
      businessName.length < 1 || businessName.length > 120) {
    res.status(400).json({ error: "Enter a valid Telegram bot token, chat ID, and business name." });
    return;
  }
  if (missingSocialOAuthConfiguration("telegram").some((item) => item.includes("SESSION_SECRET"))) {
    res.status(503).json({ error: "Token encryption is not configured on the server." });
    return;
  }
  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/getMe`, {
      signal: AbortSignal.timeout(12_000),
    });
    const payload = await response.json().catch(() => ({})) as {
      ok?: unknown;
      result?: { username?: unknown; first_name?: unknown };
    };
    if (!response.ok || payload.ok !== true) {
      res.status(400).json({ error: "Telegram could not verify this bot token." });
      return;
    }
    const username = typeof payload.result?.username === "string"
      ? `@${payload.result.username}`
      : businessName;
    await saveManualSocialAccount({
      userId: authUser.id,
      platform: "telegram",
      accountId: chatId,
      accountName: username,
      accessToken: botToken,
      metadata: { businessName },
    });
    res.status(201).json({ platform: "telegram", username, status: "connected" });
  } catch {
    res.status(400).json({ error: "Telegram could not verify this bot token." });
  }
});

router.post("/accounts/:id/disconnect", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const params = DeleteSocialAccountParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "The social account ID is invalid." });
    return;
  }
  const removed = await db.transaction(async (tx) => {
    const [account] = await tx.delete(socialAccountsTable)
      .where(and(
        eq(socialAccountsTable.id, params.data.id),
        eq(socialAccountsTable.userId, authUser.id),
      ))
      .returning({ id: socialAccountsTable.id });
    if (!account) return false;
    await tx.update(usersTable)
      .set({
        defaultSocialAccountIds: sql`array_remove(${usersTable.defaultSocialAccountIds}, ${account.id}::text)`,
        updatedAt: new Date(),
      })
      .where(eq(usersTable.id, authUser.id));
    return true;
  });
  if (!removed) {
    res.status(404).json({ error: "Social account not found." });
    return;
  }
  res.status(204).end();
});

router.get("/test-all", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const accounts = await db.select().from(socialAccountsTable)
    .where(eq(socialAccountsTable.userId, authUser.id));
  const results = await Promise.all(accounts.map(testStoredSocialAccount));
  res.json(results);
});

router.get("/:platform/test", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const platform = socialPlatform(req.params.platform);
  if (!platform) {
    res.status(400).json({ error: "Unsupported social platform." });
    return;
  }
  const accounts = await db.select().from(socialAccountsTable)
    .where(eq(socialAccountsTable.userId, authUser.id))
    .orderBy(desc(socialAccountsTable.connectedAt));
  const account = accounts.find((item) => displayPlatform(item.platform) === displayPlatform(platform));
  if (!account) {
    res.status(404).json({ platform: displayPlatform(platform), statusCode: 404, result: "FAIL" });
    return;
  }
  res.json(await testStoredSocialAccount(account));
});

router.delete("/social-accounts/:id", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const params = DeleteSocialAccountParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "The social account ID is invalid." });
    return;
  }
  const removed = await db.transaction(async (tx) => {
    const [account] = await tx.delete(socialAccountsTable)
      .where(and(
        eq(socialAccountsTable.id, params.data.id),
        eq(socialAccountsTable.userId, authUser.id),
      ))
      .returning({ id: socialAccountsTable.id });
    if (!account) return null;

    const [profile] = await tx.select({
      defaultSocialAccountIds: usersTable.defaultSocialAccountIds,
    }).from(usersTable).where(eq(usersTable.id, authUser.id)).limit(1);
    if (profile) {
      await tx.update(usersTable)
        .set({
          defaultSocialAccountIds: profile.defaultSocialAccountIds.filter((id) => id !== account.id),
          updatedAt: new Date(),
        })
        .where(eq(usersTable.id, authUser.id));
    }
    return account;
  });
  if (!removed) {
    res.status(404).json({ error: "Social account not found." });
    return;
  }
  res.sendStatus(204);
});

router.post("/social-accounts/:id/test", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const params = PublishSocialTestPostParams.safeParse(req.params);
  const body = PublishSocialTestPostBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Select a valid connected account and one of your posts." });
    return;
  }
  const [account] = await db.select().from(socialAccountsTable)
    .where(and(
      eq(socialAccountsTable.id, params.data.id),
      eq(socialAccountsTable.userId, authUser.id),
    ))
    .limit(1);
  if (!account) {
    res.status(404).json({ error: "Social account not found." });
    return;
  }
  const [post] = await db.select().from(contentPiecesTable)
    .where(and(
      eq(contentPiecesTable.id, body.data.postId),
      eq(contentPiecesTable.userId, authUser.id),
    ))
    .limit(1);
  if (!post) {
    res.status(404).json({ error: "Post not found in your business workspace." });
    return;
  }
  if (post.mediaUrl) {
    const expectedPrefix = `/api/storage/objects/uploads/${authUser.id}/`;
    const cloudinaryRoute = post.mediaUrl.match(/^\/api\/media-assets\/([0-9a-f-]{36})\/content$/i);
    if (cloudinaryRoute) {
      const [asset] = await db.select({
        userId: mediaAssetsTable.userId,
        clientId: mediaAssetsTable.clientId,
        provider: mediaAssetsTable.provider,
      }).from(mediaAssetsTable).where(eq(mediaAssetsTable.id, cloudinaryRoute[1])).limit(1);
      if (!asset || asset.userId !== authUser.id || asset.provider !== "cloudinary" ||
        (post.clientId && asset.clientId !== post.clientId)) {
        res.status(403).json({ error: "Test publishing can only use media uploaded to your business account." });
        return;
      }
    } else if (post.mediaUrl.startsWith(expectedPrefix)) {
      try {
        await getOwnedMediaFile(authUser.id, post.mediaUrl.slice("/api/storage".length));
      } catch {
        res.status(400).json({ error: "The post's media is no longer available. Upload it again before testing." });
        return;
      }
    } else if (post.mediaUrl.startsWith("https://res.cloudinary.com/")) {
      const [asset] = await db.select({ id: mediaAssetsTable.id, clientId: mediaAssetsTable.clientId }).from(mediaAssetsTable)
        .where(and(
          eq(mediaAssetsTable.userId, authUser.id),
          eq(mediaAssetsTable.publicUrl, post.mediaUrl),
        )).limit(1);
      if (!asset || (post.clientId && asset.clientId !== post.clientId)) {
        res.status(403).json({ error: "Test publishing can only use media uploaded to your business account." });
        return;
      }
    } else {
      res.status(403).json({ error: "Test publishing can only use media uploaded to your business account." });
      return;
    }
  }

  const result = await publishToPlatform({ account, post, mediaReadUrl: null });
  const savedPlatform = account.platform === "twitter" ? "x" : account.platform;
  await db.transaction(async (tx) => {
    await tx.insert(analyticsTable).values({
      userId: authUser.id,
      contentPieceId: post.id,
      socialAccountId: account.id,
      externalPostId: result.success ? result.externalId : null,
      platform: savedPlatform,
      status: result.success ? "PUBLISHED" : "FAILED",
      note: result.note,
      insightsStatus: result.success ? "pending" : "unavailable",
      insightsNote: result.success ? null : "Insights are available only after a post is successfully published.",
      source: "platform_api_test",
      performanceLabel: "UNRATED",
    });
    await tx.insert(activityLogsTable).values({
      userId: authUser.id,
      action: result.success ? "social_test_published" : "social_test_failed",
      message: result.success
        ? `A test post was sent to ${account.platform} (${account.accountName}).`
        : `A test post could not be sent to ${account.platform} (${account.accountName}).`,
    });
  });
  res.json(PublishSocialTestPostResponse.parse({
    platform: savedPlatform,
    accountName: account.accountName,
    post: toPostResponse(post),
    success: result.success,
    externalId: result.externalId,
    note: result.note,
    publishedAt: result.success ? new Date().toISOString() : null,
  }));
});

router.get("/analytics/platform-results", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const query = GetPlatformResultsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: "The selected client is invalid." });
    return;
  }
  const clientId = query.data.clientId;
  if (clientId) {
    const [client] = await db
      .select({ userId: clientsTable.userId })
      .from(clientsTable)
      .where(eq(clientsTable.id, clientId))
      .limit(1);
    if (!client) {
      res.status(404).json({ error: "Client not found." });
      return;
    }
    if (client.userId !== authUser.id) {
      res.status(403).json({ error: "You cannot view another workspace's client results." });
      return;
    }
  }
  const results = await db.select({
    id: analyticsTable.id,
    socialAccountId: analyticsTable.socialAccountId,
    externalPostId: analyticsTable.externalPostId,
    platform: analyticsTable.platform,
    status: analyticsTable.status,
    note: analyticsTable.note,
    source: analyticsTable.source,
    createdAt: analyticsTable.createdAt,
    title: contentPiecesTable.title,
    reach: analyticsTable.reach,
    views: analyticsTable.views,
    likes: analyticsTable.likes,
    comments: analyticsTable.comments,
    unsupportedMetrics: analyticsTable.unsupportedMetrics,
    insightsStatus: analyticsTable.insightsStatus,
    insightsNote: analyticsTable.insightsNote,
    metricsCheckedAt: analyticsTable.metricsCheckedAt,
    metricsRefreshedAt: analyticsTable.metricsRefreshedAt,
  })
    .from(analyticsTable)
    .leftJoin(contentPiecesTable, eq(analyticsTable.contentPieceId, contentPiecesTable.id))
    .where(
      and(
        eq(analyticsTable.userId, authUser.id),
        clientId ? eq(contentPiecesTable.clientId, clientId) : undefined,
      ),
    )
    .orderBy(desc(analyticsTable.createdAt))
    .limit(30);
  const accounts = await db.select().from(socialAccountsTable)
    .where(eq(socialAccountsTable.userId, authUser.id));
  const accountsById = new Map(accounts.map((account) => [account.id, account]));
  const now = Date.now();
  const refreshed = await Promise.all(results.map(async (result) => {
    if (result.status !== "PUBLISHED" || !result.externalPostId || !result.socialAccountId) {
      if (result.insightsStatus === "pending") {
        const insightsNote = result.status === "PUBLISHED"
          ? "The platform did not return a post ID, so insights cannot be fetched."
          : "Insights are available only after a post is successfully published.";
        await db.update(analyticsTable)
          .set({ insightsStatus: "unavailable", insightsNote, metricsCheckedAt: new Date() })
          .where(and(eq(analyticsTable.id, result.id), eq(analyticsTable.userId, authUser.id)));
        return { ...result, insightsStatus: "unavailable", insightsNote, metricsCheckedAt: new Date() };
      }
      return result;
    }

    const account = accountsById.get(result.socialAccountId);
    if (!account) {
      const checkedAt = new Date();
      const insightsNote = "The connected account is no longer available. Reconnect it to refresh post insights.";
      await db.update(analyticsTable)
        .set({ insightsStatus: "unavailable", insightsNote, metricsCheckedAt: checkedAt })
        .where(and(eq(analyticsTable.id, result.id), eq(analyticsTable.userId, authUser.id)));
      return { ...result, insightsStatus: "unavailable", insightsNote, metricsCheckedAt: checkedAt };
    }
    const checkIsFresh = result.metricsCheckedAt &&
      now - result.metricsCheckedAt.getTime() < (result.insightsStatus === "unsupported" ? 24 : 6) * 60 * 60_000;
    const permissionRestored = account.status === "connected" &&
      (result.insightsStatus === "reconnect_required" || result.insightsStatus === "permissions_required");
    if (checkIsFresh && !permissionRestored) return result;

    const checkedAt = new Date();
    try {
      const usableAccount = await accountWithUsableToken(account);
      const accessToken = usableAccount.accessToken?.trim();
      if (!accessToken) throw new Error("Access token unavailable.");
      const insights = await fetchPlatformInsights({
        platform: (account.platform === "twitter" ? "x" : account.platform) as "facebook" | "instagram" | "tiktok" | "linkedin" | "x",
        externalPostId: result.externalPostId,
        accessToken,
      });
      const update = {
        reach: insights.reach ?? 0,
        views: insights.views ?? 0,
        likes: insights.likes ?? 0,
        comments: insights.comments ?? 0,
        unsupportedMetrics: insights.unsupportedMetrics,
        insightsStatus: "refreshed",
        insightsNote: null,
        metricsCheckedAt: checkedAt,
        metricsRefreshedAt: checkedAt,
      };
      await db.update(analyticsTable)
        .set(update)
        .where(and(eq(analyticsTable.id, result.id), eq(analyticsTable.userId, authUser.id)));
      return { ...result, ...update };
    } catch (error) {
      const statusCode = error instanceof PlatformInsightsError ? error.statusCode : null;
      const errorMessage = error instanceof Error ? error.message.toLowerCase() : "";
      const needsPermissions = statusCode === 403 || /permission|scope/.test(errorMessage);
      const expired = statusCode === 401 || /expired|reconnect|unauthorized/.test(errorMessage);
      const insightsStatus = needsPermissions ? "permissions_required" : expired ? "reconnect_required" : "unavailable";
      const insightsNote = needsPermissions
        ? "This account needs permission to read post insights. Reconnect it and approve the requested access."
        : expired
          ? "This account’s access has expired. Reconnect it to refresh post insights."
          : "The platform could not provide post insights. Try again later.";
      if (needsPermissions || expired) {
        await db.update(socialAccountsTable)
          .set({
            status: needsPermissions ? "needs_permissions" : "expired",
            metadata: {
              ...(account.metadata ?? {}),
              lastError: insightsNote,
            },
            updatedAt: checkedAt,
          })
          .where(and(eq(socialAccountsTable.id, account.id), eq(socialAccountsTable.userId, authUser.id)));
      }
      await db.update(analyticsTable)
        .set({ insightsStatus, insightsNote, metricsCheckedAt: checkedAt })
        .where(and(eq(analyticsTable.id, result.id), eq(analyticsTable.userId, authUser.id)));
      return { ...result, insightsStatus, insightsNote, metricsCheckedAt: checkedAt };
    }
  }));

  res.json(GetPlatformResultsResponse.parse(refreshed.map((result) => {
    const unsupported = result.unsupportedMetrics ?? [];
    const isReady = result.insightsStatus === "refreshed";
    return {
      id: result.id,
      platform: result.platform,
      status: result.status,
      note: result.note,
      source: result.source,
      createdAt: result.createdAt,
      title: result.title,
      reach: isReady && !unsupported.includes("reach") ? result.reach : null,
      views: isReady && !unsupported.includes("views") ? result.views : null,
      likes: isReady && !unsupported.includes("likes") ? result.likes : null,
      comments: isReady && !unsupported.includes("comments") ? result.comments : null,
      unsupportedMetrics: unsupported,
      insightsStatus: result.insightsStatus,
      insightsNote: result.insightsNote,
      metricsCheckedAt: result.metricsCheckedAt,
      metricsRefreshedAt: result.metricsRefreshedAt,
    };
  })));
});

export default router;
