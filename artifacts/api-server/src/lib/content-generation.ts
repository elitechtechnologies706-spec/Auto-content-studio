import { and, asc, count, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  activityLogsTable,
  brandProfilesTable,
  contentPiecesTable,
  contentPlansTable,
  contentVariantsTable,
  db,
  mediaAssetsTable,
  productsTable,
  subscriptionsTable,
  usersTable,
  type BrandBrainDocument,
  type ContentPlanItem,
  type SocialPlatform,
} from "@workspace/db";
import { generateStructured, type AiResult } from "./ai-provider";
import { logger } from "./logger";
import { appendWhatsAppEndCard } from "./media-processing";
import { evaluatePostQuality } from "./post-quality";
import { removeWhatsAppContactDetails, whatsappEnquiryMessage } from "./whatsapp-copy";
import { isAdminEmail } from "./admin-access";
import { kampalaMonthStart, monthlyPostLimit } from "./subscription-access";

const brandBrainSchema = z.object({
  summary: z.string().min(1).max(500),
  voice: z.string().min(1).max(300),
  audience: z.string().min(1).max(300),
  contentPillars: z.array(z.string().min(1).max(100)).min(3).max(6),
  guardrails: z.array(z.string().min(1).max(200)).max(8),
});

const planItemSchema = z.object({
  day: z.number().int().min(1).max(30),
  category: z.string().min(1).max(60),
  topic: z.string().min(3).max(200),
  objective: z.string().min(1).max(250),
  callToAction: z.string().min(1).max(200),
  caption: z.string().min(10).max(2000),
  hashtags: z.array(z.string().min(2).max(50)).min(5).max(10),
  bestTime: z.enum(["07:00", "12:30", "19:00"]),
});

const planSchema = z.object({
  brandBrain: brandBrainSchema,
  plan: z.object({
    title: z.string().min(1).max(120),
    summary: z.string().min(1).max(500),
    items: z.array(planItemSchema).length(30),
  }),
});

export async function generateClientBrandBrain(input: {
  businessName: string;
  niche: string;
  services: string[];
}): Promise<{ configured: boolean; brandBrain: BrandBrainDocument }> {
  const fallback: BrandBrainDocument = {
    summary: `${input.businessName} provides ${input.services.length ? input.services.join(", ") : input.niche}. Use only these details until the owner adds more.`,
    voice: "Warm, direct, helpful, and sales-focused",
    audience: "Customers looking for the listed business services.",
    contentPillars: ["Service education", "Product highlights", "Customer questions", "Behind the scenes"],
    guardrails: [
      "Use only confirmed business details and visible media.",
      "Never invent prices, offers, reviews, certifications, or performance claims.",
      "Ask the owner to provide missing business facts.",
    ],
  };
  try {
    const result = await generateStructured(
      [
        "Create a concise brand brain for a real small business.",
        "Use only the business name, niche, and services supplied; never invent products, prices, proof, addresses, or claims.",
        "Return a JSON object with summary, voice, audience, 3 to 6 contentPillars, and guardrails.",
      ].join(" "),
      JSON.stringify(input),
      (value) => brandBrainSchema.parse(value),
    );
    return { configured: result.configured, brandBrain: result.configured ? result.data : fallback };
  } catch (error) {
    logger.warn({ err: error }, "Client Brand Brain generation failed; keeping profile-based guidance.");
    return { configured: false, brandBrain: fallback };
  }
}

const generatedPostSchema = z.object({
  category: z.string().min(1).max(60).nullable().optional(),
  caption: z.string().min(1).max(3000).nullable().optional(),
  hashtags: z.preprocess(
    (value) => Array.isArray(value) ? value : [],
    z.array(z.string().min(1).max(50)).min(5).max(10),
  ),
  cta: z.string().min(1).max(250).nullable().optional(),
  quality: z.object({
    grammar: z.preprocess(
      (value) => typeof value === "string" && value.trim().toUpperCase().startsWith("PASS") ? "PASS" : "REVIEW",
      z.enum(["PASS", "REVIEW"]),
    ),
    brandTone: z.preprocess(
      (value) => typeof value === "string" && value.trim().toUpperCase().startsWith("PASS") ? "PASS" : "REVIEW",
      z.enum(["PASS", "REVIEW"]),
    ),
    status: z.preprocess(
      (value) => typeof value === "string" && value.trim().toUpperCase() === "BLOCKED" ? "BLOCKED"
        : typeof value === "string" && value.trim().toUpperCase() === "READY" ? "READY" : "HUMAN_REVIEW",
      z.enum(["READY", "HUMAN_REVIEW", "BLOCKED"]),
    ),
    notes: z.preprocess(
      (value) => typeof value === "string" ? [value] : Array.isArray(value) ? value : [],
      z.array(z.string().max(240)).max(8),
    ),
  }),
});

type GeneratedPlan = z.infer<typeof planSchema>;
type GeneratedPost = z.infer<typeof generatedPostSchema>;
type BrandPlanResult = {
  configured: boolean;
  reused: boolean;
  postsCreated: number;
  data: {
    brandBrain: BrandBrainDocument;
    plan: { id: string; title: string; summary: string; items: ContentPlanItem[]; createdAt: Date };
  };
};

