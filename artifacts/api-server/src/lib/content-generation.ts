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
  category: z.string().min(1).max(60),
  caption: z.string().min(1).max(3000),
  hashtags: z.array(z.string().min(1).max(50)).max(12),
  quality: z.object({
    grammar: z.enum(["PASS", "REVIEW"]),
    brandTone: z.enum(["PASS", "REVIEW"]),
    status: z.enum(["READY", "HUMAN_REVIEW", "BLOCKED"]),
    notes: z.array(z.string().max(240)).max(8),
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
        "Return separate hashtags. Review your own output for grammar and fit with the supplied brand voice.",
        "Set quality status to BLOCKED only for a clear policy or factual-risk issue; use HUMAN_REVIEW if grammar or brand fit is uncertain; otherwise READY.",
        "In quality, grammar and brandTone must each be exactly PASS or REVIEW. notes must be an array of short strings.",
        "Return valid JSON with category, caption, hashtags, and quality {grammar, brandTone, status, notes}.",
      ].join(" "),
      JSON.stringify({
        ...(hasBrandBrain ? { brandBrain: input.brandBrain } : {}),
        profile: profileFacts,
        topic: input.topic,
        categoryHint: input.categoryHint ?? null,
        whatsappAvailable: Boolean(input.whatsappNumber),
      }),
      (value) => generatedPostSchema.parse(value),
    );

    if (generatedResult.configured) {
      generated = generatedResult.data;
    } else {
      generationWarning = "OpenAI is not configured.";
      console.error("[generatePost] OpenAI is not configured; saving a topic-based draft.");
    }
  } catch (error) {
    console.error("[generatePost] OpenAI generation failed; saving a topic-based draft.", error);
    generationWarning =
      error instanceof z.ZodError
        ? error.issues
            .map((issue) => `${issue.path.join(".") || "response"}: ${issue.message}`)
            .join("; ")
            .slice(0, 1200)
        : (error instanceof Error ? error.message : String(error)).slice(0, 1200);
  }

  const hashtags = normalizeHashtags(generated?.hashtags ?? []);
  const ctaUrl = whatsappUrl(input.whatsappNumber);
  const baseCaption = generated?.caption.trim() || input.topic.trim();
  const caption = ctaUrl
    ? `${baseCaption}\n\nChat with us on WhatsApp: ${ctaUrl}`
    : baseCaption;
  const qualityStatus =
    !generated
      ? "HUMAN_REVIEW"
      : generated.quality.status === "BLOCKED"
        ? "BLOCKED"
        : generated.quality.status === "HUMAN_REVIEW" ||
            generated.quality.grammar === "REVIEW" ||
            generated.quality.brandTone === "REVIEW"
          ? "HUMAN_REVIEW"
          : "READY";
  const qualityNotes = generated?.quality.notes ?? [
    "AI generation failed; the requested topic was saved as the caption placeholder.",
    `Generation error: ${generationWarning ?? "OpenAI is not configured."}`,
  ];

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
        qualityStatus,
        qualityReport: {
          grammar: generated?.quality.grammar ?? "REVIEW",
          brandTone: generated?.quality.brandTone ?? "REVIEW",
          status: qualityStatus,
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
      categoryHint: item.category,
      contentPlanId: plan.id,
      planItemIndex: index,
    });
    return true;
  }
  return false;
}
