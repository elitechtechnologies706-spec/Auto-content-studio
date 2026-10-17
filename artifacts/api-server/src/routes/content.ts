import { and, count, eq, gte, gt, inArray, lt, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  GeneratePostBody,
  GeneratePostResponse,
  UpdatePostBody,
  UpdatePostParams,
  UpdatePostResponse,
  UpdatePostStatusBody,
  UpdatePostStatusParams,
  UpdatePostStatusResponse,
} from "@workspace/api-zod";
import {
  activityLogsTable,
  brandProfilesTable,
  campaignsTable,
  clientsTable,
  contentPiecesTable,
  db,
  mediaAssetsTable,
  subscriptionsTable,
  usersTable,
} from "@workspace/db";
import { toPostResponse } from "../lib/content-response";
import { formatUG, generatePost, hashtagsForTopic, whatsappUrl } from "../lib/content-generation";
import { removeWhatsAppContactDetails } from "../lib/whatsapp-copy";
import { analyzeImage } from "../lib/ai-provider";
import { kampalaMonthStart, monthlyPostLimit } from "../lib/subscription-access";
import {
  createVisionImageFromPrivateMedia,
  createVisionImageFromPrivateThumbnail,
  appendWhatsAppEndCard,
} from "../lib/media-processing";
import { evaluatePostQuality } from "../lib/post-quality";
import { getOwnedMediaFile } from "../lib/app-storage";
import { scheduleApprovedPost } from "../lib/content-scheduler";
import { selectPostPlatforms } from "../lib/platforms";
import { validateSocialAccountIds } from "../lib/social-account-selection";
import { requireAuthenticatedUser } from "../lib/supabase-auth";
import { getContentAccess, TRIAL_DURATION_MS } from "../lib/subscription-access";

const router: IRouter = Router();
const editableStatuses = ["DRAFT", "REVIEW"] as const;

function paywallMessage(reason: string | null): string {
  switch (reason) {
    case "demo_post_used":
      return "Your free post has been used. Choose a plan to continue creating content.";
    case "trial_expired":
      return "Your 7-day demo has ended. Choose a plan to continue creating content.";
    case "payment_failed":
      return "Your account is paused because payment needs attention.";
    case "subscription_expired":
      return "Your subscription has expired. Renew to continue creating content.";
    default:
      return "Choose a plan to continue creating content.";
  }
}

