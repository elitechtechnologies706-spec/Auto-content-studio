import { and, desc, eq } from "drizzle-orm";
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
  ListInstagramAccountsResponse,
} from "@workspace/api-zod";
import {
  activityLogsTable,
  analyticsTable,
  clientsTable,
  contentPiecesTable,
  db,
  mediaAssetsTable,
  socialAccountsTable,
  usersTable,
} from "@workspace/db";
import { getOwnedMediaFile } from "../lib/app-storage";
import { toPostResponse } from "../lib/content-response";
import { publishToPlatform } from "../lib/platform-publisher";
import { fetchPlatformInsights, PlatformInsightsError } from "../lib/platform-insights";
import { accountWithUsableToken } from "../lib/social-account-tokens";
import { getSocialAccountExpiryInfo } from "../lib/social-account-expiry";
import { decryptMetadataToken } from "../lib/social-token-crypto";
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

router.get("/auth/instagram", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const authorizationUrl = startSocialOAuth(req, res, authUser.id, "instagram");
  if (!authorizationUrl) {
    res.status(503).json({ error: "Instagram OAuth needs its Meta app credentials and redirect URI configured." });
    return;
  }
  res.redirect(302, authorizationUrl);
});

router.get("/auth/instagram/callback", async (req, res): Promise<void> => {
  if (typeof req.query.error === "string") {
    clearSocialOAuthFlowCookie(res);
    res.redirect(socialOAuthFailureRedirect("instagram", "permission_denied"));
    return;
  }
  try {
    res.redirect(302, await completeSocialOAuth(req, res, "instagram"));
  } catch (error) {
    const message = error instanceof Error ? error.message : "connection_failed";
    req.log.warn({ platform: "instagram", reason: message.slice(0, 120) }, "Instagram account connection failed");
    res.redirect(socialOAuthFailureRedirect("instagram", message));
  }
});

router.get("/accounts", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const accounts = await db.select({
    accountName: socialAccountsTable.accountName,
    status: socialAccountsTable.status,
    metadata: socialAccountsTable.metadata,
  }).from(socialAccountsTable)
    .where(and(
      eq(socialAccountsTable.userId, authUser.id),
      eq(socialAccountsTable.platform, "instagram"),
    ))
    .orderBy(desc(socialAccountsTable.connectedAt));
  const safeAccounts = accounts.map((account) => {
    const expiry = getSocialAccountExpiryInfo(account.metadata ?? {}).expiresAt;
    const expired = expiry !== null && Date.parse(expiry) <= Date.now();
    return {
      username: account.accountName.replace(/^@/, ""),
      status: expired && account.status === "connected" ? "expired" : account.status,
    };
  });
  res.json(ListInstagramAccountsResponse.parse(safeAccounts));
});

router.get("/instagram/test", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const [account] = await db.select().from(socialAccountsTable)
    .where(and(
      eq(socialAccountsTable.userId, authUser.id),
      eq(socialAccountsTable.platform, "instagram"),
    ))
    .orderBy(desc(socialAccountsTable.connectedAt))
    .limit(1);
  if (!account) {
    res.status(404).json({ statusCode: 404, result: "FAIL" });
    return;
  }

  let statusCode: number | null = null;
  let result: "PASS" | "FAIL" = "FAIL";
  try {
    const usableAccount = await accountWithUsableToken(account);
    const token = decryptMetadataToken(usableAccount.metadata ?? {}, "instagramUserToken") ||
      usableAccount.accessToken;
    const version = process.env.META_GRAPH_API_VERSION || "v26.0";
    const response = await fetch(
      `https://graph.facebook.com/${version}/me?fields=id,username`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(15_000),
      },
    );
    statusCode = response.status;
    result = response.ok ? "PASS" : "FAIL";
    if (response.body) await response.body.cancel().catch(() => {});
  } catch {
    // Never return provider response bodies, tokens, or error details.
  }
  res.json({ statusCode, result });
});

router.get("/social-accounts/providers", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const platforms = ["facebook", "instagram", "tiktok", "youtube", "x", "linkedin", "threads", "pinterest"] as const;
  const publishingPlatforms = new Set(["facebook", "instagram", "tiktok", "linkedin", "x"]);
  res.json(platforms.map((platform) => {
    const missingCredentials = missingSocialOAuthConfiguration(platform);
    return {
      platform,
      configured: missingCredentials.length === 0,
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
  const authorizationUrl = startSocialOAuth(req, res, authUser.id, platform);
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
  } catch (error) {
    const message = error instanceof Error ? error.message : "connection_failed";
    req.log.warn({ platform, reason: message.slice(0, 120) }, "Social account connection failed");
    res.redirect(socialOAuthFailureRedirect(platform, message));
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
  } catch (error) {
    const message = error instanceof Error ? error.message : "connection_failed";
    req.log.warn({ platform, reason: message.slice(0, 120) }, "Social account connection failed");
    res.redirect(socialOAuthFailureRedirect(platform, message));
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
  } catch (error) {
    const message = error instanceof Error ? error.message : "connection_failed";
    req.log.warn({ platform, reason: message.slice(0, 120) }, "Social account connection failed");
    res.redirect(socialOAuthFailureRedirect(platform, message));
  }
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
  await db.transaction(async (tx) => {
    await tx.insert(analyticsTable).values({
      userId: authUser.id,
      contentPieceId: post.id,
      socialAccountId: account.id,
      externalPostId: result.success ? result.externalId : null,
      platform: account.platform,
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
    platform: account.platform,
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
        platform: account.platform as "facebook" | "instagram" | "tiktok" | "linkedin" | "x",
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
