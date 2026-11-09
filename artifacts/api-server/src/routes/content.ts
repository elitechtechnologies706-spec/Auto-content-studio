import { and, count, eq, gte, gt, inArray, lt, sql } from "drizzle-orm";
import { Router, type IRouter, type Request, type Response } from "express";
import { z } from "zod";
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
  analyticsTable,
  mediaAssetsTable,
  optimizationLogsTable,
  publishJobsTable,
  subscriptionsTable,
  usersTable,
  type BrandBrainDocument,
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
import { processDuePublishJobs, scheduleApprovedPost, schedulePostAt } from "../lib/content-scheduler";
import { selectPostPlatforms } from "../lib/platforms";
import { validateSocialAccountIds } from "../lib/social-account-selection";
import { requireAuthenticatedUser } from "../lib/supabase-auth";
import { getContentAccess, TRIAL_DURATION_MS } from "../lib/subscription-access";
import { getProductStockStatus, getSmartHooks } from "./smart-engine";
import {
  cloudinaryMediaRoute,
  createCloudinaryDeliveryUrl,
  getCloudinaryConfig,
} from "../lib/cloudinary";

const router: IRouter = Router();
const editableStatuses = ["DRAFT", "REVIEW"] as const;
const cloudinaryMediaRoutePattern = /^\/api\/media-assets\/([0-9a-f-]{36})\/(content|thumbnail)$/i;
const manualResultsBody = z.object({
  views: z.coerce.number().int().min(0).max(2_000_000_000),
  likes: z.coerce.number().int().min(0).max(2_000_000_000),
  comments: z.coerce.number().int().min(0).max(2_000_000_000),
  orders: z.coerce.number().int().min(0).max(2_000_000_000),
  revenueUgx: z.coerce.number().int().min(0).max(2_000_000_000),
});

function cloudinaryAssetIdFromRoute(url: string | null): string | null {
  return url?.match(cloudinaryMediaRoutePattern)?.[1] ?? null;
}