export function formatUG(number: string | null): string | null {
  if (!number) return null;
  let value = number.trim().replace(/[^\d+]/g, "");
  if (!value) return null;
  if (value.startsWith("+256")) value = value.slice(1);
  else if (value.startsWith("0")) value = `256${value.slice(1)}`;
  else if (value.startsWith("+")) value = value.slice(1);
  if (!/^\d{8,15}$/.test(value)) return null;
  return value;
}

export function whatsappUrl(
  number: string | null,
  caption?: string | null,
  context?: { businessName?: string | null; productName?: string | null; productPrice?: string | null },
): string | null {
  const formatted = formatUG(number);
  if (!formatted) return null;
  const url = new URL(`https://wa.me/${formatted}`);
  if (caption?.trim()) url.searchParams.set("text", whatsappEnquiryMessage(caption, context));
  return url.toString();
}

function normalizeHashtags(tags: string[]): string[] {
  return [
    ...new Set(
      tags
        .map((tag) => `#${tag.replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, "")}`)
        .filter((tag) => tag.length > 1 && !/\d{8,}/.test(tag)),
    ),
  ];
}

const FALLBACK_HASHTAGS = [
  "#SmallBusiness",
  "#LocalBusiness",
  "#BusinessTips",
  "#Community",
  "#CustomerCare",
];

export function hashtagsForTopic(tags: string[], topic: string): string[] {
  const topicTags = topic
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 3)
    .map((word) => `#${word}`);
  return normalizeHashtags([...tags, ...topicTags, ...FALLBACK_HASHTAGS]).slice(0, 12);
}

function fallbackHashtags(topic: string): string[] {
  const topicTags = topic
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 3)
    .map((word) => `#${word}`);
  return normalizeHashtags([
    ...topicTags,
    "#KampalaBusiness",
    "#UgandaBusiness",
    "#LocalBusiness",
    "#SmallBusiness",
    "#Community",
    "#SupportLocal",
    "#CustomerCare",
    "#MadeInUganda",
  ]).slice(0, 12);
}

function hashtagsFromVision(tags: string[], description: string, topic: string): string[] {
  const visualWords = description
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 3)
    .map((word) => `#${word}`);
  const normalized = normalizeHashtags([...tags, ...visualWords]);
  if (normalized.length >= 8) return normalized.slice(0, 12);
  return normalizeHashtags([...normalized, ...fallbackHashtags(topic)]).slice(0, 12);
}

function topicPlaceholder(topic: string): string {
  const safeTopic = topic
    .slice(0, 100)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#1E1E24"/><stop offset="1" stop-color="#302044"/></linearGradient></defs><rect width="1080" height="1350" fill="url(#g)"/><circle cx="890" cy="180" r="250" fill="#7C5CFF" opacity=".2"/><circle cx="140" cy="1180" r="300" fill="#FF6B00" opacity=".18"/><text x="86" y="560" fill="#FF6B00" font-family="Arial,sans-serif" font-size="38" font-weight="700">TODAY'S POST IDEA</text><text x="86" y="650" fill="#fff" font-family="Arial,sans-serif" font-size="52" font-weight="700">${safeTopic}</text><text x="86" y="1260" fill="#c9c5d0" font-family="Arial,sans-serif" font-size="28">Auto Content Studio</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function ensureSalesAction(caption: string): string {
  const trimmed = caption.trim();
  const includesAction = /\b(?:ask|book|buy|contact|discover|enquire|explore|get in touch|learn more|order|shop|try)\b/i
    .test(trimmed);
  return includesAction
    ? trimmed
    : `${trimmed}\n\nContact us to explore the right option for you.`;
}

const PLAN_CATEGORIES = [
  "Educational",
  "Promotional",
  "Behind the scenes",
  "Engagement",
  "Product",
  "Social proof",
  "Tips",
  "CTA",
];
const PLAN_TIMES = ["07:00", "12:30", "19:00"] as const;
const CROP_TEMPLATES = ["portrait-center", "portrait-left", "portrait-right", "square-center", "zoom-in"];

function kampalaDateOffset(now: Date, offsetDays: number): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Kampala",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const day = Number(parts.find((part) => part.type === "day")?.value);
  return new Date(Date.UTC(year, month - 1, day + offsetDays)).toISOString().slice(0, 10);
}

function fallbackPlan(input: {
  businessName: string;
  location: string | null;
  currentBrand: {
    industry: string | null;
    tone: string | null;
    audience: string | null;
    businessDescription: string | null;
    locationDetails: string | null;
  } | null;
}): GeneratedPlan {
  const businessName = input.businessName.trim();
  const location = input.location?.trim() || input.currentBrand?.locationDetails?.trim() || "";
  const description = input.currentBrand?.businessDescription?.trim();
  const businessContext = description || input.currentBrand?.industry || "your business";
  const brandBrain: BrandBrainDocument = {
    summary: `${businessName} content starter plan. Only confirmed profile details are used.`,
    voice: input.currentBrand?.tone || "Clear, helpful, and sales-focused",
    audience: input.currentBrand?.audience || "Audience not specified in the profile.",
    contentPillars: ["Education", "Service highlights", "Behind the scenes", "Customer questions", "Enquiries"],
    guardrails: [
      "Use only confirmed business facts.",
      "Do not invent prices, offers, products, reviews, or performance claims.",
      "Ask the business owner to review each draft before publishing.",
    ],
  };
  const items = Array.from({ length: 30 }, (_, index) => {
    const day = index + 1;
    const category = PLAN_CATEGORIES[index % PLAN_CATEGORIES.length]!;
    const topic = `${category}: ${businessContext}`;
    const locationText = location ? ` in ${location}` : "";
    const caption = ensureSalesAction(
      `${businessName}${locationText} — ${topic}. Contact us to discuss what you need.`,
    );
    return {
      day,
      category,
      topic,
      objective: `Encourage a relevant enquiry with a clear, truthful ${category.toLowerCase()} post.`,
      callToAction: "Chat with us to learn more.",
      caption,
      hashtags: fallbackHashtags(`${businessName} ${location} ${topic}`).slice(0, 8),
      bestTime: PLAN_TIMES[index % PLAN_TIMES.length]!,
    };
  });
  return {
    brandBrain,
    plan: {
      title: `${businessName} — 30-Day Content Plan`,
      summary: "A review-ready month of sales-led post drafts using the saved profile and verified media.",
      items,
    },
  };
}

