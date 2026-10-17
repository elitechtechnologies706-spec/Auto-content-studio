import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  activityLogsTable,
  brandProfilesTable,
  contentPiecesTable,
  contentPlansTable,
  db,
  mediaAssetsTable,
  usersTable,
  type BrandBrainDocument,
  type ContentPlanItem,
} from "@workspace/db";
import { generateStructured, type AiResult } from "./ai-provider";
import { logger } from "./logger";
import { appendWhatsAppEndCard } from "./media-processing";
import { evaluatePostQuality } from "./post-quality";
import { removeWhatsAppContactDetails, whatsappEnquiryMessage } from "./whatsapp-copy";

const brandBrainSchema = z.object({
  summary: z.string().min(1).max(500),
  voice: z.string().min(1).max(300),
  audience: z.string().min(1).max(300),
  contentPillars: z.array(z.string().min(1).max(100)).min(3).max(6),
  guardrails: z.array(z.string().min(1).max(200)).max(8),
});

const planItemSchema = z.object({
  day: z.number().int().min(1).max(7),
  category: z.string().min(1).max(60),
  topic: z.string().min(3).max(200),
  objective: z.string().min(1).max(250),
  callToAction: z.string().min(1).max(200),
});

const planSchema = z.object({
  brandBrain: brandBrainSchema,
  plan: z.object({
    title: z.string().min(1).max(120),
    summary: z.string().min(1).max(500),
    items: z.array(planItemSchema).length(7),
  }),
});

const generatedPostSchema = z.object({
  category: z.string().min(1).max(60).nullable().optional(),
  caption: z.string().min(1).max(3000).nullable().optional(),
  hashtags: z.preprocess(
    (value) => Array.isArray(value) ? value : [],
    z.array(z.string().min(1).max(50)).min(8).max(12),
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

export function whatsappUrl(number: string | null, caption?: string | null): string | null {
  const formatted = formatUG(number);
  if (!formatted) return null;
  const url = new URL(`https://wa.me/${formatted}`);
  if (caption?.trim()) url.searchParams.set("text", whatsappEnquiryMessage(caption));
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
}): Promise<AiResult<{ brandBrain: BrandBrainDocument; plan: { id: string; title: string; summary: string; items: ContentPlanItem[]; createdAt: Date } }>> {
  const result = await generateStructured(
    [
      "Create a practical seven-day social content plan for a real small business in Africa.",
      "Use only business facts supplied in the input. Never invent prices, offers, products, certifications, addresses, customer reviews, or performance claims.",
      "If the audience or industry is unknown, state that it is not specified rather than guessing.",
      "Return exactly seven plan items with day numbers 1 through 7, varied categories, realistic topics, objectives, and safe calls to action.",
      "Return valid JSON with brandBrain {summary, voice, audience, contentPillars, guardrails} and plan {title, summary, items}.",
    ].join(" "),
    JSON.stringify(input),
    (value) => planSchema.parse(value),
  );

  if (!result.configured) return result;
  const generated = result.data;
  const savedPlan = await db.transaction(async (tx) => {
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

    const [plan] = await tx
      .insert(contentPlansTable)
      .values({
        userId: input.userId,
        title: generated.plan.title,
        summary: generated.plan.summary,
        items: generated.plan.items,
      })
      .returning();
    await tx.insert(activityLogsTable).values({
      userId: input.userId,
      action: "content_plan_created",
      message: "A new seven-day content plan is ready.",
    });
    return plan;
  });

  if (!savedPlan) throw new Error("Content plan could not be saved.");
  return {
    configured: true,
    data: {
      brandBrain: generated.brandBrain,
      plan: {
        id: savedPlan.id,
        title: savedPlan.title,
        summary: savedPlan.summary,
        items: savedPlan.items,
        createdAt: savedPlan.createdAt,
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
  if (input.visionFailed) {
    generationWarnings.push(input.aiAnalysis || "OpenAI Vision could not analyze the uploaded media.");
  }
  try {
    const generatedResult = await generateStructured(
      [
        `You are ${input.businessName?.trim() || "this business"}'s social media manager.`,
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
        "Return 8 to 12 separate relevant hashtags based on the visible media and set the CTA to Chat on WhatsApp.",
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
      generationWarnings.push("OpenAI is not configured.");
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
  const baseCaption = ensureSalesAction(
    generated?.caption?.trim() ||
      `${businessName} in ${location} - ${fallbackSubject}. Contact us to explore the right option for you.`,
  );
  const captionParts = [baseCaption];
  if (websites.length) captionParts.push(`Website: ${websites.join(" · ")}`);
  const caption = ensureSalesAction(
    removeWhatsAppContactDetails(captionParts.join("\n\n")) || baseCaption,
  );
  const ctaUrl = whatsappUrl(input.whatsappNumber, caption);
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

    if (!input.replaceDraftId && input.mediaUrl?.startsWith("/api/storage/objects/")) {
      const mediaObjectPath = input.mediaUrl.slice("/api/storage".length);
      await tx
        .update(mediaAssetsTable)
        .set({
          usedCount: sql`${mediaAssetsTable.usedCount} + 1`,
          lastUsedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(mediaAssetsTable.userId, input.userId),
            eq(mediaAssetsTable.objectPath, mediaObjectPath),
          ),
        );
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
