import { and, desc, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { z } from "zod/v4";
import {
  CreateRepurposedDraftParams,
  CreateRepurposedDraftResponse,
  GenerateFlowPromptsBody,
  GenerateFlowPromptsResponse,
  GenerateIdeasBody,
  GenerateIdeasResponse,
  ListFlowPromptsResponse,
  ListIdeasResponse,
  RepurposePostParams,
  RepurposePostResponse,
  RewritePostForViralityParams,
  RewritePostForViralityResponse,
  RunAudienceTestParams,
  RunAudienceTestResponse,
  ScorePostViralityParams,
  ScorePostViralityResponse,
  UseIdeaParams,
  UseIdeaResponse,
} from "@workspace/api-zod";
import {
  audienceTestsTable,
  brandProfilesTable,
  clientsTable,
  contentPiecesTable,
  contentVariantsTable,
  db,
  flowPromptsTable,
  ideasTable,
  usersTable,
  type BrandBrainDocument,
  type SocialPlatform,
} from "@workspace/db";
import { generateStructured } from "../lib/ai-provider";
import { requireAuthenticatedUser } from "../lib/supabase-auth";
import { toPostResponse } from "../lib/content-response";

const router: IRouter = Router();
const scoreSchema = z.object({
  hookScore: z.number().int().min(0).max(100),
  retentionScore: z.number().int().min(0).max(100),
  ctaScore: z.number().int().min(0).max(100),
  trendMatchScore: z.number().int().min(0).max(100),
  notes: z.array(z.string().min(1).max(240)).min(1).max(5),
});
const rewriteSchema = z.object({
  caption: z.string().trim().min(12).max(3000),
  hashtags: z.array(z.string().trim().min(2).max(50)).min(5).max(10),
});
const simulatedFeedbackSchema = z.object({
  score: z.number().int().min(0).max(100),
  topComments: z.array(z.string().trim().min(2).max(240)).length(3),
  winningHook: z.string().trim().min(2).max(240),
  recommendation: z.string().trim().min(2).max(500),
});
const ideasSchema = z.object({
  ideas: z.array(z.object({
    topic: z.string().trim().min(3).max(180),
    hook: z.string().trim().min(5).max(180),
    captionIdea: z.string().trim().min(12).max(600),
    flowPrompt: z.string().trim().min(20).max(900),
    viralScoreEstimate: z.number().int().min(0).max(100),
  })).length(30),
});
const flowVersionsSchema = z.object({
  versions: z.array(z.object({
    enhancedPrompt: z.string().trim().min(30).max(1800),
  })).length(3),
});
const repurposeSchema = z.object({
  variants: z.array(z.object({
    format: z.string().trim().min(2).max(100),
    platform: z.string().trim().min(2).max(40),
    caption: z.string().trim().min(8).max(2500),
    hashtags: z.array(z.string().trim().min(2).max(50)).max(10),
  })).length(12),
});

const repurposeFormats = [
  ["TikTok short video", "tiktok"],
  ["Instagram Reel", "instagram"],
  ["YouTube Short", "youtube"],
  ["X post", "x"],
  ["LinkedIn post", "linkedin"],
  ["Email newsletter", "email"],
  ["WhatsApp message", "whatsapp"],
  ["WhatsApp Status", "whatsapp_status"],
  ["Blog introduction", "blog"],
  ["Thumbnail hook", "thumbnail"],
  ["Ad headline", "ad"],
  ["Flow video sequel prompt", "google_flow"],
] as const;
const socialPlatforms = new Set<SocialPlatform>(["instagram", "facebook", "tiktok", "linkedin", "x"]);

function scoreParts(parts: z.infer<typeof scoreSchema>) {
  const score = Math.round(
    parts.hookScore * 0.3 +
    parts.retentionScore * 0.3 +
    parts.ctaScore * 0.2 +
    parts.trendMatchScore * 0.2,
  );
  return {
    score,
    verdict: score < 60 ? "WEAK" as const : score < 85 ? "PROMISING" as const : "STRONG" as const,
    ...parts,
    estimateNote: "AI estimate only. It is not a prediction of actual views, reach, or sales, and no live trend feed was used.",
  };
}

function ideaResponse(idea: typeof ideasTable.$inferSelect) {
  return {
    id: idea.id,
    niche: idea.niche,
    country: idea.country,
    topic: idea.topic,
    hook: idea.hook,
    captionIdea: idea.captionIdea,
    flowPrompt: idea.flowPrompt,
    viralScoreEstimate: idea.viralScoreEstimate,
    status: idea.status as "NEW" | "USED" | "DISMISSED",
    usedAt: idea.usedAt,
    createdAt: idea.createdAt,
  };
}

function flowPromptResponse(prompt: typeof flowPromptsTable.$inferSelect) {
  return {
    id: prompt.id,
    originalPrompt: prompt.originalPrompt,
    enhancedPrompt: prompt.enhancedPrompt,
    style: prompt.style as "cinematic" | "anime" | "realistic" | "comedy" | "product_ad",
    createdAt: prompt.createdAt,
  };
}

function variantResponse(variant: typeof contentVariantsTable.$inferSelect) {
  return {
    id: variant.id,
    format: variant.format || "Repurposed post",
    platform: variant.platform || "instagram",
    caption: variant.caption,
    hashtags: variant.hashtags,
    imageUrl: variant.imageUrl,
    createdAt: variant.createdAt,
  };
}

async function getBrandContext(userId: string, post: typeof contentPiecesTable.$inferSelect) {
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId)).limit(1);
  let brandBrain: BrandBrainDocument | null = null;
  let businessName = user?.businessName || "the business";
  let niche = "small business";
  let verifiedServices: string[] = [];

  if (post.clientId) {
    const [client] = await db.select().from(clientsTable)
      .where(and(eq(clientsTable.id, post.clientId), eq(clientsTable.userId, userId)))
      .limit(1);
    if (client) {
      businessName = client.name;
      niche = client.niche || niche;
      verifiedServices = client.services;
      brandBrain = client.brandBrain;
    }
  }
  if (!brandBrain) {
    const [profile] = await db.select().from(brandProfilesTable)
      .where(eq(brandProfilesTable.userId, userId))
      .limit(1);
    if (profile) {
      niche = profile.industry || niche;
      brandBrain = profile.brandBrain;
      verifiedServices = [profile.businessDescription || ""].filter(Boolean);
    }
  }

  return {
    businessName,
    niche,
    location: user?.location || "",
    verifiedServices,
    brandBrain: brandBrain || {
      summary: "",
      voice: "Warm, direct, helpful, and sales-focused",
      audience: "",
      contentPillars: [],
      guardrails: ["Do not invent prices, offers, availability, reviews, or business claims."],
    },
  };
}