function rotateMedia(
  items: ContentPlanItem[],
  assets: Array<{
    id: string;
    objectPath: string;
    publicUrl: string | null;
    mediaType: string;
    usedCount: number;
    lastUsedAt: Date | null;
  }>,
  now: Date,
): ContentPlanItem[] {
  const plannedUses = new Map<string, number>();
  let lastAssetId: string | null = null;
  const images = assets.filter((asset) => asset.mediaType.startsWith("image/"));
  const videos = assets.filter((asset) => asset.mediaType.startsWith("video/"));

  return items.map((item, index) => {
    const textOnlyDay = index % 5 === 4;
    const preferredPool = textOnlyDay
      ? []
      : videos.length > 0 && index % 4 === 2
        ? videos
        : images.length > 0
          ? images
          : videos;
    const sortedPool = [...preferredPool].sort((a, b) => {
      const aUses = a.usedCount + (plannedUses.get(a.id) ?? 0);
      const bUses = b.usedCount + (plannedUses.get(b.id) ?? 0);
      if (aUses !== bUses) return aUses - bUses;
      return (a.lastUsedAt?.getTime() ?? 0) - (b.lastUsedAt?.getTime() ?? 0);
    });
    const selected = sortedPool.find((asset) => asset.id !== lastAssetId);
    const selectedFormat = selected
      ? selected.mediaType.startsWith("video/") ? "VIDEO" : "IMAGE"
      : "TEXT";
    const cropTemplate = selected
      ? CROP_TEMPLATES[(selected.usedCount + (plannedUses.get(selected.id) ?? 0)) % CROP_TEMPLATES.length]!
      : null;
    if (selected) {
      plannedUses.set(selected.id, (plannedUses.get(selected.id) ?? 0) + 1);
      lastAssetId = selected.id;
    } else {
      lastAssetId = null;
    }
    return {
      ...item,
      bestTime: PLAN_TIMES[index % PLAN_TIMES.length]!,
      scheduledDate: kampalaDateOffset(now, index),
      contentFormat: selectedFormat,
      mediaAssetId: selected?.id ?? null,
      mediaUrl: selected ? selected.publicUrl || `/api/storage${selected.objectPath}` : null,
      mediaType: selected?.mediaType ?? null,
      cropTemplate,
    };
  });
}

