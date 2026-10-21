import { and, count, desc, eq, gte } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { z } from "zod";
import {
  BoostScheduledPostBody,
  BoostScheduledPostResponse,
  CreatePaidCampaignBody,
  CreatePaidCampaignResponse,
  GeneratePaidCreativeBody,
  GeneratePaidCreativeResponse,
  GetPlusAccessResponse,
  JoinPlusWaitlistResponse,
  ListPaidCampaignsResponse,
  UpdatePaidCampaignBody,
  UpdatePaidCampaignParams,
  UpdatePaidCampaignResponse,
} from "@workspace/api-zod";
import {
  brandProfilesTable,
  contentPiecesTable,
  db,
  mediaAssetsTable,
  paidCampaignsTable,
  plusSubscriptionsTable,
  plusWaitlistTable,
  socialAccountsTable,
  subscriptionsTable,
  usersTable,
} from "@workspace/db";
import { analyzeImage, generateStructured } from "../lib/ai-provider";
import { createCloudinaryDeliveryUrl, getCloudinaryConfig } from "../lib/cloudinary";
import { kampalaMonthStart } from "../lib/subscription-access";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();
const creativeSchema = z.object({
  headline: z.string().max(30).optional(),
  description: z.string().max(90).optional(),
  primaryText: z.string().max(2200).optional(),
  callToAction: z.string().max(80).optional(),
  hook: z.string().max(120).optional(),
  caption: z.string().max(2200).optional(),
  headlines: z.array(z.string().max(30)).max(3).optional(),
  descriptions: z.array(z.string().max(90)).max(3).optional(),
  targetAudienceSuggestion: z.string().max(300).optional(),
  bestPlatform: z.enum(["google", "meta", "tiktok"]).optional(),
});
type Creative = z.infer<typeof creativeSchema>;

async function getPlusEntitlement(userId: string, isAdmin: boolean): Promise<boolean> {
  if (isAdmin) return true;
  const [lifetime] = await db
    .select({ lifetimeAccess: subscriptionsTable.lifetimeAccess })
    .from(subscriptionsTable)
    .where(eq(subscriptionsTable.userId, userId))
    .limit(1);
  if (lifetime?.lifetimeAccess) return true;
  const [plus] = await db
    .select({ stripeStatus: plusSubscriptionsTable.stripeStatus, plan: plusSubscriptionsTable.plan })
    .from(plusSubscriptionsTable)
    .where(eq(plusSubscriptionsTable.userId, userId))
    .limit(1);
  return plus?.plan === "plus" && ["active", "trialing"].includes(plus.stripeStatus);
}

async function requirePlus(req: Parameters<typeof requireAuthenticatedUser>[0], res: Parameters<typeof requireAuthenticatedUser>[1]) {
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return null;
  try {
    if (!(await getPlusEntitlement(user.id, Boolean(user.isAdmin)))) {
      res.status(403).json({ error: "PLUS access is required. Join the waitlist from Pricing." });
      return null;
    }
  } catch (error) {
    req.log.error({ err: error }, "Could not check Plus access.");
    res.status(503).json({ error: "Plus access is temporarily unavailable." });
    return null;
  }
  return user;
}