async function findOwnedPost(userId: string, postId: string) {
  const [post] = await db.select().from(contentPiecesTable)
    .where(and(eq(contentPiecesTable.id, postId), eq(contentPiecesTable.userId, userId)))
    .limit(1);
  return post;
}

async function scorePostCaption(
  userId: string,
  post: typeof contentPiecesTable.$inferSelect,
  caption = post.caption || "",
) {
  const brand = await getBrandContext(userId, post);
  const result = await generateStructured(
    [
      "Evaluate a sales-oriented social post for a small business.",
      "Score hook, retention, call-to-action clarity, and local-market topic fit from 0 to 100.",
      "Do not claim that the post is currently trending or that it will get a specific reach or sales result.",
      "Use only supplied business facts. Do not penalize a post for omitting unprovided prices or offers.",
      "Return JSON with hookScore, retentionScore, ctaScore, trendMatchScore, and 1 to 5 concise notes.",
    ].join(" "),
    JSON.stringify({
      caption,
      hashtags: post.hashtags,
      cta: post.ctaText,
      topic: post.title,
      market: `${brand.niche}${brand.location ? ` in ${brand.location}` : ""}`,
      brandVoice: brand.brandBrain.voice,
      verifiedServices: brand.verifiedServices,
    }),
    (value) => scoreSchema.parse(value),
  );
  return result.configured ? scoreParts(result.data) : null;
}

router.get("/ideas", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const ideas = await db.select().from(ideasTable)
    .where(eq(ideasTable.userId, authUser.id))
    .orderBy(desc(ideasTable.createdAt))
    .limit(90);
  res.json(ListIdeasResponse.parse({ ideas: ideas.map(ideaResponse) }));
});