export async function generateBrandPlan(input: {
  userId: string;
  businessName: string;
  whatsappNumber: string | null;
  location: string | null;
  logoUrl: string | null;
  brandColors: string[];
  currentBrand: {
    industry: string | null;
    tone: string | null;
    audience: string | null;
    businessDescription: string | null;
    locationDetails: string | null;
  } | null;
  platforms?: SocialPlatform[];
}): Promise<BrandPlanResult> {
  const now = new Date();
  const monthStart = kampalaMonthStart(now);
  const [existingPlan] = await db
    .select()
    .from(contentPlansTable)
    .where(and(eq(contentPlansTable.userId, input.userId), gte(contentPlansTable.createdAt, monthStart)))
    .orderBy(desc(contentPlansTable.createdAt))
    .limit(1);
  if (existingPlan?.items.length === 30) {
    const [brand] = await db
      .select({ brandBrain: brandProfilesTable.brandBrain })
      .from(brandProfilesTable)
      .where(eq(brandProfilesTable.userId, input.userId))
      .limit(1);
    return {
      configured: false,
      reused: true,
      postsCreated: 0,
      data: {
        brandBrain: brand?.brandBrain ?? fallbackPlan(input).brandBrain,
        plan: {
          id: existingPlan.id,
          title: existingPlan.title,
          summary: existingPlan.summary,
          items: existingPlan.items,
          createdAt: existingPlan.createdAt,
        },
      },
    };
  }

  let configured = false;
  let generated: GeneratedPlan;
  try {
    const result = await generateStructured(
      [
        "Create a practical 30-day social content plan for a real African small business.",
        "Use only the business facts supplied. Never invent prices, offers, products, certifications, addresses, testimonials, or performance claims.",
        "Make every caption sales-led with a clear enquiry, booking, or purchase action, but never include a phone number or unsupported offer.",
        "Use Kampala/East Africa context only when the supplied location supports it.",
        "Use a balanced mix of Educational, Promotional, Behind the scenes, Engagement, Product, Social proof, Tips, and CTA categories. Do not invent customer testimonials; use social-proof prompts that ask the owner to add a verified example.",
        "Return exactly 30 items, numbered 1 through 30, with distinct topics, captions, 5 to 10 hashtags, objectives, safe calls to action, and bestTime chosen from 07:00, 12:30, 19:00 East Africa Time.",
        "Return valid JSON with brandBrain {summary, voice, audience, contentPillars, guardrails} and plan {title, summary, items}.",
      ].join(" "),
      JSON.stringify({
        businessName: input.businessName,
        location: input.location,
        industry: input.currentBrand?.industry,
        tone: input.currentBrand?.tone,
        audience: input.currentBrand?.audience,
        businessDescription: input.currentBrand?.businessDescription,
        brandColors: input.brandColors,
      }),
      (value) => planSchema.parse(value),
    );
    configured = result.configured;
    generated = result.configured ? result.data : fallbackPlan(input);
  } catch (error) {
    logger.warn({ err: error, userId: input.userId }, "AI monthly plan generation failed; using the reviewable starter plan");
    generated = fallbackPlan(input);
  }

  const assets = await db
    .select({
      id: mediaAssetsTable.id,
      objectPath: mediaAssetsTable.objectPath,
      publicUrl: mediaAssetsTable.publicUrl,
      mediaType: mediaAssetsTable.mediaType,
      usedCount: mediaAssetsTable.usedCount,
      lastUsedAt: mediaAssetsTable.lastUsedAt,
    })
    .from(mediaAssetsTable)
    .where(eq(mediaAssetsTable.userId, input.userId))
    .orderBy(asc(mediaAssetsTable.usedCount), asc(mediaAssetsTable.lastUsedAt));
  const planItems = rotateMedia(generated.plan.items, assets, now).map((item) => ({
    ...item,
    caption: ensureSalesAction(item.caption?.trim() || `${input.businessName} — ${item.topic}. Contact us to learn more.`),
    hashtags: hashtagsForTopic(item.hashtags ?? [], `${input.businessName} ${item.topic}`).slice(0, 10),
  }));

  const saved = await db.transaction(async (tx) => {
    await tx
      .insert(brandProfilesTable)
      .values({
        userId: input.userId,
        industry: input.currentBrand?.industry ?? null,
        tone: input.currentBrand?.tone ?? null,
        audience: input.currentBrand?.audience ?? null,
        businessDescription: input.currentBrand?.businessDescription ?? null,
        locationDetails: input.location,
        brandBrain: generated.brandBrain,
      })
      .onConflictDoUpdate({
        target: brandProfilesTable.userId,
        set: {
          locationDetails: input.location,
          brandBrain: generated.brandBrain,
          updatedAt: new Date(),
        },
      });

    const [user] = await tx
      .select({ email: usersTable.email })
      .from(usersTable)
      .where(eq(usersTable.id, input.userId))
      .limit(1);
    const [subscription] = await tx
      .select()
      .from(subscriptionsTable)
      .where(eq(subscriptionsTable.userId, input.userId))
      .limit(1);
    const [monthlyCount] = await tx
      .select({ value: count() })
      .from(contentPiecesTable)
      .where(and(eq(contentPiecesTable.userId, input.userId), gte(contentPiecesTable.createdAt, monthStart)));
    const usedThisMonth = Number(monthlyCount?.value ?? 0);
    const adminOrLifetime = isAdminEmail(user?.email) || subscription?.lifetimeAccess === true;
    const currentPeriodEnd = subscription?.currentPeriodEnd;
    const periodActive = Boolean(currentPeriodEnd && currentPeriodEnd > now);
    const paidAccess = subscription?.demoUnlocked === true && periodActive ||
      ["active", "paid", "trialing"].includes(subscription?.status ?? "") && periodActive;
    const trialActive = subscription?.status === "free_demo" &&
      now.getTime() - (subscription.createdAt?.getTime() ?? now.getTime()) <= 7 * 24 * 60 * 60 * 1000;
    const planLimit = monthlyPostLimit(subscription?.plan);
    const availablePosts = adminOrLifetime
      ? 30
      : paidAccess
        ? planLimit === null
          ? 30
          : Math.max(0, Math.min(30, planLimit - usedThisMonth))
        : trialActive && (subscription?.demosUsed ?? 0) === 0
          ? 1
          : 0;

    const [plan] = await tx
      .insert(contentPlansTable)
      .values({
        userId: input.userId,
        title: `${input.businessName} — 30-Day Content Plan`,
        summary: generated.plan.summary,
        items: planItems,
      })
      .returning();
    if (!plan) throw new Error("Content plan could not be saved.");

    let postsCreated = 0;
    for (const [index, item] of planItems.entries()) {
      if (postsCreated >= availablePosts) break;
      const caption = item.caption || `${input.businessName} — ${item.topic}. Contact us to learn more.`;
      const [post] = await tx
        .insert(contentPiecesTable)
        .values({
          userId: input.userId,
          contentPlanId: plan.id,
          planItemIndex: index,
          title: item.topic,
          contentType: "POST",
          category: item.category,
          caption,
          hashtags: item.hashtags ?? [],
          platforms: input.platforms ?? [],
          mediaAssetIds: item.mediaAssetId ? [item.mediaAssetId] : [],
          mediaUrl: item.mediaUrl,
          originalMediaUrl: item.mediaUrl,
          mediaType: item.mediaType,
          ctaText: item.callToAction,
          whatsappCtaUrl: whatsappUrl(input.whatsappNumber, caption, {
            businessName: input.businessName,
            productName: item.topic,
          }),
          qualityScore: configured ? 72 : 58,
          qualityStatus: "HUMAN_REVIEW",
          qualityReport: {
            status: "HUMAN_REVIEW",
            source: configured ? "ai_generated_monthly_plan" : "profile_based_fallback",
            notes: configured
              ? ["Review all business claims and media before approving."]
              : ["AI was unavailable; this profile-based starter draft needs human review."],
            scheduledDate: item.scheduledDate,
            bestTime: item.bestTime,
            cropTemplate: item.cropTemplate,
          },
          status: "DRAFT",
        })
        .returning();
      if (!post) continue;
      if (item.mediaAssetId) {
        await tx
          .update(mediaAssetsTable)
          .set({ usedCount: sql`${mediaAssetsTable.usedCount} + 1`, lastUsedAt: now })
          .where(and(eq(mediaAssetsTable.id, item.mediaAssetId), eq(mediaAssetsTable.userId, input.userId)));
      }
      if (item.mediaAssetId || item.cropTemplate) {
        await tx.insert(contentVariantsTable).values({
          userId: input.userId,
          contentPieceId: post.id,
          variantNumber: 1,
          caption,
          imageUrl: item.mediaUrl,
          cropTemplate: item.cropTemplate,
          qualityStatus: "HUMAN_REVIEW",
        });
      }
      postsCreated += 1;
    }
    if (trialActive && postsCreated > 0) {
      await tx
        .update(subscriptionsTable)
        .set({ demosUsed: sql`${subscriptionsTable.demosUsed} + 1` })
        .where(eq(subscriptionsTable.userId, input.userId));
    }
    await tx.insert(activityLogsTable).values({
      userId: input.userId,
      action: "content_plan_created",
      message: `A 30-day content plan is ready with ${postsCreated} draft post${postsCreated === 1 ? "" : "s"}.`,
    });
    return { plan, postsCreated };
  });

  if (!saved.plan) throw new Error("Content plan could not be saved.");
  return {
    configured,
    reused: false,
    postsCreated: saved.postsCreated,
    data: {
      brandBrain: generated.brandBrain,
      plan: {
        id: saved.plan.id,
        title: saved.plan.title,
        summary: saved.plan.summary,
        items: saved.plan.items,
        createdAt: saved.plan.createdAt,
      },
    },
  };
}