function presentCampaign(row: typeof paidCampaignsTable.$inferSelect) {
  return {
    id: row.id,
    campaignName: row.campaignName,
    platform: row.platform as "google" | "meta" | "tiktok",
    objective: row.objective,
    dailyBudgetCents: row.dailyBudgetCents,
    location: row.location,
    targetAudience: row.targetAudience,
    creative: row.creative,
    status: row.status as "draft" | "active" | "paused",
    clicks: row.clicks,
    spendCents: row.spendCents,
    mediaAssetId: row.mediaAssetId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function ownedImageDataUrl(userId: string, mediaAssetId: string): Promise<string> {
  const [asset] = await db
    .select({
      userId: mediaAssetsTable.userId,
      publicId: mediaAssetsTable.publicId,
      mediaType: mediaAssetsTable.mediaType,
      provider: mediaAssetsTable.provider,
    })
    .from(mediaAssetsTable)
    .where(and(eq(mediaAssetsTable.id, mediaAssetId), eq(mediaAssetsTable.userId, userId)))
    .limit(1);
  if (!asset || asset.mediaType !== "image" || asset.provider !== "cloudinary" || !asset.publicId) {
    throw new Error("Choose an image from your own Cloudinary media library.");
  }
  if (!getCloudinaryConfig()) throw new Error("Cloudinary private media is not configured.");
  const imageUrl = createCloudinaryDeliveryUrl({
    publicId: asset.publicId,
    resourceType: "image",
    deliveryType: "authenticated",
    variant: "thumbnail",
  });
  const response = await fetch(imageUrl, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`The selected image could not be loaded (HTTP ${response.status}).`);
  const contentType = response.headers.get("content-type")?.split(";")[0] || "image/jpeg";
  if (!contentType.startsWith("image/")) throw new Error("The selected media is not an image.");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > 8 * 1024 * 1024) throw new Error("The selected image is too large to analyze.");
  return `data:${contentType};base64,${bytes.toString("base64")}`;
}

async function generateCreative(input: {
  platform: "google" | "meta" | "tiktok";
  objective: string;
  location: string;
  targetAudience: string;
  businessName: string;
  imageDescription?: string;
  imageToAd?: boolean;
}): Promise<Creative | null> {
  const system = [
    "Write accurate ad drafts for small businesses. Never invent a price, discount, stock claim, guarantee, or product fact.",
    "Use the business name only when it reads naturally. Produce copy for the requested platform and objective.",
    "For Google, headline must be at most 30 characters and description at most 90 characters.",
    "For image_to_ad, return exactly three headlines (each at most 30 characters), three descriptions (each at most 90 characters), one callToAction, a targetAudienceSuggestion, and bestPlatform.",
    "Return only JSON matching the requested fields.",
  ].join(" ");
  const user = JSON.stringify({
    platform: input.platform,
    objective: input.objective,
    location: input.location,
    targetAudience: input.targetAudience,
    businessName: input.businessName,
    mode: input.imageToAd ? "image_to_ad" : "platform_ad",
    visibleImageDescription: input.imageDescription || null,
    requirements: input.imageToAd
      ? "Create three truthful headline options, three description options, CTA, audience suggestion, and best platform."
      : input.platform === "google"
        ? "Create one headline, description, and CTA."
        : input.platform === "meta"
          ? "Create primaryText, headline, and callToAction."
          : "Create a short caption, hook, and callToAction suitable for a Spark Ad draft.",
  });
  const result = await generateStructured<Creative>(system, user, (value) => creativeSchema.parse(value));
  return result.configured ? result.data : null;
}

router.get("/plus/access", async (req, res): Promise<void> => {
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return;
  try {
    const [isPlus, postCount, accountCount, [profile], [waitlist]] = await Promise.all([
      getPlusEntitlement(user.id, Boolean(user.isAdmin)),
      db.select({ value: count() }).from(contentPiecesTable)
        .where(and(eq(contentPiecesTable.userId, user.id), gte(contentPiecesTable.createdAt, kampalaMonthStart()))),
      db.select({ value: count() }).from(socialAccountsTable)
        .where(and(eq(socialAccountsTable.userId, user.id), eq(socialAccountsTable.status, "connected"))),
      db.select({ googleFlowEmail: usersTable.googleFlowEmail })
        .from(usersTable).where(eq(usersTable.id, user.id)).limit(1),
      db.select({ status: plusWaitlistTable.status })
        .from(plusWaitlistTable).where(eq(plusWaitlistTable.userId, user.id)).limit(1),
    ]);
    const [subscription] = await db.select({ stripeStatus: plusSubscriptionsTable.stripeStatus })
      .from(plusSubscriptionsTable).where(eq(plusSubscriptionsTable.userId, user.id)).limit(1);
    res.json(GetPlusAccessResponse.parse({
      isPlus,
      stripeConnected: Boolean(subscription && ["active", "trialing"].includes(subscription.stripeStatus)),
      waitlistStatus: waitlist?.status ?? null,
      postsThisMonth: Number(postCount[0]?.value ?? 0),
      monthlyPostLimit: isPlus ? null : 10,
      connectedAccounts: Number(accountCount[0]?.value ?? 0),
      accountLimit: isPlus ? null : 3,
      watermarkEnabled: !isPlus,
      googleFlowEmail: profile?.googleFlowEmail ?? null,
    }));
  } catch (error) {
    req.log.error({ err: error }, "Could not load Plus access.");
    res.status(503).json({ error: "Plan details are temporarily unavailable." });
  }
});

router.post("/plus/waitlist", async (req, res): Promise<void> => {
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return;
  try {
    const [existing] = await db.select({ status: plusWaitlistTable.status })
      .from(plusWaitlistTable).where(eq(plusWaitlistTable.userId, user.id)).limit(1);
    if (!existing) {
      await db.insert(plusWaitlistTable).values({ userId: user.id, plan: "plus", status: "waiting" });
    }
    res.json(JoinPlusWaitlistResponse.parse({ joined: !existing, plan: "plus", status: "waiting" }));
  } catch (error) {
    req.log.error({ err: error }, "Could not save Plus waitlist request.");
    res.status(503).json({ error: "The Plus waitlist is temporarily unavailable." });
  }
});

router.get("/paid-campaigns", async (req, res): Promise<void> => {
  const user = await requirePlus(req, res);
  if (!user) return;
  const rows = await db.select().from(paidCampaignsTable)
    .where(eq(paidCampaignsTable.userId, user.id))
    .orderBy(desc(paidCampaignsTable.createdAt));
  res.json(ListPaidCampaignsResponse.parse(rows.map(presentCampaign)));
});

router.post("/paid-campaigns/generate", async (req, res): Promise<void> => {
  const user = await requirePlus(req, res);
  if (!user) return;
  const parsed = GeneratePaidCreativeBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Check the ad goal, budget, audience, and image selection." });
    return;
  }
  const input = parsed.data;
  let imageDescription: string | undefined;
  if (input.mode === "image_to_ad") {
    if (!input.mediaAssetId) {
      res.status(400).json({ error: "Select an image from your media library first." });
      return;
    }
    try {
      const image = await ownedImageDataUrl(user.id, input.mediaAssetId);
      const vision = await analyzeImage(image);
      if (!vision.configured) {
        res.status(503).json({ error: "Connect Gemini or Groq to analyze image ads." });
        return;
      }
      imageDescription = vision.data;
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : "Image analysis failed." });
      return;
    }
  }
  try {
    const [profile] = await db.select({ businessName: usersTable.businessName })
      .from(usersTable).where(eq(usersTable.id, user.id)).limit(1);
    const generated = await generateCreative({
      platform: input.platform,
      objective: input.objective,
      location: input.location,
      targetAudience: input.targetAudience,
      businessName: profile?.businessName?.trim() || "the business",
      imageDescription,
      imageToAd: input.mode === "image_to_ad",
    });
    if (!generated) {
      res.status(503).json({ error: "Gemini and Groq are not configured for ad generation." });
      return;
    }
    if (input.mode === "image_to_ad" &&
      ((generated.headlines?.length ?? 0) < 3 ||
        (generated.descriptions?.length ?? 0) < 3 ||
        !generated.callToAction ||
        !generated.targetAudienceSuggestion ||
        (generated.bestPlatform !== "google" && generated.bestPlatform !== "meta"))) {
      res.status(502).json({ error: "The AI response did not include all three ad options and guidance. Try generating again." });
      return;
    }
    if (input.mode === "creative" && (
      input.platform === "google"
        ? !generated.headline || !generated.description
        : input.platform === "meta"
          ? !generated.primaryText || !generated.headline || !generated.callToAction
          : !generated.caption || !generated.hook
    )) {
      res.status(502).json({ error: "The AI response was missing required ad copy. Try generating again." });
      return;
    }
    const isIran = /iran|tehran|tabriz/i.test(input.location);
    const estimatedReach = input.mode === "image_to_ad"
      ? Math.round((input.dailyBudgetCents / 100) * 400)
      : null;
    res.json(GeneratePaidCreativeResponse.parse({
      configured: true,
      creative: generated,
      imageAnalysis: imageDescription ?? null,
      estimatedReach,
      estimateNote: input.mode === "image_to_ad"
        ? `Rough planning illustration only${isIran ? "; not a Google, Meta, or TikTok forecast" : "; not a platform forecast"}. Actual reach depends on auction, targeting, creative, and platform approval.`
        : null,
    }));
  } catch (error) {
    req.log.error({ err: error }, "Ad creative generation failed.");
    res.status(502).json({ error: error instanceof Error ? error.message : "Ad creative generation failed." });
  }
});