router.post("/ideas", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const input = GenerateIdeasBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: "Enter a niche and country to generate ideas." });
    return;
  }
  const [profile] = await db.select().from(brandProfilesTable)
    .where(eq(brandProfilesTable.userId, authUser.id))
    .limit(1);
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, authUser.id)).limit(1);
  const result = await generateStructured(
    [
      "You are a practical content strategist for small businesses and creators.",
      "Generate exactly 30 distinct, usable social post ideas for the supplied niche and country.",
      "Each idea must include topic, hook, captionIdea, flowPrompt, and viralScoreEstimate from 0 to 100.",
      "The score is a creative heuristic only, not a view, reach, trend, or sales prediction.",
      "Do not invent prices, discounts, stock counts, testimonials, certifications, locations, or business facts.",
      "Use local context respectfully, but do not claim any idea is a live or verified trend.",
      "Make caption ideas sales-oriented with a truthful inquiry or purchase invitation.",
      "Make each Flow prompt describe a short, visually clear video scene without text that asserts unverified facts.",
    ].join(" "),
    JSON.stringify({
      niche: input.data.niche,
      country: input.data.country,
      businessName: user?.businessName || "",
      location: user?.location || "",
      brandTone: profile?.brandBrain.voice || profile?.tone || "Warm, clear, and direct",
      brandSummary: profile?.brandBrain.summary || profile?.businessDescription || "",
    }),
    (value) => ideasSchema.parse(value),
  );
  if (!result.configured) {
    res.status(503).json({ error: "Gemini or Groq is not configured. No ideas were generated." });
    return;
  }
  const inserted = await db.insert(ideasTable).values(result.data.ideas.map((idea) => ({
    userId: authUser.id,
    niche: input.data.niche,
    country: input.data.country,
    ...idea,
  }))).returning();
  res.status(201).json(GenerateIdeasResponse.parse({ ideas: inserted.map(ideaResponse) }));
});

router.post("/ideas/:id/use", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const params = UseIdeaParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Idea id is invalid." });
    return;
  }
  const [idea] = await db.update(ideasTable)
    .set({ status: "USED", usedAt: new Date() })
    .where(and(eq(ideasTable.id, params.data.id), eq(ideasTable.userId, authUser.id)))
    .returning();
  if (!idea) {
    res.status(404).json({ error: "Idea not found." });
    return;
  }
  res.json(UseIdeaResponse.parse(ideaResponse(idea)));
});

router.post("/posts/:id/viral-score", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const params = ScorePostViralityParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Post id is invalid." });
    return;
  }
  const post = await findOwnedPost(authUser.id, params.data.id);
  if (!post) {
    res.status(404).json({ error: "Post not found." });
    return;
  }
  const score = await scorePostCaption(authUser.id, post);
  if (!score) {
    res.status(503).json({ error: "Gemini or Groq is not configured. No score was saved." });
    return;
  }
  const factors = {
    hookScore: score.hookScore,
    retentionScore: score.retentionScore,
    ctaScore: score.ctaScore,
    trendMatchScore: score.trendMatchScore,
    verdict: score.verdict,
    notes: score.notes,
    estimateNote: score.estimateNote,
  };
  await db.update(contentPiecesTable)
    .set({ viralScore: score.score, viralScoreFactors: factors })
    .where(and(eq(contentPiecesTable.id, post.id), eq(contentPiecesTable.userId, authUser.id)));
  res.json(ScorePostViralityResponse.parse({ postId: post.id, ...score }));
});

router.post("/posts/:id/viral-rewrite", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const params = RewritePostForViralityParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Post id is invalid." });
    return;
  }
  const post = await findOwnedPost(authUser.id, params.data.id);
  if (!post) {
    res.status(404).json({ error: "Post not found." });
    return;
  }
  if (!["DRAFT", "REVIEW", "AWAITING_APPROVAL"].includes(post.status)) {
    res.status(409).json({ error: "Only drafts can be rewritten." });
    return;
  }
  const brand = await getBrandContext(authUser.id, post);
  const rewritten = await generateStructured(
    [
      "Rewrite this social caption to improve its opening hook, watch-through motivation, and call to action.",
      "Aim for an AI-estimated score of at least 85, but never claim or guarantee that score or any reach outcome.",
      "Keep the supplied brand voice and all verified facts. Do not invent prices, offers, stock, testimonials, credentials, or results.",
      "Keep it sales-oriented and end with a clear, truthful way to inquire or buy.",
      "Return JSON with caption and 5 to 10 hashtags.",
    ].join(" "),
    JSON.stringify({
      businessName: brand.businessName,
      niche: brand.niche,
      location: brand.location,
      services: brand.verifiedServices,
      brandBrain: brand.brandBrain,
      originalCaption: post.caption,
      hashtags: post.hashtags,
      topic: post.title,
    }),
    (value) => rewriteSchema.parse(value),
  );
  if (!rewritten.configured) {
    res.status(503).json({ error: "Gemini or Groq is not configured. The existing draft was left unchanged." });
    return;
  }
  const score = await scorePostCaption(authUser.id, post, rewritten.data.caption);
  if (!score) {
    res.status(503).json({ error: "The rewritten caption was not saved because the score could not be verified." });
    return;
  }
  const factors = {
    hookScore: score.hookScore,
    retentionScore: score.retentionScore,
    ctaScore: score.ctaScore,
    trendMatchScore: score.trendMatchScore,
    verdict: score.verdict,
    notes: score.notes,
    estimateNote: score.estimateNote,
  };
  const [updated] = await db.update(contentPiecesTable)
    .set({ caption: rewritten.data.caption, hashtags: rewritten.data.hashtags, viralScore: score.score, viralScoreFactors: factors })
    .where(and(eq(contentPiecesTable.id, post.id), eq(contentPiecesTable.userId, authUser.id)))
    .returning();
  if (!updated) {
    res.status(404).json({ error: "Post could not be updated." });
    return;
  }
  res.json(RewritePostForViralityResponse.parse({
    post: toPostResponse(updated),
    score: { postId: post.id, ...score },
    targetScore: 85,
    achievedTarget: score.score >= 85,
  }));
});

