import { and, desc, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  DeleteSocialAccountParams,
  PublishSocialTestPostBody,
  PublishSocialTestPostParams,
  PublishSocialTestPostResponse,
  StartSocialAccountConnectionParams,
  StartSocialAccountConnectionResponse,
} from "@workspace/api-zod";
import {
  activityLogsTable,
  analyticsTable,
  contentPiecesTable,
  db,
  socialAccountsTable,
  usersTable,
} from "@workspace/db";
import { getOwnedMediaFile } from "../lib/app-storage";
import { toPostResponse } from "../lib/content-response";
import { publishToPlatform } from "../lib/platform-publisher";
import {
  completeSocialOAuth,
  socialOAuthFailureRedirect,
  socialPlatform,
  startSocialOAuth,
} from "../lib/social-oauth";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();

router.get("/social-accounts", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const accounts = await db.select().from(socialAccountsTable)
    .where(eq(socialAccountsTable.userId, authUser.id))
    .orderBy(desc(socialAccountsTable.connectedAt));
  res.json(accounts.map((account) => {
    const metadata = account.metadata ?? {};
    const rawExpiry = typeof metadata.expiresAt === "string" ? metadata.expiresAt : null;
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
    res.status(503).json({
      error: `${platform} account connections are not configured yet. Add the platform's OAuth app credentials to workspace secrets.`,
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
    if (!post.mediaUrl.startsWith(expectedPrefix)) {
      res.status(403).json({ error: "Test publishing can only use media uploaded to your business account." });
      return;
    }
    try {
      await getOwnedMediaFile(authUser.id, post.mediaUrl.slice("/api/storage".length));
    } catch {
      res.status(400).json({ error: "The post's media is no longer available. Upload it again before testing." });
      return;
    }
  }

  const result = await publishToPlatform({ account, post, mediaReadUrl: null });
  await db.transaction(async (tx) => {
    await tx.insert(analyticsTable).values({
      userId: authUser.id,
      contentPieceId: post.id,
      platform: account.platform,
      status: result.success ? "PUBLISHED" : "FAILED",
      note: result.note,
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
  const results = await db.select({
    id: analyticsTable.id,
    platform: analyticsTable.platform,
    status: analyticsTable.status,
    note: analyticsTable.note,
    source: analyticsTable.source,
    createdAt: analyticsTable.createdAt,
    title: contentPiecesTable.title,
  })
    .from(analyticsTable)
    .leftJoin(contentPiecesTable, eq(analyticsTable.contentPieceId, contentPiecesTable.id))
    .where(eq(analyticsTable.userId, authUser.id))
    .orderBy(desc(analyticsTable.createdAt))
    .limit(30);
  res.json(results);
});

export default router;