router.post("/paid-campaigns", async (req, res): Promise<void> => {
  const user = await requirePlus(req, res);
  if (!user) return;
  const parsed = CreatePaidCampaignBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Check the campaign details and generated creative." });
    return;
  }
  const input = parsed.data;
  if (input.mediaAssetId) {
    const [asset] = await db.select({ id: mediaAssetsTable.id }).from(mediaAssetsTable)
      .where(and(eq(mediaAssetsTable.id, input.mediaAssetId), eq(mediaAssetsTable.userId, user.id))).limit(1);
    if (!asset) {
      res.status(404).json({ error: "The selected media is not in your library." });
      return;
    }
  }
  const [created] = await db.insert(paidCampaignsTable).values({
    userId: user.id,
    mediaAssetId: input.mediaAssetId ?? null,
    campaignName: input.campaignName,
    platform: input.platform,
    objective: input.objective,
    dailyBudgetCents: input.dailyBudgetCents,
    location: input.location,
    targetAudience: input.targetAudience,
    creative: input.creative,
    status: "draft",
  }).returning();
  res.status(201).json(CreatePaidCampaignResponse.parse(presentCampaign(created)));
});

router.post("/paid-campaigns/boost", async (req, res): Promise<void> => {
  const user = await requirePlus(req, res);
  if (!user) return;
  const parsed = BoostScheduledPostBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Select a scheduled post, platform, and daily budget." });
    return;
  }
  const [post] = await db.select().from(contentPiecesTable)
    .where(and(
      eq(contentPiecesTable.id, parsed.data.postId),
      eq(contentPiecesTable.userId, user.id),
      eq(contentPiecesTable.status, "SCHEDULED"),
    )).limit(1);
  if (!post) {
    res.status(404).json({ error: "That scheduled post could not be found in your workspace." });
    return;
  }
  const [created] = await db.insert(paidCampaignsTable).values({
    userId: user.id,
    mediaAssetId: post.mediaAssetIds?.[0] ?? null,
    campaignName: `${post.title} — ${parsed.data.platform} boost`,
    platform: parsed.data.platform,
    objective: "Boost scheduled post",
    dailyBudgetCents: parsed.data.dailyBudgetCents,
    location: "",
    targetAudience: "",
    creative: {
      primaryText: post.caption || post.title,
      headline: post.title,
      caption: post.caption || "",
      callToAction: "Learn more",
      estimatedReach: Math.round((parsed.data.dailyBudgetCents / 100) * 400),
      estimateNote: "Rough illustration only, not a platform forecast.",
    },
    status: "draft",
  }).returning();
  res.status(201).json(BoostScheduledPostResponse.parse(presentCampaign(created)));
});

router.patch("/paid-campaigns/:id", async (req, res): Promise<void> => {
  const user = await requirePlus(req, res);
  if (!user) return;
  const params = UpdatePaidCampaignParams.safeParse(req.params);
  const parsed = UpdatePaidCampaignBody.safeParse(req.body);
  if (!params.success || !parsed.success || Object.keys(parsed.data || {}).length === 0) {
    res.status(400).json({ error: "Enter a valid status, click count, or spend amount." });
    return;
  }
  const [updated] = await db.update(paidCampaignsTable)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(and(eq(paidCampaignsTable.id, params.data.id), eq(paidCampaignsTable.userId, user.id)))
    .returning();
  if (!updated) {
    res.status(404).json({ error: "Campaign not found." });
    return;
  }
  res.json(UpdatePaidCampaignResponse.parse(presentCampaign(updated)));
});

export default router;
