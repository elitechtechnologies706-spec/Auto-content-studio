import { and, desc, eq } from "drizzle-orm";
import { z } from "zod/v4";
import {
  activityLogsTable,
  brandProfilesTable,
  contentPiecesTable,
  contentPlansTable,
  db,
  usersTable,
  type BrandBrainDocument,
  type ContentPlanItem,
} from "@workspace/db";
import { generateStructured, type AiResult } from "./ai-provider";
import { logger } from "./logger";
import { evaluatePostQuality } from "./post-quality";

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
    z.array(z.string().min(1).max(50)).max(12),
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

function whatsappUrl(phone: string | null): string | null {
  if (!phone || !/^\+[1-9]\d{7,14}$/.test(phone.trim())) return null;
  const digits = phone.replace(/\D/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(
    "Hello! Can I get more info on this?",
  )}`;
}

function normalizeHashtags(tags: string[]): string[] {
  return [
    ...new Set(
      tags
        .map((tag) => `#${tag.replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, "")}`)
        .filter((tag) => tag.length > 1),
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
  return normalizeHashtags([...tags, ...topicTags, ...FALLBACK_HASHTAGS]).slice(0, 10);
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
  brandBrain: BrandBrainDocument | null;
  brandProfile: {
    industry: string | null;
    tone: string | null;
    audience: string | null;
    businessDescription: string | null;
    locationDetails: string | null;
  } | null;
  businessName: string | null;
  location: string | null;
  whatsappNumber: string | null;
  topic: string;
  mediaUrl?: string | null;
  mediaType?: string | null;
  platforms?: import("@workspace/db").SocialPlatform[];
  categoryHint?: string;
  contentPlanId?: string;
  planItemIndex?: number;
}): Promise<{
  post: typeof contentPiecesTable.$inferSelect;
  generationWarning: string | null;
}> {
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
  };

  let generated: GeneratedPost | null = null;
  let generationWarning: string | null = null;
  try {
    const generatedResult = await generateStructured(
      [
        "Write one clear, natural social caption for a small African business.",
        "Use only supplied business facts and the topic. Do not invent prices, offers, products, certifications, locations, testimonials, or measurable results.",
        hasBrandBrain
          ? "Use the supplied Brand Brain together with the saved profile facts."
          : "The Brand Brain is empty. Use only the saved profile facts and topic; do not infer a brand voice, audience, or other missing facts.",
        "Return 5 to 10 separate, relevant hashtags. Return a short call to action. If a WhatsApp number is supplied, use that exact number and do not invent another.",
        "Review your own output for grammar and fit with the supplied brand voice.",
        "Set quality status to BLOCKED only for a clear policy or factual-risk issue; use HUMAN_REVIEW if grammar or brand fit is uncertain; otherwise READY.",
        "In quality, grammar and brandTone must each be exactly PASS or REVIEW. notes must be an array of short strings.",
        "Return valid JSON with category, caption, hashtags, cta, and quality {grammar, brandTone, status, notes}.",
      ].join(" "),
      JSON.stringify({
        ...(hasBrandBrain ? { brandBrain: input.brandBrain } : {}),
        profile: profileFacts,
        topic: input.topic,
        categoryHint: input.categoryHint ?? null,
        whatsappNumber: input.whatsappNumber,
        whatsappAvailable: Boolean(input.whatsappNumber),
      }),
      (value) => generatedPostSchema.parse(value),
    );

    if (generatedResult.configured) {
      generated = generatedResult.data;
    } else {
      generationWarning = "OpenAI is not configured.";
      logger.warn({ topic: input.topic }, "AI provider is not configured; saving a topic-based draft.");
    }
  } catch (error) {
    logger.error({ err: error, topic: input.topic }, "AI generation failed; saving a topic-based draft.");
    generationWarning =
      error instanceof z.ZodError
        ? error.issues
            .map((issue) => `${issue.path.join(".") || "response"}: ${issue.message}`)
            .join("; ")
            .slice(0, 1200)
        : (error instanceof Error ? error.message : String(error)).slice(0, 1200);
  }

  const hashtags = hashtagsForTopic(generated?.hashtags ?? [], input.topic);
  const ctaUrl = whatsappUrl(input.whatsappNumber);
  const generatedCta = generated?.cta?.trim();
  const phone = input.whatsappNumber?.trim();
  const ctaText = phone
    ? generatedCta?.includes(phone)
      ? generatedCta
      : `WhatsApp us on ${phone} about ${input.topic.trim()}.`
    : generatedCta || `DM us for more information about ${input.topic.trim()}.`;
  const mediaUrl = input.mediaUrl?.trim() || topicPlaceholder(input.topic);
  const mediaType = input.mediaType?.trim() || "image/svg+xml";
  const baseCaption = generated?.caption?.trim() || input.topic.trim();
  const caption = ctaUrl
    ? `${baseCaption}\n\nChat with us on WhatsApp: ${ctaUrl}`
    : baseCaption;
  const qualityChecks = evaluatePostQuality(
    caption,
    hashtags,
    generated?.quality.brandTone ?? "REVIEW",
  );
  const qualityStatus =
    !generated
      ? "HUMAN_REVIEW"
      : generated.quality.status === "BLOCKED"
        ? "BLOCKED"
        : !generated.caption?.trim() ||
            generated.quality.status === "HUMAN_REVIEW" ||
            generated.quality.grammar === "REVIEW" ||
            qualityChecks.notes.length > 0
          ? "HUMAN_REVIEW"
          : "READY";
  const qualityNotes = [
    ...(generated?.quality.notes ?? [
      "AI generation failed; the requested topic was saved as the caption placeholder.",
      `Generation error: ${generationWarning ?? "OpenAI is not configured."}`,
    ]),
    ...qualityChecks.notes,
  ].slice(0, 8);

  const post = await db.transaction(async (tx) => {
    const [savedPost] = await tx
      .insert(contentPiecesTable)
      .values({
        userId: input.userId,
        contentPlanId: input.contentPlanId ?? null,
        planItemIndex: input.planItemIndex ?? null,
        title: input.topic.trim(),
        contentType: "POST",
        category: generated?.category || input.categoryHint || null,
        caption,
        hashtags,
        platforms: input.platforms ?? [],
        ctaText,
        mediaUrl,
        mediaType,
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
        status: "DRAFT",
      })
      .returning();
    if (!savedPost) throw new Error("Generated post could not be saved.");

    await tx.insert(activityLogsTable).values({
      userId: input.userId,
      action: "post_generated",
      message: `A draft post was created for “${input.topic.trim()}”.`,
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
      location: user.location,
      whatsappNumber: user.whatsappNumber,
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