router.post("/posts/:id/audience-test", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const params = RunAudienceTestParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Post id is invalid." });
    return;
  }
  const post = await findOwnedPost(authUser.id, params.data.id);
  if (!post) {
    res.status(404).json({ error: "Post not found." });
    return;
  }
  const brand = await getBrandContext(authUser.id, post);
  const result = await generateStructured(
    [
      "Run a hypothetical creative feedback exercise for a social post.",
      "This is a simulation, not real audience research, platform analytics, or a survey.",
      "Represent exactly 100 hypothetical viewers and return a balanced response, not guaranteed performance.",
      "Return JSON with score (0-100), exactly 3 short plausible comments, a winningHook, and a practical recommendation.",
      "Do not invent claims or prices in comments; make clear recommendations about improving the post.",
    ].join(" "),
    JSON.stringify({
      caption: post.caption,
      hashtags: post.hashtags,
      topic: post.title,
      cta: post.ctaText,
      brandVoice: brand.brandBrain.voice,
      audience: brand.brandBrain.audience,
      niche: brand.niche,
      country: brand.location,
    }),
    (value) => simulatedFeedbackSchema.parse(value),
  );
  if (!result.configured) {
    res.status(503).json({ error: "Gemini or Groq is not configured. No audience simulation was saved." });
    return;
  }
  const [saved] = await db.insert(audienceTestsTable).values({
    userId: authUser.id,
    contentPieceId: post.id,
    simulatedViewers: 100,
    ...result.data,
  }).returning();
  res.json(RunAudienceTestResponse.parse({
    id: saved.id,
    postId: saved.contentPieceId,
    simulated: true,
    simulatedViewers: saved.simulatedViewers,
    score: saved.score,
    topComments: saved.topComments,
    winningHook: saved.winningHook,
    recommendation: saved.recommendation,
    createdAt: saved.createdAt,
  }));
});

router.post("/posts/:id/repurpose", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const params = RepurposePostParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Post id is invalid." });
    return;
  }
  const post = await findOwnedPost(authUser.id, params.data.id);
  if (!post) {
    res.status(404).json({ error: "Post not found." });
    return;
  }
  const brand = await getBrandContext(authUser.id, post);
  const result = await generateStructured(
    [
      "Repurpose the supplied social post into exactly twelve distinct channel-ready content versions.",
      "Use the exact format/platform pairs provided. Keep factual claims and sales intent grounded in the source post.",
      "Do not invent prices, discounts, availability, reviews, or proof. Do not include personal phone numbers.",
      "Use a natural channel-appropriate length and 0 to 10 relevant hashtags.",
      "Return JSON with variants, each containing format, platform, caption, and hashtags.",
    ].join(" "),
    JSON.stringify({
      source: {
        title: post.title,
        caption: post.caption,
        hashtags: post.hashtags,
        callToAction: post.ctaText,
      },
      brandVoice: brand.brandBrain.voice,
      businessName: brand.businessName,
      niche: brand.niche,
      verifiedServices: brand.verifiedServices,
      formats: repurposeFormats.map(([format, platform]) => ({ format, platform })),
    }),
    (value) => repurposeSchema.parse(value),
  );
  if (!result.configured) {
    res.status(503).json({ error: "Gemini or Groq is not configured. No repurposed versions were saved." });
    return;
  }
  const variants = await db.insert(contentVariantsTable).values(result.data.variants.map((variant, index) => ({
    userId: authUser.id,
    contentPieceId: post.id,
    variantNumber: index + 1,
    caption: variant.caption,
    format: repurposeFormats[index][0],
    platform: repurposeFormats[index][1],
    hashtags: variant.hashtags,
    imageUrl: post.thumbnailUrl || post.mediaUrl,
    qualityStatus: "HUMAN_REVIEW" as const,
  }))).returning();
  res.json(RepurposePostResponse.parse({ variants: variants.map(variantResponse) }));
});