router.post("/posts/generate", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const input = GeneratePostBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: "Enter a topic of at least three characters, or upload an image or video." });
    return;
  }
  const requestedTopic = input.data.topic?.trim() || "";
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, authUser.id))
    .limit(1);
  if (!user) {
    res.status(404).json({ error: "Profile not found." });
    return;
  }
  let clientId: string | null = input.data.clientId ?? null;
  if (clientId) {
    const [client] = await db
      .select({ id: clientsTable.id, userId: clientsTable.userId })
      .from(clientsTable)
      .where(eq(clientsTable.id, clientId))
      .limit(1);
    if (!client) {
      res.status(404).json({ error: "Client not found." });
      return;
    }
    if (client.userId !== authUser.id) {
      res.status(403).json({ error: "You cannot create a post for another workspace's client." });
      return;
    }
  }
  let campaign: { id: string; name: string; objective: string } | null = null;
  if (input.data.campaignId) {
    const [ownedCampaign] = await db
      .select({
        id: campaignsTable.id,
        userId: campaignsTable.userId,
        name: campaignsTable.name,
        objective: campaignsTable.objective,
        status: campaignsTable.status,
      })
      .from(campaignsTable)
      .where(eq(campaignsTable.id, input.data.campaignId))
      .limit(1);
    if (!ownedCampaign) {
      res.status(404).json({ error: "Campaign not found." });
      return;
    }
    if (ownedCampaign.userId !== authUser.id) {
      res.status(403).json({ error: "You cannot create content for another workspace's campaign." });
      return;
    }
    if (ownedCampaign.status !== "ACTIVE") {
      res.status(409).json({ error: "This campaign is not active." });
      return;
    }
    campaign = {
      id: ownedCampaign.id,
      name: ownedCampaign.name,
      objective: ownedCampaign.objective,
    };
  }
  if (!user.businessName?.trim()) {
    res.status(400).json({ error: "Save your business name before creating a post." });
    return;
  }

  if (input.data.replaceDraftId) {
    const [retryOwner] = await db
      .select({
        userId: contentPiecesTable.userId,
        status: contentPiecesTable.status,
        clientId: contentPiecesTable.clientId,
      })
      .from(contentPiecesTable)
      .where(eq(contentPiecesTable.id, input.data.replaceDraftId))
      .limit(1);
    if (!retryOwner) {
      res.status(404).json({ error: "Draft to retry was not found." });
      return;
    }
    if (retryOwner.userId !== authUser.id) {
      res.status(403).json({ error: "You cannot regenerate another user's draft." });
      return;
    }
    if (!editableStatuses.includes(retryOwner.status as (typeof editableStatuses)[number])) {
      res.status(409).json({ error: "Only a draft can be retried." });
      return;
    }
    if (clientId && clientId !== retryOwner.clientId) {
      res.status(400).json({ error: "A draft must stay with its original client." });
      return;
    }
    clientId ??= retryOwner.clientId;
  }

  const [subscription] = await db
    .select({
      status: subscriptionsTable.status,
      createdAt: subscriptionsTable.createdAt,
      demosUsed: subscriptionsTable.demosUsed,
      demoUnlocked: subscriptionsTable.demoUnlocked,
      lifetimeAccess: subscriptionsTable.lifetimeAccess,
      currentPeriodEnd: subscriptionsTable.currentPeriodEnd,
      plan: subscriptionsTable.plan,
    })
    .from(subscriptionsTable)
    .where(eq(subscriptionsTable.userId, authUser.id))
    .limit(1);
  const administratorOwnAccount =
    authUser.isAdmin === true && authUser.actorId === authUser.id;
  const access = getContentAccess(subscription, new Date(), administratorOwnAccount);
  const canRetryUsedDemo =
    Boolean(input.data.replaceDraftId) &&
    access.paywallReason === "demo_post_used" &&
    access.subscriptionStatus === "free_demo" &&
    access.trialEndsAt !== null &&
    Date.now() < access.trialEndsAt.getTime();
  if (!access.allowed && !canRetryUsedDemo) {
    res.status(402).json({ error: paywallMessage(access.paywallReason) });
    return;
  }
  if (
    !input.data.replaceDraftId &&
    !administratorOwnAccount &&
    !subscription?.lifetimeAccess &&
    ["active", "paid", "trialing"].includes(subscription?.status ?? "")
  ) {
    const limit = monthlyPostLimit(subscription?.plan);
    if (limit !== null) {
      const [monthlyPosts] = await db
        .select({ value: count() })
        .from(contentPiecesTable)
        .where(and(
          eq(contentPiecesTable.userId, authUser.id),
          gte(contentPiecesTable.createdAt, kampalaMonthStart()),
        ));
      if (Number(monthlyPosts?.value ?? 0) >= limit) {
        res.status(402).json({ error: `This plan includes ${limit} posts per month. Choose a higher plan to continue creating.` });
        return;
      }
    }
  }

  const [brand] = await db
    .select()
    .from(brandProfilesTable)
    .where(eq(brandProfilesTable.userId, authUser.id))
    .limit(1);

  let reservedDemoSlot = false;
  try {
    const userMediaPrefix = `/api/storage/objects/uploads/${authUser.id}/`;
    const mediaCandidate = input.data.mediaUrl?.trim() || null;
    const mediaUrl = mediaCandidate?.startsWith(userMediaPrefix) ? mediaCandidate : null;
    if (mediaCandidate && !mediaUrl && !mediaCandidate.startsWith("data:image/svg+xml")) {
      res.status(403).json({ error: "You can only generate posts with your own uploaded media." });
      return;
    }
    const originalCandidate = input.data.originalMediaUrl?.trim() || null;
    const originalMediaUrl = originalCandidate?.startsWith(userMediaPrefix)
      ? originalCandidate
      : mediaUrl;
    if (originalCandidate && !originalMediaUrl && !originalCandidate.startsWith("data:image/svg+xml")) {
      res.status(403).json({ error: "You can only use your own original media." });
      return;
    }
    let thumbnailUrl = input.data.thumbnailUrl?.trim() || null;
    let mediaType = input.data.mediaType?.trim() || null;
    const validateOwnedMediaUrl = async (url: string | null): Promise<boolean> => {
      if (!url) return true;
      if (!url.startsWith(userMediaPrefix)) {
        res.status(403).json({ error: "You cannot use another user's media." });
        return false;
      }
      try {
        await getOwnedMediaFile(authUser.id, url.slice("/api/storage".length));
        return true;
      } catch {
        res.status(400).json({ error: "Upload the media again before generating." });
        return false;
      }
    };
    if (!(await validateOwnedMediaUrl(mediaUrl))) return;
    if (!(await validateOwnedMediaUrl(originalMediaUrl))) return;
    if (mediaUrl) {
      const mediaPath = mediaUrl.slice("/api/storage".length);
      try {
        const media = await getOwnedMediaFile(authUser.id, mediaPath);
        mediaType = media.contentType;
      } catch (error) {
        req.log.warn({ err: error, userId: authUser.id }, "Post media is invalid or unavailable");
        res.status(400).json({ error: "Upload the image or video again before generating." });
        return;
      }
    }
    if (!requestedTopic && !mediaUrl) {
      res.status(400).json({ error: "Add a topic or upload an image or video to generate from." });
      return;
    }
    if (mediaType?.startsWith("video/") && !formatUG(user.whatsappNumber || user.phone)) {
      res.status(400).json({
        error: "Add a valid WhatsApp number in your business profile before generating a video.",
      });
      return;
    }
    if (thumbnailUrl) {
      if (!(await validateOwnedMediaUrl(thumbnailUrl))) return;
    } else if (mediaUrl) {
      const objectPath = mediaUrl.slice("/api/storage".length);
      const [asset] = await db
        .select({ metadata: mediaAssetsTable.metadata })
        .from(mediaAssetsTable)
        .where(and(eq(mediaAssetsTable.userId, authUser.id), eq(mediaAssetsTable.objectPath, objectPath)))
        .limit(1);
      const savedThumbnail = asset?.metadata.thumbnailUrl;
      if (typeof savedThumbnail === "string") thumbnailUrl = savedThumbnail;
    }

    if (
      access.allowed &&
      access.subscriptionStatus === "free_demo" &&
      !administratorOwnAccount &&
      !input.data.replaceDraftId &&
      !subscription?.demoUnlocked &&
      !subscription?.lifetimeAccess
    ) {
      const [reserved] = await db
        .update(subscriptionsTable)
        .set({
          demosUsed: sql`${subscriptionsTable.demosUsed} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(subscriptionsTable.userId, authUser.id),
            eq(subscriptionsTable.status, "free_demo"),
            eq(subscriptionsTable.demoUnlocked, false),
            eq(subscriptionsTable.lifetimeAccess, false),
            lt(subscriptionsTable.demosUsed, 1),
            gt(
              subscriptionsTable.createdAt,
              new Date(Date.now() - TRIAL_DURATION_MS),
            ),
          ),
        )
        .returning({ userId: subscriptionsTable.userId });
      if (!reserved) {
        const [latestSubscription] = await db
          .select({
            status: subscriptionsTable.status,
            createdAt: subscriptionsTable.createdAt,
            demosUsed: subscriptionsTable.demosUsed,
            demoUnlocked: subscriptionsTable.demoUnlocked,
            lifetimeAccess: subscriptionsTable.lifetimeAccess,
            currentPeriodEnd: subscriptionsTable.currentPeriodEnd,
          })
          .from(subscriptionsTable)
          .where(eq(subscriptionsTable.userId, authUser.id))
          .limit(1);
        const latestAccess = getContentAccess(latestSubscription);
        res.status(402).json({ error: paywallMessage(latestAccess.paywallReason) });
        return;
      }
      reservedDemoSlot = true;
    }

    let mediaAnalysis: string | null = null;
    let aiAnalysis: string | null = null;
    let visionFailed = false;
    if (mediaUrl && mediaType) {
      try {
        const imageDataUrl = thumbnailUrl
          ? await createVisionImageFromPrivateThumbnail(authUser.id, thumbnailUrl)
          : await createVisionImageFromPrivateMedia(authUser.id, mediaUrl, mediaType);
        const vision = await analyzeImage(imageDataUrl);
        if (!vision.configured) {
          visionFailed = true;
          aiAnalysis = "Vision failed: OpenAI Vision is not configured.";
          req.log.error({ userId: authUser.id }, "OpenAI Vision is not configured for media analysis");
        } else {
          mediaAnalysis = vision.data;
          aiAnalysis = vision.data;
        }
      } catch (error) {
        visionFailed = true;
        aiAnalysis = `Vision failed: ${error instanceof Error ? error.message : String(error)}`.slice(0, 1200);
        req.log.error({ err: error, userId: authUser.id }, "OpenAI Vision failed to analyze uploaded media");
      }
    }

    const topic = requestedTopic ||
      mediaAnalysis?.replace(/\s+/g, " ").trim().slice(0, 180) ||
      `Uploaded ${mediaType?.startsWith("video/") ? "video" : "image"}`;
    const result = await generatePost({
      userId: authUser.id,
      clientId,
      campaignId: campaign?.id ?? null,
      campaignName: campaign?.name ?? null,
      campaignObjective: campaign?.objective ?? null,
      brandBrain: brand?.brandBrain ?? null,
      brandProfile: brand
        ? {
            industry: brand.industry,
            tone: brand.tone,
            audience: brand.audience,
            businessDescription: brand.businessDescription,
            locationDetails: brand.locationDetails,
          }
        : null,
      businessName: user.businessName,
      logoUrl: user.logoUrl,
      brandColors: user.brandColors,
      location: user.location,
      whatsappNumber: user.whatsappNumber || user.phone,
      website1: user.website1,
      website2: user.website2,
      topic,
      language: input.data.language ?? "en",
      platforms: selectPostPlatforms(input.data.platforms, user.platforms),
      mediaUrl,
      originalMediaUrl,
      mediaType,
      thumbnailUrl,
      mediaAnalysis,
      visionFailed,
      aiAnalysis,
      replaceDraftId: input.data.replaceDraftId ?? undefined,
    });
    reservedDemoSlot = false;
    if (result.generationWarning) {
      req.log.warn(
        { userId: authUser.id, generationError: result.generationWarning },
        "Post generation completed with a fallback or media warning",
      );
    }
    res.status(201).json(
      GeneratePostResponse.parse({
        ...toPostResponse(result.post),
        generationWarning: result.generationWarning,
      }),
    );
  } catch (error) {
    if (reservedDemoSlot) {
      await db
        .update(subscriptionsTable)
        .set({
          demosUsed: sql`greatest(${subscriptionsTable.demosUsed} - 1, 0)`,
          updatedAt: new Date(),
        })
        .where(eq(subscriptionsTable.userId, authUser.id))
        .catch((releaseError: unknown) => {
          req.log.error({ err: releaseError, userId: authUser.id }, "Demo reservation could not be released");
        });
    }
    req.log.error({ err: error, userId: authUser.id }, "Post draft could not be saved");
    res.status(500).json({ error: "The draft could not be saved. Please try again." });
  }
});

router.patch("/posts/:id", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const params = UpdatePostParams.safeParse(req.params);
  const body = UpdatePostBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "The post ID or caption is invalid." });
    return;
  }

  const [owner] = await db
    .select({
      userId: contentPiecesTable.userId,
      status: contentPiecesTable.status,
      qualityReport: contentPiecesTable.qualityReport,
      caption: contentPiecesTable.caption,
      hashtags: contentPiecesTable.hashtags,
      ctaText: contentPiecesTable.ctaText,
      title: contentPiecesTable.title,
      platforms: contentPiecesTable.platforms,
      socialAccountIds: contentPiecesTable.socialAccountIds,
      mediaUrl: contentPiecesTable.mediaUrl,
      mediaType: contentPiecesTable.mediaType,
      originalMediaUrl: contentPiecesTable.originalMediaUrl,
      thumbnailUrl: contentPiecesTable.thumbnailUrl,
      aiAnalysis: contentPiecesTable.aiAnalysis,
      websiteLink: contentPiecesTable.websiteLink,
    })
    .from(contentPiecesTable)
    .where(eq(contentPiecesTable.id, params.data.id))
    .limit(1);
  if (!owner) {
    res.status(404).json({ error: "Post not found." });
    return;
  }
  if (owner.userId !== authUser.id) {
    res.status(403).json({ error: "You cannot edit another user's post." });
    return;
  }
  if (!editableStatuses.includes(owner.status as (typeof editableStatuses)[number])) {
    res.status(409).json({ error: "Only draft or awaiting-review posts can be edited." });
    return;
  }
  if (
    body.data.caption === undefined &&
    body.data.hashtags === undefined &&
    body.data.ctaText === undefined &&
    body.data.platforms === undefined &&
    body.data.socialAccountIds === undefined &&
    body.data.mediaUrl === undefined &&
    body.data.mediaType === undefined &&
    body.data.originalMediaUrl === undefined &&
    body.data.thumbnailUrl === undefined &&
    body.data.websiteLink === undefined
  ) {
    res.status(400).json({ error: "Change the caption, hashtags, call to action, or platforms before saving." });
    return;
  }

  const [profile] = await db
    .select({
      platforms: usersTable.platforms,
      whatsappNumber: usersTable.whatsappNumber,
      phone: usersTable.phone,
      businessName: usersTable.businessName,
      logoUrl: usersTable.logoUrl,
      brandColors: usersTable.brandColors,
    })
    .from(usersTable)
    .where(eq(usersTable.id, authUser.id))
    .limit(1);
  const caption = removeWhatsAppContactDetails(body.data.caption?.trim() ?? owner.caption ?? "") || "Contact us for details.";
  const hashtags = hashtagsForTopic(body.data.hashtags ?? owner.hashtags, owner.title);
  const ctaText = removeWhatsAppContactDetails(body.data.ctaText?.trim() ?? owner.ctaText ?? "") || "Chat on WhatsApp";
  const platforms = selectPostPlatforms(body.data.platforms, profile?.platforms, owner.platforms);
  if (body.data.socialAccountIds !== undefined) {
    const accountError = await validateSocialAccountIds(
      authUser.id,
      body.data.socialAccountIds,
      platforms,
    );
    if (accountError) {
      res.status(400).json({ error: accountError });
      return;
    }
  }
  const quality = evaluatePostQuality(caption, hashtags, "REVIEW");
  const userMediaPrefix = `/api/storage/objects/uploads/${authUser.id}/`;
  const checkMediaUrl = async (url: string | null | undefined): Promise<boolean> => {
    if (url == null) return true;
    if (!url.startsWith(userMediaPrefix)) {
      res.status(403).json({ error: "You cannot use another user's media." });
      return false;
    }
    try {
      await getOwnedMediaFile(authUser.id, url.slice("/api/storage".length));
      return true;
    } catch {
      res.status(400).json({ error: "Upload the edited media again before saving." });
      return false;
    }
  };
  if (!(await checkMediaUrl(body.data.mediaUrl))) return;
  if (!(await checkMediaUrl(body.data.originalMediaUrl))) return;
  if (!(await checkMediaUrl(body.data.thumbnailUrl))) return;
  let mediaType = body.data.mediaType ?? owner.mediaType;
  if (body.data.mediaUrl) {
    const media = await getOwnedMediaFile(
      authUser.id,
      body.data.mediaUrl.slice("/api/storage".length),
    );
    mediaType = media.contentType;
  }
  const mediaChanged = body.data.mediaUrl !== undefined;
  let mediaUrl = body.data.mediaUrl ?? owner.mediaUrl;
  if (mediaChanged && mediaType?.startsWith("video/")) {
    const normalizedPhone = formatUG(profile?.whatsappNumber || profile?.phone || null);
    if (!normalizedPhone) {
      res.status(400).json({
        error: "Add a valid WhatsApp number in your business profile before saving a video edit.",
      });
      return;
    }
    const endedVideo = await appendWhatsAppEndCard(
      authUser.id,
      mediaUrl || "",
      mediaType,
      profile?.businessName || "Your business",
      normalizedPhone,
      { logoUrl: profile?.logoUrl, brandColors: profile?.brandColors },
    );
    mediaUrl = endedVideo.mediaUrl;
    mediaType = endedVideo.mediaType;
  }

  const [post] = await db
    .update(contentPiecesTable)
    .set({
      caption,
      hashtags,
      ctaText,
      platforms,
      socialAccountIds: body.data.socialAccountIds ?? owner.socialAccountIds,
      mediaUrl,
      mediaType,
      originalMediaUrl: body.data.originalMediaUrl ?? owner.originalMediaUrl ?? owner.mediaUrl,
      thumbnailUrl: body.data.thumbnailUrl === undefined ? owner.thumbnailUrl : body.data.thumbnailUrl,
      aiAnalysis: mediaChanged ? null : owner.aiAnalysis,
      websiteLink: body.data.websiteLink === undefined ? owner.websiteLink : body.data.websiteLink,
      whatsappCtaUrl: whatsappUrl(profile?.whatsappNumber ?? profile?.phone ?? null, caption),
      status: "DRAFT",
      qualityStatus: "HUMAN_REVIEW",
      qualityScore: quality.score,
      qualityReport: {
        status: "HUMAN_REVIEW",
        grammar: "REVIEW",
        brandTone: "REVIEW",
        score: quality.score,
        checks: quality.checks,
        notes: [
          ...quality.notes,
          "Caption edited by the user; the generated quality check needs review.",
        ],
      },
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(contentPiecesTable.id, params.data.id),
        eq(contentPiecesTable.userId, authUser.id),
        inArray(contentPiecesTable.status, [...editableStatuses]),
      ),
    )
    .returning();
  if (!post) {
    res.status(409).json({ error: "This post changed while you were editing it." });
    return;
  }
  await db.insert(activityLogsTable).values({
    userId: authUser.id,
    action: "post_edited",
    message: `“${post.title}” was edited and returned to drafts.`,
  });
  res.json(UpdatePostResponse.parse(toPostResponse(post)));
});

router.patch("/posts/:id/status", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const params = UpdatePostStatusParams.safeParse(req.params);
  const body = UpdatePostStatusBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "The post ID or status is invalid." });
    return;
  }

  const [owner] = await db
    .select({
      userId: contentPiecesTable.userId,
      status: contentPiecesTable.status,
      qualityStatus: contentPiecesTable.qualityStatus,
      qualityReport: contentPiecesTable.qualityReport,
      title: contentPiecesTable.title,
      platforms: contentPiecesTable.platforms,
      socialAccountIds: contentPiecesTable.socialAccountIds,
    })
    .from(contentPiecesTable)
    .where(eq(contentPiecesTable.id, params.data.id))
    .limit(1);
  if (!owner) {
    res.status(404).json({ error: "Post not found." });
    return;
  }
  if (owner.userId !== authUser.id) {
    res.status(403).json({ error: "You cannot change another user's post." });
    return;
  }
  if (!editableStatuses.includes(owner.status as (typeof editableStatuses)[number])) {
    res.status(409).json({ error: "Only draft or awaiting-review posts can be approved, rejected, or returned for changes." });
    return;
  }
  if (body.data.status === "REQUEST_CHANGES" && !body.data.changeNote?.trim()) {
    res.status(400).json({ error: "Add a short note describing the requested changes." });
    return;
  }
  if (body.data.status === "APPROVED" && owner.qualityStatus === "BLOCKED") {
    res.status(409).json({ error: "This post is blocked by the quality check. Edit it before approval." });
    return;
  }

  const [profile] = await db
    .select({ platforms: usersTable.platforms })
    .from(usersTable)
    .where(eq(usersTable.id, authUser.id))
    .limit(1);
  const platforms = selectPostPlatforms(body.data.platforms, profile?.platforms, owner.platforms);
  if (body.data.status === "APPROVED" && platforms.length === 0) {
    res.status(400).json({ error: "Select at least one platform before confirming approval." });
    return;
  }
  if (body.data.socialAccountIds !== undefined) {
    const accountError = await validateSocialAccountIds(
      authUser.id,
      body.data.socialAccountIds,
      platforms,
    );
    if (accountError) {
      res.status(400).json({ error: accountError });
      return;
    }
  }

  const persistedStatus = body.data.status === "REQUEST_CHANGES" ? "REVIEW" : body.data.status;
  const changeNote = body.data.changeNote?.trim();
  const [post] = await db
    .update(contentPiecesTable)
    .set({
      status: persistedStatus,
      platforms,
      socialAccountIds: body.data.socialAccountIds === undefined
        ? owner.socialAccountIds
        : body.data.socialAccountIds.length
          ? body.data.socialAccountIds
          : null,
      ...(body.data.status === "REQUEST_CHANGES"
        ? {
            qualityReport: {
              ...owner.qualityReport,
              changeRequest: changeNote,
            },
          }
        : {}),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(contentPiecesTable.id, params.data.id),
        eq(contentPiecesTable.userId, authUser.id),
        inArray(contentPiecesTable.status, [...editableStatuses]),
      ),
    )
    .returning();
  if (!post) {
    res.status(409).json({ error: "This post changed while you were reviewing it." });
    return;
  }
  let responsePost = post;
  if (body.data.status === "APPROVED") {
    try {
      responsePost =
        (await scheduleApprovedPost(post.id, authUser.id)) ?? post;
    } catch (error) {
      req.log.error({ err: error, userId: authUser.id, postId: post.id }, "Could not schedule approved post");
      res.status(500).json({ error: "The post was approved but could not be scheduled yet." });
      return;
    }
  }
  await db.insert(activityLogsTable).values({
    userId: authUser.id,
    action:
      body.data.status === "APPROVED"
        ? "post_approved"
        : body.data.status === "REQUEST_CHANGES"
          ? "post_changes_requested"
          : "post_rejected",
    message: body.data.status === "APPROVED"
      ? `“${owner.title}” was approved and will be scheduled automatically.`
      : body.data.status === "REQUEST_CHANGES"
        ? `Changes requested for “${owner.title}”: ${changeNote}`
        : `“${owner.title}” was rejected.`,
  });
  res.json(UpdatePostStatusResponse.parse(toPostResponse(responsePost)));
});

export default router;