export async function generatePost(input: {
  userId: string;
  clientId?: string | null;
  campaignId?: string | null;
  campaignName?: string | null;
  campaignObjective?: string | null;
  brandBrain: BrandBrainDocument | null;
  brandProfile: {
    industry: string | null;
    tone: string | null;
    audience: string | null;
    businessDescription: string | null;
    locationDetails: string | null;
  } | null;
  businessName: string | null;
  logoUrl?: string | null;
  brandColors?: string[];
  location: string | null;
  whatsappNumber: string | null;
  website1?: string | null;
  website2?: string | null;
  topic: string;
  ideaDirection?: string;
  language?: "en" | "lg" | "sw";
  preferredHook?: string | null;
  hookPatternId?: string | null;
  mediaUrl?: string | null;
  originalMediaUrl?: string | null;
  mediaType?: string | null;
  thumbnailUrl?: string | null;
  mediaAnalysis?: string | null;
  visionFailed?: boolean;
  aiAnalysis?: string | null;
  platforms?: import("@workspace/db").SocialPlatform[];
  categoryHint?: string;
  contentPlanId?: string;
  planItemIndex?: number;
  replaceDraftId?: string;
}): Promise<{
  post: typeof contentPiecesTable.$inferSelect;
  generationWarning: string | null;
}> {
  const safeTopic = removeWhatsAppContactDetails(input.topic) || "Uploaded media";
  const safeMediaAnalysis = removeWhatsAppContactDetails(input.mediaAnalysis ?? null);
  let savedProducts: Array<{ name: string; description: string | null; price: string | null; currency: string | null; stockQuantity: number | null }> = [];
  try {
    savedProducts = await db.select({
      name: productsTable.name,
      description: productsTable.description,
      price: productsTable.price,
      currency: productsTable.currency,
      stockQuantity: productsTable.stockQuantity,
    }).from(productsTable).where(and(
      eq(productsTable.userId, input.userId),
      input.clientId
        ? eq(productsTable.clientId, input.clientId)
        : isNull(productsTable.clientId),
      eq(productsTable.isActive, true),
    ));
  } catch (error) {
    logger.warn({ err: error, userId: input.userId }, "Saved product details could not be loaded; content generation will continue without price claims.");
  }
  const topicLower = safeTopic.toLocaleLowerCase();
  const matchedProduct = savedProducts.find((product) =>
    topicLower.includes(product.name.toLocaleLowerCase()) ||
    product.name.toLocaleLowerCase().includes(topicLower),
  );
  const isOutOfStock = matchedProduct?.stockQuantity === 0;
  const hasBrandBrain = Boolean(
    input.brandBrain &&
      Object.values(input.brandBrain).some((value) =>
        typeof value === "string" ? value.trim().length > 0 : value.length > 0,
      ),
  );
  const profileFacts = {
    businessName: input.businessName,
    industry: input.brandProfile?.industry ?? null,
    tone: input.brandProfile?.tone ?? null,
    audience: input.brandProfile?.audience ?? null,
    businessDescription: input.brandProfile?.businessDescription ?? null,
    location: input.brandProfile?.locationDetails ?? input.location,
    website1: input.website1 ?? null,
    website2: input.website2 ?? null,
  };

  let generated: GeneratedPost | null = null;
  const generationWarnings: string[] = [];
  if (isOutOfStock) {
    generationWarnings.push("The matched product is marked out of stock; review availability before publishing.");
  }
  if (input.visionFailed) {
    generationWarnings.push(input.aiAnalysis || "AI Vision could not analyze the uploaded media.");
  }
  try {
    const generatedResult = await generateStructured(
      [
        `You are ${input.businessName?.trim() || "this business"}'s social media manager.`,
        input.language === "lg"
          ? "Write the caption and call-to-action in natural Luganda. Keep hashtags readable and relevant; English brand or product names may remain unchanged."
          : input.language === "sw"
            ? "Write the caption and call-to-action in natural Swahili. Keep hashtags readable and relevant; English brand or product names may remain unchanged."
            : "Write the caption and call-to-action in clear English.",
        `Voice = ${input.brandBrain?.voice || input.brandProfile?.tone || "use a natural, warm local-business voice"}.`,
        `Brand = ${input.brandBrain?.summary || input.brandProfile?.businessDescription || "Use only the saved business profile and supplied media."}.`,
        "Write one engaging caption in first person as the business owner, 120–180 characters.",
        input.campaignObjective === "TREND_ONLINE"
          ? "This is a Trend Online campaign: prioritize local discovery and shareable relevance. Do not claim a topic is trending or viral without verified trend data."
          : "The primary goal is sales and qualified inquiries: make the caption persuasive, benefit-led, and conversion-focused, with a clear next step.",
        input.campaignObjective === "GET_SALES"
          ? "This is a Get Sales campaign: encourage an order or WhatsApp enquiry. Mention a discount only when the business has provided a verified offer."
          : "",
        "Tie any benefit and action to verified business facts, the topic, or visible media. For educational posts, connect the useful tip to a natural inquiry path.",
        "Never invent prices, discounts, stock, availability, results, guarantees, testimonials, products, or urgency.",
        isOutOfStock
          ? "The matched product is confirmed out of stock. Do not claim it is available, do not switch to a different product, and make this a neutral availability inquiry for HUMAN_REVIEW."
          : "",
        input.preferredHook
          ? `Start the caption with this approved, non-scarcity hook exactly: ${input.preferredHook}`
          : "",
        input.ideaDirection
          ? "Use the selected saved idea as creative direction, but rewrite it in the current brand voice and verify every factual detail against the supplied business profile."
          : "",
        "If the topic clearly matches a saved product, use that exact product name and saved price when useful. Never use a price from any other product or invent one.",
        input.mediaAnalysis
          ? "Use the visible media description as the source for the caption and hashtags; hashtags must describe what is actually visible, not merely repeat the topic."
          : "No visual media description is available. Use the supplied topic and saved business profile to write the caption; do not claim to see or describe specific objects, people, actions, or places.",
        !input.mediaAnalysis && /^(uploaded )?(media|image|video)$/i.test(safeTopic)
          ? "The user did not provide a topic and media analysis is unavailable. Write a useful, general brand-appropriate caption without inventing a specific product, scene, offer, or event."
          : "",
        "For cultural tourism brands, keep the voice welcoming, authentic, respectful, and rooted in the saved location; otherwise follow the business's saved brand voice.",
        "Include the saved location when it is relevant. Do not invent people, actions, locations, offers, prices, products, or business facts.",
        "Do not include phone numbers, WhatsApp links, or WhatsApp contact wording in the caption. The app adds a separate Chat on WhatsApp button.",
        "Never transcribe phone numbers or contact details that happen to be visible in the media.",
        "Return 5 to 10 separate relevant hashtags based on the visible media and set the CTA to Chat on WhatsApp.",
        "Review grammar and fit with the saved brand voice.",
        "Set quality status to BLOCKED only for a clear policy or factual-risk issue; use HUMAN_REVIEW if grammar or brand fit is uncertain; otherwise READY.",
        "In quality, grammar and brandTone must each be exactly PASS or REVIEW. notes must be an array of short strings.",
        "Return valid JSON with category, caption, hashtags, cta, and quality {grammar, brandTone, status, notes}.",
      ].join(" "),
      JSON.stringify({
        ...(hasBrandBrain ? { brandBrain: input.brandBrain } : {}),
        profile: profileFacts,
        mediaDescription: safeMediaAnalysis,
        topic: safeTopic,
        ideaDirection: input.ideaDirection ?? null,
        verifiedProducts: savedProducts.map((product) => ({
          name: product.name,
          description: product.description,
          ...(product.price ? { price: product.price, currency: product.currency } : {}),
          ...(product.stockQuantity != null ? { stockQuantity: product.stockQuantity } : {}),
        })),
        categoryHint: input.categoryHint ?? null,
        campaign: input.campaignId
          ? {
              name: input.campaignName ?? null,
              objective: input.campaignObjective ?? null,
            }
          : null,
        whatsappAvailable: Boolean(formatUG(input.whatsappNumber)),
        websites: [input.website1, input.website2].filter(Boolean),
      }),
      (value) => generatedPostSchema.parse(value),
    );

    if (generatedResult.configured) {
      generated = generatedResult.data;
    } else {
      generationWarnings.push("Gemini and Groq are not configured.");
      logger.warn({ topic: safeTopic }, "AI provider is not configured; saving a media/profile fallback draft.");
    }
  } catch (error) {
    if (!input.visionFailed) {
      logger.error({ err: error, topic: input.topic }, "AI generation failed; saving a profile-based fallback draft.");
      generationWarnings.push(
        error instanceof z.ZodError
          ? error.issues
              .map((issue) => `${issue.path.join(".") || "response"}: ${issue.message}`)
              .join("; ")
              .slice(0, 1200)
          : (error instanceof Error ? error.message : String(error)).slice(0, 1200),
      );
    }
  }

  const hashtags = generated
    ? hashtagsFromVision(generated.hashtags, safeMediaAnalysis || safeTopic, safeTopic)
    : fallbackHashtags(safeMediaAnalysis || safeTopic);
  const hasWhatsApp = Boolean(whatsappUrl(input.whatsappNumber));
  const normalizedPhone = formatUG(input.whatsappNumber);
  const websites = [input.website1, input.website2]
    .map((url) => url?.trim())
    .filter((url): url is string => Boolean(url && /^https?:\/\//i.test(url)));
  const websiteLink = websites[0] ?? null;
  const businessName = removeWhatsAppContactDetails(input.businessName?.trim() || "Your business") || "Your business";
  const location = removeWhatsAppContactDetails(input.location?.trim() || "Kampala") || "Kampala";
  const ctaText = hasWhatsApp ? "Chat on WhatsApp" : `Contact ${businessName} for more information.`;
  let mediaUrl = input.mediaUrl?.trim() || topicPlaceholder(safeTopic);
  let mediaType = input.mediaType?.trim() || "image/svg+xml";
  if (mediaType.startsWith("video/")) {
    if (!normalizedPhone) {
      throw new Error("Add a valid WhatsApp number in your business profile before generating a video.");
    }
    try {
      const endedVideo = await appendWhatsAppEndCard(
        input.userId,
        mediaUrl,
        mediaType,
        businessName,
        normalizedPhone,
        { logoUrl: input.logoUrl, brandColors: input.brandColors },
      );
      mediaUrl = endedVideo.mediaUrl;
      mediaType = endedVideo.mediaType;
    } catch (error) {
      logger.error(
        { err: error, userId: input.userId, mediaUrl },
        "Video end-card processing failed; preserving the uploaded video and continuing draft generation.",
      );
      generationWarnings.push("Video processing was unavailable, so the original uploaded video was kept.");
    }
  }
  const fallbackSubject = (safeMediaAnalysis || safeTopic).replace(/\s+/g, " ").trim().slice(0, 160);
  const fallbackCaption = input.language === "lg"
    ? `${input.preferredHook ? `${input.preferredHook} ` : ""}${businessName} mu ${location} - ${fallbackSubject}. ${isOutOfStock ? "Tutukirire okwebuuza oba kiriwo." : "Tutukirire tukuyambe okufuna ekikugwanira."}`
    : `${input.preferredHook ? `${input.preferredHook} ` : ""}${businessName} in ${location} - ${fallbackSubject}. ${isOutOfStock ? "Contact us to ask about availability." : "Contact us to explore the right option for you."}`;
  const rawCaption = generated?.caption?.trim() || fallbackCaption;
  const baseCaption = isOutOfStock ? rawCaption : ensureSalesAction(rawCaption);
  const captionParts = [baseCaption];
  if (websites.length) captionParts.push(`Website: ${websites.join(" · ")}`);
  const cleanedCaption = removeWhatsAppContactDetails(captionParts.join("\n\n")) || baseCaption;
  const caption = isOutOfStock ? cleanedCaption : ensureSalesAction(cleanedCaption);
  const matchedPrice = matchedProduct?.price
    ? isOutOfStock ? null : `${matchedProduct.currency || "UGX"} ${matchedProduct.price}`
    : null;
  const ctaUrl = whatsappUrl(input.whatsappNumber, caption, {
    businessName,
    productName: matchedProduct?.name ?? safeTopic,
    productPrice: matchedPrice,
  });
  const qualityChecks = evaluatePostQuality(
    caption,
    hashtags,
    generated?.quality.brandTone ?? "REVIEW",
  );
  const qualityStatus: "READY" | "HUMAN_REVIEW" | "BLOCKED" =
    !generated || input.visionFailed
      ? "HUMAN_REVIEW"
      : generated.quality.status === "BLOCKED"
        ? "BLOCKED"
        : isOutOfStock
          ? "HUMAN_REVIEW"
        : !generated.caption?.trim() ||
            generated.quality.status === "HUMAN_REVIEW" ||
            generated.quality.grammar === "REVIEW" ||
            qualityChecks.notes.length > 0
          ? "HUMAN_REVIEW"
          : "READY";
  const generationWarning = generationWarnings.length
    ? [
        generated
          ? "Caption generated from the available topic and brand details."
          : "AI caption generation was unavailable; a fallback draft was saved.",
        ...generationWarnings,
      ]
        .join("; ")
        .slice(0, 1200)
    : null;
  const qualityNotes = [
    ...(isOutOfStock ? ["Product stock is confirmed at zero. Review availability before publishing; no substitute was chosen."] : []),
    ...(generated?.quality.notes ?? [
      input.visionFailed
        ? generated
          ? "Media analysis failed; the caption was generated from the available topic and business profile."
          : "Media analysis failed; saved a draft using the topic and business profile."
        : "AI generation failed; saved a draft using the topic and business profile.",
      ...(generationWarning ? [`Generation error: ${generationWarning}`] : []),
    ]),
    ...qualityChecks.notes,
  ].slice(0, 8);

  const post = await db.transaction(async (tx) => {
    const postValues = {
      clientId: input.clientId ?? null,
      campaignId: input.campaignId ?? null,
      contentPlanId: input.contentPlanId ?? null,
      planItemIndex: input.planItemIndex ?? null,
      title: safeTopic,
      contentType: "POST",
      category: generated?.category || input.categoryHint || null,
      caption,
      hashtags,
      platforms: input.platforms ?? [],
      originalMediaUrl: input.originalMediaUrl ?? (input.mediaUrl?.trim() || null),
      ctaText,
      mediaUrl,
      mediaType,
      thumbnailUrl: input.thumbnailUrl ?? null,
      aiAnalysis: removeWhatsAppContactDetails(input.aiAnalysis ?? safeMediaAnalysis),
      websiteLink,
      qualityScore: qualityChecks.score,
      qualityStatus,
      qualityReport: {
        grammar: generated?.quality.grammar ?? "REVIEW",
        brandTone: generated?.quality.brandTone ?? "REVIEW",
        status: qualityStatus,
        score: qualityChecks.score,
        checks: qualityChecks.checks,
        notes: qualityNotes,
        ...(input.hookPatternId && input.preferredHook
          ? { smartHookPatternId: input.hookPatternId, smartHookText: input.preferredHook }
          : {}),
      },
      whatsappCtaUrl: ctaUrl,
      status: "DRAFT" as const,
      updatedAt: new Date(),
    };
    let savedPost: typeof contentPiecesTable.$inferSelect | undefined;
    if (input.replaceDraftId) {
      [savedPost] = await tx
        .update(contentPiecesTable)
        .set(postValues)
        .where(
          and(
            eq(contentPiecesTable.id, input.replaceDraftId),
            eq(contentPiecesTable.userId, input.userId),
            inArray(contentPiecesTable.status, ["DRAFT", "REVIEW"]),
          ),
        )
        .returning();
    } else {
      [savedPost] = await tx
        .insert(contentPiecesTable)
        .values({ ...postValues, userId: input.userId })
        .returning();
    }
    if (!savedPost) throw new Error("Generated post could not be saved.");

    if (!input.replaceDraftId && input.mediaUrl) {
      const cloudAssetId = input.mediaUrl.match(/^\/api\/media-assets\/([0-9a-f-]{36})\/content$/i)?.[1];
      const mediaObjectPath = input.mediaUrl.startsWith("/api/storage/objects/")
        ? input.mediaUrl.slice("/api/storage".length)
        : null;
      if (cloudAssetId || mediaObjectPath) {
        await tx
          .update(mediaAssetsTable)
          .set({
            usedCount: sql`${mediaAssetsTable.usedCount} + 1`,
            lastUsedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(and(
            eq(mediaAssetsTable.userId, input.userId),
            cloudAssetId
              ? eq(mediaAssetsTable.id, cloudAssetId)
              : eq(mediaAssetsTable.objectPath, mediaObjectPath!),
          ));
      }
    }

    await tx.insert(activityLogsTable).values({
      userId: input.userId,
      action: input.replaceDraftId ? "post_regenerated" : "post_generated",
      message: input.replaceDraftId
        ? `The draft for “${input.topic.trim()}” was regenerated.`
        : `A draft post was created for “${input.topic.trim()}”.`,
    });
    return savedPost;
  });

  return { post, generationWarning };
}

export async function generateNextPlanPost(userId: string): Promise<boolean> {
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, userId))
    .limit(1);
  if (!user) return false;

  const [brand] = await db
    .select()
    .from(brandProfilesTable)
    .where(eq(brandProfilesTable.userId, userId))
    .limit(1);
  const [plan] = await db
    .select()
    .from(contentPlansTable)
    .where(eq(contentPlansTable.userId, userId))
    .orderBy(desc(contentPlansTable.createdAt))
    .limit(1);
  if (!plan || !plan.items.length) return false;

  for (let index = 0; index < plan.items.length; index += 1) {
    const item = plan.items[index];
    if (!item) continue;
    const [existingPost] = await db
      .select({ id: contentPiecesTable.id })
      .from(contentPiecesTable)
      .where(
        and(
          eq(contentPiecesTable.userId, userId),
          eq(contentPiecesTable.contentPlanId, plan.id),
          eq(contentPiecesTable.planItemIndex, index),
        ),
      )
      .limit(1);
    if (existingPost) continue;

    const generated = await generatePost({
      userId,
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
      whatsappNumber: user.whatsappNumber,
      website1: user.website1,
      website2: user.website2,
      topic: item.topic,
      platforms: user.platforms,
      categoryHint: item.category,
      contentPlanId: plan.id,
      planItemIndex: index,
    });
    return true;
  }
  return false;
}