router.post("/content-variants/:variantId/draft", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const params = CreateRepurposedDraftParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Variant id is invalid." });
    return;
  }
  const [variant] = await db.select().from(contentVariantsTable)
    .where(and(eq(contentVariantsTable.id, params.data.variantId), eq(contentVariantsTable.userId, authUser.id)))
    .limit(1);
  if (!variant) {
    res.status(404).json({ error: "Repurposed version not found." });
    return;
  }
  const [source] = await db.select().from(contentPiecesTable)
    .where(and(eq(contentPiecesTable.id, variant.contentPieceId), eq(contentPiecesTable.userId, authUser.id)))
    .limit(1);
  if (!source) {
    res.status(404).json({ error: "Source post not found." });
    return;
  }
  const platform = variant.platform as SocialPlatform;
  const platforms = socialPlatforms.has(platform) ? [platform] : source.platforms;
  const [draft] = await db.insert(contentPiecesTable).values({
    userId: authUser.id,
    clientId: source.clientId,
    campaignId: source.campaignId,
    title: `${variant.format || "Repurposed post"}: ${source.title}`.slice(0, 250),
    contentType: source.contentType,
    category: variant.format,
    caption: variant.caption,
    hashtags: variant.hashtags,
    platforms,
    socialAccountIds: [],
    qualityReport: { sourcePostId: source.id, variantId: variant.id, note: "Repurposed version saved as a draft for human review." },
    mediaAssetIds: source.mediaAssetIds,
    mediaUrl: source.mediaUrl,
    originalMediaUrl: source.originalMediaUrl,
    mediaType: source.mediaType,
    thumbnailUrl: source.thumbnailUrl,
    aiAnalysis: source.aiAnalysis,
    websiteLink: source.websiteLink,
    videoUrl: source.videoUrl,
    status: "DRAFT",
    qualityStatus: "HUMAN_REVIEW",
    whatsappCtaUrl: source.whatsappCtaUrl,
    ctaText: source.ctaText,
  }).returning();
  res.status(201).json(CreateRepurposedDraftResponse.parse(toPostResponse(draft)));
});

router.get("/flow/prompts", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const prompts = await db.select().from(flowPromptsTable)
    .where(eq(flowPromptsTable.userId, authUser.id))
    .orderBy(desc(flowPromptsTable.createdAt))
    .limit(60);
  res.json(ListFlowPromptsResponse.parse({ prompts: prompts.map(flowPromptResponse) }));
});

router.post("/flow/prompts/generate", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const input = GenerateFlowPromptsBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: "Describe the scene in at least four characters." });
    return;
  }
  const result = await generateStructured(
    [
      "Turn the user's scene into exactly three distinct prompts for a manually operated video generator.",
      "This app only prepares prompts; it does not call Veo or generate a video.",
      "Each prompt must describe an 8-second scene, camera movement, lighting, lens feel, ambient sound, subject action, and a clean ending.",
      "Respect the chosen style. Do not add brand logos, readable text, people, or claims unless requested.",
      "Keep all versions safe, factual, and ready to paste into Google Flow.",
      "Return JSON with versions: an array of exactly three objects each having enhancedPrompt.",
    ].join(" "),
    JSON.stringify(input.data),
    (value) => flowVersionsSchema.parse(value),
  );
  if (!result.configured) {
    res.status(503).json({ error: "Gemini or Groq is not configured. No prompts were saved." });
    return;
  }
  const saved = await db.insert(flowPromptsTable).values(result.data.versions.map((version) => ({
    userId: authUser.id,
    originalPrompt: input.data.originalPrompt,
    enhancedPrompt: version.enhancedPrompt,
    style: input.data.style,
  }))).returning();
  res.json(GenerateFlowPromptsResponse.parse({ prompts: saved.map(flowPromptResponse) }));
});

export default router;