async function cloudinaryVisionDataUrl(url: string): Promise<string> {
  const config = getCloudinaryConfig();
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.hostname !== "res.cloudinary.com" ||
    !config || !parsed.pathname.startsWith(`/${config.cloudName}/`)) {
    throw new Error("The media URL is not an owned Cloudinary asset.");
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Cloudinary media returned ${response.status}.`);
  const contentType = response.headers.get("content-type")?.split(";")[0] || "image/jpeg";
  if (!contentType.startsWith("image/")) throw new Error("The video thumbnail is not an image.");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > 12 * 1024 * 1024) throw new Error("The media frame is too large to analyze.");
  return `data:${contentType};base64,${buffer.toString("base64")}`;
}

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

const generatePostHandler = async (req: Request, res: Response): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const smartMode = req.route?.path === "/smart-generate";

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
  let clientDetails: {
    id: string;
    userId: string;
    name: string;
    niche: string | null;
    services: string[];
    brandBrain: BrandBrainDocument;
  } | null = null;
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
    const [details] = await db.select({
      id: clientsTable.id,
      userId: clientsTable.userId,
      name: clientsTable.name,
      niche: clientsTable.niche,
      services: clientsTable.services,
      brandBrain: clientsTable.brandBrain,
    }).from(clientsTable).where(eq(clientsTable.id, clientId)).limit(1);
    if (details) clientDetails = details;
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
  if (!user.businessName?.trim() && !clientDetails?.name.trim()) {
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
    const routeAssetId = cloudinaryAssetIdFromRoute(mediaCandidate);
    const cloudCandidate = mediaCandidate?.startsWith("https://res.cloudinary.com/") ? mediaCandidate : null;
    const mediaUrl = mediaCandidate?.startsWith(userMediaPrefix) || routeAssetId ? mediaCandidate : cloudCandidate;
    if (mediaCandidate && !mediaUrl && !mediaCandidate.startsWith("data:image/svg+xml")) {
      res.status(403).json({ error: "You can only generate posts with your own uploaded media." });
      return;
    }
    const originalCandidate = input.data.originalMediaUrl?.trim() || null;
    const originalMediaUrl = originalCandidate?.startsWith(userMediaPrefix) ||
      cloudinaryAssetIdFromRoute(originalCandidate) ||
      originalCandidate?.startsWith("https://res.cloudinary.com/")
      ? originalCandidate
      : mediaUrl;
    if (originalCandidate && !originalMediaUrl && !originalCandidate.startsWith("data:image/svg+xml")) {
      res.status(403).json({ error: "You can only use your own original media." });
      return;
    }
    let thumbnailUrl = input.data.thumbnailUrl?.trim() || null;
    let mediaType = input.data.mediaType?.trim() || null;
    const cloudinaryAssetRef: { value: typeof mediaAssetsTable.$inferSelect | null } = { value: null };
    const validateOwnedMediaUrl = async (url: string | null, useForGeneration = false): Promise<boolean> => {
      if (!url) return true;
      if (url.startsWith(userMediaPrefix)) {
        try {
          await getOwnedMediaFile(authUser.id, url.slice("/api/storage".length));
          return true;
        } catch {
          res.status(400).json({ error: "Upload the media again before generating." });
          return false;
        }
      }
      const cloudAssetId = cloudinaryAssetIdFromRoute(url);
      if (cloudAssetId) {
        const [ownedAsset] = await db.select().from(mediaAssetsTable)
          .where(eq(mediaAssetsTable.id, cloudAssetId)).limit(1);
        if (!ownedAsset) {
          res.status(404).json({ error: "The selected media asset could not be found." });
          return false;
        }
        if (ownedAsset.userId !== authUser.id) {
          res.status(403).json({ error: "You cannot use another user's media." });
          return false;
        }
        if (ownedAsset.provider !== "cloudinary" || !ownedAsset.publicId ||
          (clientDetails && ownedAsset.clientId !== clientDetails.id)) {
          res.status(403).json({ error: "You cannot use another user's or client's media." });
          return false;
        }
        if (useForGeneration) cloudinaryAssetRef.value = ownedAsset;
        return true;
      }
      const config = getCloudinaryConfig();
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        res.status(403).json({ error: "You cannot use another user's media." });
        return false;
      }
      if (!config || parsed.protocol !== "https:" || parsed.hostname !== "res.cloudinary.com" ||
        !parsed.pathname.startsWith(`/${config.cloudName}/`)) {
        res.status(403).json({ error: "You cannot use another user's media." });
        return false;
      }
      const [ownedAsset] = await db.select().from(mediaAssetsTable).where(and(
        eq(mediaAssetsTable.userId, authUser.id),
        eq(mediaAssetsTable.publicUrl, url),
      )).limit(1);
      if (!ownedAsset || (clientDetails && ownedAsset.clientId !== clientDetails.id)) {
        res.status(403).json({ error: "You cannot use another user's or client's media." });
        return false;
      }
      if (useForGeneration) cloudinaryAssetRef.value = ownedAsset;
      return true;
    };
    const validateCloudinaryOwnershipOnly = async (url: string): Promise<boolean> => {
      if (cloudinaryAssetIdFromRoute(url)) return validateOwnedMediaUrl(url);
      const config = getCloudinaryConfig();
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        res.status(403).json({ error: "You cannot use another user's media." });
        return false;
      }
      if (!config || parsed.protocol !== "https:" || parsed.hostname !== "res.cloudinary.com" ||
        !parsed.pathname.startsWith(`/${config.cloudName}/`)) {
        res.status(403).json({ error: "You cannot use another user's media." });
        return false;
      }
      const [asset] = await db.select({ id: mediaAssetsTable.id, clientId: mediaAssetsTable.clientId })
        .from(mediaAssetsTable).where(and(
          eq(mediaAssetsTable.userId, authUser.id),
          eq(mediaAssetsTable.publicUrl, url),
        )).limit(1);
      if (!asset || (clientDetails && asset.clientId !== clientDetails.id)) {
        res.status(403).json({ error: "You cannot use another user's or client's media." });
        return false;
      }
      return true;
    };
    if (!(await validateOwnedMediaUrl(mediaUrl, true))) return;
    if (!(await validateOwnedMediaUrl(originalMediaUrl))) return;
    if (mediaUrl) {
      if (mediaUrl.startsWith(userMediaPrefix)) {
        const mediaPath = mediaUrl.slice("/api/storage".length);
        try {
          const media = await getOwnedMediaFile(authUser.id, mediaPath);
          mediaType = media.contentType;
        } catch (error) {
          req.log.warn({ err: error, userId: authUser.id }, "Post media is invalid or unavailable");
          res.status(400).json({ error: "Upload the image or video again before generating." });
          return;
        }
      } else if (cloudinaryAssetRef.value) {
        mediaType = cloudinaryAssetRef.value.mediaType;
        thumbnailUrl = cloudinaryMediaRoute(cloudinaryAssetRef.value.id, "thumbnail");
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
      if (thumbnailUrl.startsWith(userMediaPrefix)) {
        if (!(await validateOwnedMediaUrl(thumbnailUrl))) return;
      } else if (cloudinaryAssetIdFromRoute(thumbnailUrl)) {
        if (!(await validateCloudinaryOwnershipOnly(thumbnailUrl))) return;
      } else if (thumbnailUrl.startsWith("https://res.cloudinary.com/")) {
        if (!cloudinaryAssetRef.value || cloudinaryAssetRef.value.metadata.thumbnailUrl !== thumbnailUrl) {
          if (!(await validateCloudinaryOwnershipOnly(thumbnailUrl))) return;
        }
      } else {
        res.status(403).json({ error: "You cannot use another user's media thumbnail." });
        return;
      }
    } else if (cloudinaryAssetRef.value) {
      thumbnailUrl = cloudinaryMediaRoute(cloudinaryAssetRef.value.id, "thumbnail");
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
        const cloudAsset = cloudinaryAssetRef.value;
        const visionUrl = cloudAsset
          ? cloudAsset.metadata.deliveryType === "authenticated"
            ? createCloudinaryDeliveryUrl({
              publicId: cloudAsset.publicId!,
              resourceType: cloudAsset.mediaType.startsWith("video/") ? "video" : "image",
              deliveryType: "authenticated",
              version: typeof cloudAsset.metadata.version === "number" ? cloudAsset.metadata.version : null,
              variant: cloudAsset.mediaType.startsWith("video/") ? "thumbnail" : "content",
            })
            : cloudAsset.publicUrl
          : mediaType.startsWith("video/") ? thumbnailUrl || mediaUrl : mediaUrl;
        const imageDataUrl = visionUrl?.startsWith("https://res.cloudinary.com/")
          ? await cloudinaryVisionDataUrl(visionUrl)
          : thumbnailUrl
            ? await createVisionImageFromPrivateThumbnail(authUser.id, thumbnailUrl)
            : await createVisionImageFromPrivateMedia(authUser.id, mediaUrl, mediaType);
        const vision = await analyzeImage(imageDataUrl);
        if (!vision.configured) {
          visionFailed = true;
          aiAnalysis = "Vision failed: AI vision is not configured.";
          req.log.error({ userId: authUser.id }, "AI vision is not configured for media analysis");
        } else {
          mediaAnalysis = vision.data;
          aiAnalysis = vision.data;
        }
      } catch (error) {
        visionFailed = true;
        aiAnalysis = `Vision failed: ${error instanceof Error ? error.message : String(error)}`.slice(0, 1200);
        req.log.error({ err: error, userId: authUser.id }, "AI vision failed to analyze uploaded media");
      }
    }

    const topic = requestedTopic ||
      mediaAnalysis?.replace(/\s+/g, " ").trim().slice(0, 180) ||
      `Uploaded ${mediaType?.startsWith("video/") ? "video" : "image"}`;
    let smartHooks: Awaited<ReturnType<typeof getSmartHooks>> = [];
    if (smartMode) {
      try {
        smartHooks = await getSmartHooks({
          userId: authUser.id,
          clientId,
          topic,
          businessName: clientDetails?.name || user.businessName || "your business",
          location: user.location || brand?.locationDetails || "",
        });
      } catch (error) {
        req.log.warn({ err: error, userId: authUser.id, clientId }, "Smart hook history unavailable; continuing with the verified content flow.");
      }
    }
    const selectedSmartHook = smartHooks[0] ?? null;
    const result = await generatePost({
      userId: authUser.id,
      clientId,
      campaignId: campaign?.id ?? null,
      campaignName: campaign?.name ?? null,
      campaignObjective: campaign?.objective ?? null,
      brandBrain: clientDetails?.brandBrain ?? brand?.brandBrain ?? null,
      brandProfile: clientDetails
        ? {
            industry: clientDetails.niche,
            tone: clientDetails.brandBrain.voice || null,
            audience: clientDetails.brandBrain.audience || null,
            businessDescription: clientDetails.services.join(", "),
            locationDetails: user.location,
          }
        : brand
        ? {
            industry: brand.industry,
            tone: brand.tone,
            audience: brand.audience,
            businessDescription: brand.businessDescription,
            locationDetails: brand.locationDetails,
          }
        : null,
      businessName: clientDetails?.name || user.businessName,
      logoUrl: user.logoUrl,
      brandColors: user.brandColors,
      location: user.location,
      whatsappNumber: user.whatsappNumber || user.phone,
      website1: user.website1,
      website2: user.website2,
      topic,
      ideaDirection: input.data.ideaDirection,
      language: input.data.language ?? "en",
      preferredHook: selectedSmartHook?.text ?? null,
      hookPatternId: selectedSmartHook?.id ?? null,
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
    const response = GeneratePostResponse.parse({
      ...toPostResponse(result.post),
      generationWarning: result.generationWarning,
    });
    if (smartMode) {
      if (selectedSmartHook) {
        try {
          await db.insert(optimizationLogsTable).values({
            userId: authUser.id,
            contentPieceId: result.post.id,
            action: "smart_hook_used",
            rationale: "Selected from safe hook patterns; ranking uses owner-marked feedback only.",
            beforeValue: null,
            afterValue: {
              patternId: selectedSmartHook.id,
              clientId,
              hookText: selectedSmartHook.text,
            },
          });
        } catch (error) {
          req.log.warn({ err: error, userId: authUser.id, postId: result.post.id }, "Hook-use history could not be saved.");
        }
      }
      const stockStatus = await getProductStockStatus({ userId: authUser.id, clientId, topic })
        .catch((error) => {
          req.log.warn({ err: error, userId: authUser.id, clientId }, "Stock status could not be loaded.");
          return "not_tracked" as const;
        });
      res.status(201).json({
        ...response,
        smartEngine: {
          hooks: smartHooks,
          selectedHookId: selectedSmartHook?.id ?? "none",
          selectedLanguage: input.data.language ?? "en",
          supportedLanguages: ["en", "lg", "sw"],
          stockStatus,
        },
      });
      return;
    }
    res.status(201).json(response);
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
};

router.post("/posts/generate", generatePostHandler);
router.post("/smart-generate", generatePostHandler);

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
      clientId: contentPiecesTable.clientId,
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
    if (url.startsWith(userMediaPrefix)) {
      try {
        await getOwnedMediaFile(authUser.id, url.slice("/api/storage".length));
        return true;
      } catch {
        res.status(400).json({ error: "Upload the edited media again before saving." });
        return false;
      }
    }
    const cloudAssetId = cloudinaryAssetIdFromRoute(url);
    if (cloudAssetId) {
      const [asset] = await db.select().from(mediaAssetsTable)
        .where(eq(mediaAssetsTable.id, cloudAssetId)).limit(1);
      if (!asset) {
        res.status(404).json({ error: "The selected media asset could not be found." });
        return false;
      }
      if (asset.userId !== authUser.id) {
        res.status(403).json({ error: "You cannot use another user's media." });
        return false;
      }
      if (asset.provider !== "cloudinary" || (owner.clientId && asset.clientId !== owner.clientId)) {
        res.status(403).json({ error: "You cannot use another user's or client's media." });
        return false;
      }
      return true;
    }
    const config = getCloudinaryConfig();
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      res.status(403).json({ error: "You cannot use another user's media." });
      return false;
    }
    if (!config || parsed.protocol !== "https:" || parsed.hostname !== "res.cloudinary.com" ||
      !parsed.pathname.startsWith(`/${config.cloudName}/`)) {
      res.status(403).json({ error: "You cannot use another user's media." });
      return false;
    }
    const [asset] = await db.select({ clientId: mediaAssetsTable.clientId }).from(mediaAssetsTable)
      .where(and(eq(mediaAssetsTable.userId, authUser.id), eq(mediaAssetsTable.publicUrl, url))).limit(1);
    if (asset && (!owner.clientId || asset.clientId === owner.clientId)) {
      return true;
    }
    res.status(403).json({ error: "You cannot use another user's or client's media." });
    return false;
  };
  if (!(await checkMediaUrl(body.data.mediaUrl))) return;
  if (!(await checkMediaUrl(body.data.originalMediaUrl))) return;
  if (!(await checkMediaUrl(body.data.thumbnailUrl))) return;
  let mediaType = body.data.mediaType ?? owner.mediaType;
  if (body.data.mediaUrl) {
    if (body.data.mediaUrl.startsWith(userMediaPrefix)) {
      const media = await getOwnedMediaFile(authUser.id, body.data.mediaUrl.slice("/api/storage".length));
      mediaType = media.contentType;
    } else if (cloudinaryAssetIdFromRoute(body.data.mediaUrl)) {
      const cloudAssetId = cloudinaryAssetIdFromRoute(body.data.mediaUrl)!;
      const [asset] = await db.select({ mediaType: mediaAssetsTable.mediaType }).from(mediaAssetsTable)
        .where(and(
          eq(mediaAssetsTable.id, cloudAssetId),
          eq(mediaAssetsTable.userId, authUser.id),
        )).limit(1);
      if (!asset) {
        res.status(404).json({ error: "The selected media asset could not be found." });
        return;
      }
      mediaType = asset.mediaType;
    } else {
      const [asset] = await db.select({ mediaType: mediaAssetsTable.mediaType }).from(mediaAssetsTable)
        .where(and(
          eq(mediaAssetsTable.userId, authUser.id),
          eq(mediaAssetsTable.publicUrl, body.data.mediaUrl),
        )).limit(1);
      if (!asset) {
        res.status(403).json({ error: "You cannot use another user's media." });
        return;
      }
      mediaType = asset.mediaType;
    }
  }
  const mediaChanged = body.data.mediaUrl !== undefined;
  let mediaUrl = body.data.mediaUrl ?? owner.mediaUrl;
  if (mediaChanged && mediaType?.startsWith("video/") && mediaUrl?.startsWith("/api/storage/")) {
    const normalizedPhone = formatUG(profile?.whatsappNumber || profile?.phone || null);
    if (!normalizedPhone) {
      res.status(400).json({
        error: "Add a valid WhatsApp number in your business profile before saving a video edit.",
      });
      return;
    }
    try {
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
    } catch (error) {
      req.log.warn({ err: error, userId: authUser.id, postId: params.data.id }, "Video end-card processing failed; keeping the selected original.");
    }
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

router.post("/posts/:id/schedule", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const postId = z.string().uuid().safeParse(req.params.id);
  const body = z.object({
    scheduledAt: z.string().datetime(),
    platforms: z.array(z.enum(["instagram", "facebook", "tiktok", "linkedin", "x"])).optional(),
    socialAccountIds: z.array(z.string().uuid()).optional(),
  }).safeParse(req.body);
  if (!postId.success || !body.success) {
    res.status(400).json({ error: "Choose a valid future date and time." });
    return;
  }
  const [owner] = await db.select({
    userId: contentPiecesTable.userId,
    status: contentPiecesTable.status,
    qualityStatus: contentPiecesTable.qualityStatus,
    title: contentPiecesTable.title,
    platforms: contentPiecesTable.platforms,
    socialAccountIds: contentPiecesTable.socialAccountIds,
  }).from(contentPiecesTable).where(eq(contentPiecesTable.id, postId.data)).limit(1);
  if (!owner) {
    res.status(404).json({ error: "Post not found." });
    return;
  }
  if (owner.userId !== authUser.id) {
    res.status(403).json({ error: "You cannot schedule another user's post." });
    return;
  }
  if (!editableStatuses.includes(owner.status as (typeof editableStatuses)[number]) && owner.status !== "APPROVED" && owner.status !== "SCHEDULED") {
    res.status(409).json({ error: "Only a draft or approved post can be scheduled." });
    return;
  }
  if (owner.qualityStatus === "BLOCKED") {
    res.status(409).json({ error: "This post is blocked by the quality check. Edit it before scheduling." });
    return;
  }
  const [profile] = await db.select({ platforms: usersTable.platforms })
    .from(usersTable).where(eq(usersTable.id, authUser.id)).limit(1);
  const platforms = selectPostPlatforms(body.data.platforms, profile?.platforms, owner.platforms);
  if (!platforms.length) {
    res.status(400).json({ error: "Select at least one publishing destination." });
    return;
  }
  const socialAccountIds = body.data.socialAccountIds ?? owner.socialAccountIds ?? [];
  const accountError = await validateSocialAccountIds(authUser.id, socialAccountIds, platforms);
  if (accountError) {
    res.status(400).json({ error: accountError });
    return;
  }
  await db.update(contentPiecesTable).set({
    platforms,
    socialAccountIds: socialAccountIds.length ? socialAccountIds : null,
    updatedAt: new Date(),
  }).where(and(eq(contentPiecesTable.id, postId.data), eq(contentPiecesTable.userId, authUser.id)));
  try {
    const post = await schedulePostAt(postId.data, authUser.id, new Date(body.data.scheduledAt));
    if (!post) {
      res.status(404).json({ error: "Post not found." });
      return;
    }
    res.json(toPostResponse(post));
  } catch (error) {
    const message = error instanceof Error ? error.message : "The post could not be scheduled.";
    res.status(409).json({ error: message });
  }
});

router.post("/posts/:id/results", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const postId = z.string().uuid().safeParse(req.params.id);
  const values = manualResultsBody.safeParse(req.body);
  if (!postId.success || !values.success) {
    res.status(400).json({ error: "Enter whole, non-negative result values." });
    return;
  }
  const [post] = await db.select({
    id: contentPiecesTable.id,
    title: contentPiecesTable.title,
    status: contentPiecesTable.status,
  }).from(contentPiecesTable)
    .where(and(eq(contentPiecesTable.id, postId.data), eq(contentPiecesTable.userId, authUser.id)))
    .limit(1);
  if (!post) {
    res.status(404).json({ error: "Post not found." });
    return;
  }
  const now = new Date();
  const [existing] = await db.select({ id: analyticsTable.id }).from(analyticsTable)
    .where(and(
      eq(analyticsTable.userId, authUser.id),
      eq(analyticsTable.contentPieceId, post.id),
      eq(analyticsTable.source, "manual"),
    )).limit(1);
  const metrics = {
    reach: values.data.views,
    views: values.data.views,
    likes: values.data.likes,
    comments: values.data.comments,
    orders: values.data.orders,
    revenueUgx: values.data.revenueUgx,
    status: post.status === "PUBLISHED" ? "PUBLISHED" : "PUBLISHED_SIMULATED",
    insightsStatus: "refreshed",
    insightsNote: "Entered manually by the account owner.",
    metricsCheckedAt: now,
    metricsRefreshedAt: now,
    note: "Manual results",
  };
  const [saved] = existing
    ? await db.update(analyticsTable).set(metrics)
      .where(and(eq(analyticsTable.id, existing.id), eq(analyticsTable.userId, authUser.id)))
      .returning({ id: analyticsTable.id, recordedAt: analyticsTable.recordedAt })
    : await db.insert(analyticsTable).values({
      userId: authUser.id,
      contentPieceId: post.id,
      source: "manual",
      ...metrics,
    }).returning({ id: analyticsTable.id, recordedAt: analyticsTable.recordedAt });
  res.json({
    id: saved?.id,
    title: post.title,
    ...values.data,
    recordedAt: saved?.recordedAt || now,
    status: metrics.status,
  });
});

router.post("/posts/:id/confirm-manual-posted", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const postId = z.string().uuid().safeParse(req.params.id);
  if (!postId.success) {
    res.status(400).json({ error: "The post ID is invalid." });
    return;
  }
  const [post] = await db.select().from(contentPiecesTable)
    .where(and(eq(contentPiecesTable.id, postId.data), eq(contentPiecesTable.userId, authUser.id)))
    .limit(1);
  if (!post) {
    res.status(404).json({ error: "Post not found." });
    return;
  }
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(contentPiecesTable).set({
      status: "PUBLISHED",
      publishedAt: now,
      scheduledAt: null,
      updatedAt: now,
    }).where(and(eq(contentPiecesTable.id, post.id), eq(contentPiecesTable.userId, authUser.id)));
    await tx.update(publishJobsTable).set({ status: "cancelled", updatedAt: now })
      .where(and(
        eq(publishJobsTable.userId, authUser.id),
        eq(publishJobsTable.contentPieceId, post.id),
        eq(publishJobsTable.status, "queued"),
      ));
    const [manualResult] = await tx.select({ id: analyticsTable.id }).from(analyticsTable)
      .where(and(
        eq(analyticsTable.userId, authUser.id),
        eq(analyticsTable.contentPieceId, post.id),
        eq(analyticsTable.source, "manual"),
      )).limit(1);
    if (!manualResult) {
      await tx.insert(analyticsTable).values({
        userId: authUser.id,
        contentPieceId: post.id,
        status: "PUBLISHED",
        source: "manual",
        note: "Manually shared; confirmed by the account owner.",
        insightsStatus: "pending",
        recordedAt: now,
      });
    } else {
      await tx.update(analyticsTable).set({
        status: "PUBLISHED",
        note: "Manually shared; confirmed by the account owner.",
      }).where(and(eq(analyticsTable.id, manualResult.id), eq(analyticsTable.userId, authUser.id)));
    }
  });
  res.json({ id: post.id, status: "PUBLISHED", publishedAt: now, confirmedManually: true });
});

router.post("/posts/:id/publish-now", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const postId = z.string().uuid().safeParse(req.params.id);
  if (!postId.success) {
    res.status(400).json({ error: "The post ID is invalid." });
    return;
  }
  const [post] = await db.select().from(contentPiecesTable)
    .where(eq(contentPiecesTable.id, postId.data)).limit(1);
  if (!post) {
    res.status(404).json({ error: "Post not found." });
    return;
  }
  if (post.userId !== authUser.id) {
    res.status(403).json({ error: "You cannot publish another user's post." });
    return;
  }
  if (!["APPROVED", "SCHEDULED"].includes(post.status)) {
    res.status(409).json({ error: "Approve the post before publishing it." });
    return;
  }
  if (post.qualityStatus === "BLOCKED") {
    res.status(409).json({ error: "This post is blocked by the quality check." });
    return;
  }
  const [profile] = await db.select({
    platforms: usersTable.platforms,
    defaultSocialAccountIds: usersTable.defaultSocialAccountIds,
  }).from(usersTable).where(eq(usersTable.id, authUser.id)).limit(1);
  const platforms = selectPostPlatforms(post.platforms, profile?.platforms);
  if (!platforms.length) {
    res.status(400).json({ error: "Select at least one publishing destination before publishing." });
    return;
  }
  try {
    await db.transaction(async (tx) => {
    const [current] = await tx.select({ status: contentPiecesTable.status })
      .from(contentPiecesTable)
      .where(and(eq(contentPiecesTable.id, post.id), eq(contentPiecesTable.userId, authUser.id)))
      .for("update").limit(1);
    if (!current || !["APPROVED", "SCHEDULED"].includes(current.status)) {
      throw new Error("The post changed while publishing was being prepared.");
    }
    const [processing] = await tx.select({ id: publishJobsTable.id })
      .from(publishJobsTable)
      .where(and(
        eq(publishJobsTable.userId, authUser.id),
        eq(publishJobsTable.contentPieceId, post.id),
        eq(publishJobsTable.status, "processing"),
      )).limit(1);
    if (processing) throw new Error("This post is already being published.");
    const now = new Date();
    await tx.update(contentPiecesTable)
      .set({ status: "SCHEDULED", platforms, scheduledAt: now, updatedAt: now })
      .where(and(eq(contentPiecesTable.id, post.id), eq(contentPiecesTable.userId, authUser.id)));
    const [queued] = await tx.select({ id: publishJobsTable.id })
      .from(publishJobsTable)
      .where(and(
        eq(publishJobsTable.userId, authUser.id),
        eq(publishJobsTable.contentPieceId, post.id),
        eq(publishJobsTable.status, "queued"),
      )).limit(1);
    if (queued) {
      await tx.update(publishJobsTable).set({ scheduledAt: now, updatedAt: now })
        .where(eq(publishJobsTable.id, queued.id));
    } else {
      await tx.insert(publishJobsTable).values({
        userId: authUser.id,
        contentPieceId: post.id,
        status: "queued",
        scheduledAt: now,
      });
    }
    });
  } catch (error) {
    req.log.warn({ err: error, userId: authUser.id, postId: post.id }, "Immediate publishing could not be queued");
    res.status(409).json({ error: error instanceof Error ? error.message : "The post could not be queued for publishing." });
    return;
  }
  try {
    await processDuePublishJobs(new Date());
  } catch (error) {
    req.log.error({ err: error, userId: authUser.id, postId: post.id }, "Immediate publish job will be retried by the scheduler");
  }
  const [updated] = await db.select().from(contentPiecesTable)
    .where(and(eq(contentPiecesTable.id, post.id), eq(contentPiecesTable.userId, authUser.id))).limit(1);
  if (!updated) {
    res.status(404).json({ error: "Post not found after publishing." });
    return;
  }
  res.json(toPostResponse(updated));
});

export default router;
