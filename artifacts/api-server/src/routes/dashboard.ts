import { and, count, desc, eq, gte, inArray } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  GetDashboardActivityResponse,
  GetDashboardContentResponse,
  GetDashboardSummaryResponse,
} from "@workspace/api-zod";
import {
  analyticsTable,
  activityLogsTable,
  contentPlansTable,
  contentPiecesTable,
  db,
  subscriptionsTable,
} from "@workspace/db";
import { toPostResponse } from "../lib/content-response";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();

function kampalaMonthStart(now: Date): Date {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Kampala",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  return new Date(Date.UTC(year, month - 1, 1) - 3 * 60 * 60 * 1000);
}

async function countContent(
  userId: string,
  statusFilter: string | string[],
  additionalCondition?: ReturnType<typeof gte>,
): Promise<number> {
  const statuses = Array.isArray(statusFilter) ? statusFilter : [statusFilter];
  const [result] = await db
    .select({ value: count() })
    .from(contentPiecesTable)
    .where(
      and(
        eq(contentPiecesTable.userId, userId),
        inArray(contentPiecesTable.status, statuses as never[]),
        additionalCondition,
      ),
    );
  return result?.value ?? 0;
}

router.get("/dashboard/summary", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const [drafts, needsReview, scheduled, publishedThisMonth, subscription] =
    await Promise.all([
      countContent(authUser.id, "DRAFT"),
      countContent(authUser.id, ["REVIEW"]),
      countContent(authUser.id, ["SCHEDULED"]),
      countContent(
        authUser.id,
        "PUBLISHED",
        gte(contentPiecesTable.publishedAt, kampalaMonthStart(new Date())),
      ),
      db
        .select({ demosUsed: subscriptionsTable.demosUsed })
        .from(subscriptionsTable)
        .where(eq(subscriptionsTable.userId, authUser.id))
        .limit(1),
    ]);

  res.json(
    GetDashboardSummaryResponse.parse({
      drafts,
      needsReview,
      scheduled,
      publishedThisMonth,
      demosUsed: subscription[0]?.demosUsed ?? 0,
      demoLimit: 1,
    }),
  );
});

router.get("/dashboard/activity", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const activity = await db
    .select({
      id: activityLogsTable.id,
      action: activityLogsTable.action,
      message: activityLogsTable.message,
      createdAt: activityLogsTable.createdAt,
    })
    .from(activityLogsTable)
    .where(eq(activityLogsTable.userId, authUser.id))
    .orderBy(activityLogsTable.createdAt)
    .limit(8);

  res.json(GetDashboardActivityResponse.parse(activity.reverse()));
});

router.get("/dashboard/content", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const [plan, posts] = await Promise.all([
    db
      .select()
      .from(contentPlansTable)
      .where(eq(contentPlansTable.userId, authUser.id))
      .orderBy(desc(contentPlansTable.createdAt))
      .limit(1),
    db
      .select()
      .from(contentPiecesTable)
      .where(eq(contentPiecesTable.userId, authUser.id))
      .orderBy(desc(contentPiecesTable.createdAt))
      .limit(12),
  ]);

  const publishedByPost = new Map<string, string[]>();
  if (posts.length > 0) {
    const platformResults = await db
      .select({
        contentPieceId: analyticsTable.contentPieceId,
        platform: analyticsTable.platform,
      })
      .from(analyticsTable)
      .where(
        and(
          eq(analyticsTable.userId, authUser.id),
          inArray(analyticsTable.contentPieceId, posts.map((post) => post.id)),
          inArray(analyticsTable.status, ["PUBLISHED", "PUBLISHED_SIMULATED"]),
        ),
      );
    for (const result of platformResults) {
      if (!result.contentPieceId || !result.platform) continue;
      const existing = publishedByPost.get(result.contentPieceId) ?? [];
      if (!existing.includes(result.platform)) existing.push(result.platform);
      publishedByPost.set(result.contentPieceId, existing);
    }
  }

  res.json(
    GetDashboardContentResponse.parse({
      plan: plan[0] ?? null,
      posts: posts.map((post) => toPostResponse(post, publishedByPost.get(post.id) ?? [])),
    }),
  );
});

export default router;
