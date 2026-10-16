import { and, eq, inArray } from "drizzle-orm";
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
  contentPiecesTable,
  db,
  usersTable,
} from "@workspace/db";
import { toPostResponse } from "../lib/content-response";
import { generatePost } from "../lib/content-generation";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();
const editableStatuses = ["DRAFT", "REVIEW"] as const;

router.post("/posts/generate", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const input = GeneratePostBody.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: "Enter a topic of at least three characters." });
    return;
  }
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, authUser.id))
    .limit(1);
  if (!user) {
    res.status(404).json({ error: "Profile not found." });
    return;
  }
  if (!user.businessName?.trim()) {
    res.status(400).json({ error: "Save your business name before creating a post." });
    return;
  }

  const [brand] = await db
    .select()
    .from(brandProfilesTable)
    .where(eq(brandProfilesTable.userId, authUser.id))
    .limit(1);

  try {
    const result = await generatePost({
      userId: authUser.id,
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
      topic: input.data.topic.trim(),
    });
    if (result.generationWarning) {
      req.log.error(
        { userId: authUser.id, generationError: result.generationWarning },
        "OpenAI generation failed; saved a topic-based draft",
      );
    }
    res.status(201).json(
      GeneratePostResponse.parse({
        ...toPostResponse(result.post),
        generationWarning: result.generationWarning,
      }),
    );
  } catch (error) {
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

  const [post] = await db
    .update(contentPiecesTable)
    .set({
      caption: body.data.caption.trim(),
      status: "DRAFT",
      qualityStatus: "HUMAN_REVIEW",
      qualityReport: {
        ...owner.qualityReport,
        status: "HUMAN_REVIEW",
        grammar: "REVIEW",
        brandTone: "REVIEW",
        notes: [
          ...(Array.isArray(owner.qualityReport.notes)
            ? owner.qualityReport.notes.filter((note): note is string => typeof note === "string")
            : []),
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
      title: contentPiecesTable.title,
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
    res.status(409).json({ error: "Only draft or awaiting-review posts can be approved or rejected." });
    return;
  }
  if (body.data.status === "APPROVED" && owner.qualityStatus === "BLOCKED") {
    res.status(409).json({ error: "This post is blocked by the quality check. Edit it before approval." });
    return;
  }

  const [post] = await db
    .update(contentPiecesTable)
    .set({ status: body.data.status })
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
  await db.insert(activityLogsTable).values({
    userId: authUser.id,
    action: body.data.status === "APPROVED" ? "post_approved" : "post_rejected",
    message:
      body.data.status === "APPROVED"
        ? `“${owner.title}” was approved and will be scheduled automatically.`
        : `“${owner.title}” was rejected.`,
  });
  res.json(UpdatePostStatusResponse.parse(toPostResponse(post)));
});

export default router;
