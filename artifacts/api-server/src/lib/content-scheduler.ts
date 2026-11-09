import { and, asc, desc, eq, lte } from "drizzle-orm";
import {
  activityLogsTable,
  analyticsTable,
  contentPiecesTable,
  db,
  publishJobsTable,
  scheduledPostsTable,
  socialAccountsTable,
  usersTable,
  type ContentPiece,
  type SocialPlatform,
} from "@workspace/db";
import { generateNextPlanPost } from "./content-generation";
import { logger } from "./logger";
import { publishToPlatform } from "./platform-publisher";
import { selectPostPlatforms } from "./platforms";
import { selectPublishAccounts } from "./social-account-selection";
import { removeWhatsAppContactDetails } from "./whatsapp-copy";
import { fetchPlatformInsights } from "./platform-insights";
import { accountWithUsableToken, refreshInstagramAccountsExpiringSoon } from "./social-account-tokens";

const KAMPALA_TIME_ZONE = "Africa/Kampala";
const DAILY_SLOTS = [[7, 0], [12, 30], [19, 0]] as const;
const TICK_MS = 5 * 60_000;
const STALE_PUBLISH_ATTEMPT_MS = 15 * 60_000;

function kampalaDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: KAMPALA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

export function nextKampalaSlot(after: Date): Date {
  const start = kampalaDateParts(after);
  for (let dayOffset = 0; dayOffset < 370; dayOffset += 1) {
    const day = new Date(Date.UTC(start.year, start.month - 1, start.day + dayOffset));
    const year = day.getUTCFullYear();
    const month = day.getUTCMonth();
    const date = day.getUTCDate();
    for (const [hour, minute] of DAILY_SLOTS) {
      // Kampala stays on EAT (UTC+3); convert the local wall-clock slot to UTC.
      const candidate = new Date(Date.UTC(year, month, date, hour - 3, minute, 0, 0));
      if (candidate.getTime() > after.getTime()) return candidate;
    }
  }
  throw new Error("No Kampala scheduling slot was found.");
}

async function nextAvailableSlot(userId: string, after: Date): Promise<Date> {
  let cursor = after;
  for (let attempt = 0; attempt < 370 * DAILY_SLOTS.length; attempt += 1) {
    const candidate = nextKampalaSlot(cursor);
    const [existing] = await db
      .select({ id: contentPiecesTable.id })
      .from(contentPiecesTable)
      .where(
        and(
          eq(contentPiecesTable.userId, userId),
          eq(contentPiecesTable.status, "SCHEDULED"),
          eq(contentPiecesTable.scheduledAt, candidate),
        ),
      )
      .limit(1);
    if (!existing) return candidate;
    cursor = candidate;
  }
  throw new Error(`No open scheduling slot is available for user ${userId}.`);
}

export async function scheduleApprovedPost(
  postId: string,
  userId: string,
): Promise<ContentPiece | null> {
  const [current] = await db
    .select()
    .from(contentPiecesTable)
    .where(and(eq(contentPiecesTable.id, postId), eq(contentPiecesTable.userId, userId)))
    .limit(1);
  if (!current) return null;
  if (current.status === "SCHEDULED") return current;
  if (current.status !== "APPROVED") return null;

  const scheduledAt = await nextAvailableSlot(userId, new Date());
  return db.transaction(async (tx) => {
    const [scheduled] = await tx
      .update(contentPiecesTable)
      .set({ status: "SCHEDULED", scheduledAt })
      .where(
        and(
          eq(contentPiecesTable.id, postId),
          eq(contentPiecesTable.userId, userId),
          eq(contentPiecesTable.status, "APPROVED"),
        ),
      )
      .returning();
    if (!scheduled) return null;

    await tx.insert(publishJobsTable).values({
      userId,
      contentPieceId: postId,
      status: "queued",
      scheduledAt,
    });
    const scheduledRows = selectPostPlatforms(scheduled.platforms, []).map((platform) => ({
        userId,
        contentPieceId: scheduled.id,
        caption: scheduled.caption ?? "",
        hashtags: scheduled.hashtags ?? [],
        mediaUrl: scheduled.mediaUrl,
        platform,
        scheduledAt,
        status: "scheduled",
      }));
    if (scheduledRows.length) await tx.insert(scheduledPostsTable).values(scheduledRows).onConflictDoUpdate({
      target: [
        scheduledPostsTable.userId,
        scheduledPostsTable.contentPieceId,
        scheduledPostsTable.platform,
      ],
      set: {
        caption: scheduled.caption ?? "",
        hashtags: scheduled.hashtags ?? [],
        mediaUrl: scheduled.mediaUrl,
        scheduledAt,
        status: "scheduled",
        updatedAt: new Date(),
      },
    });
    await tx.insert(activityLogsTable).values({
      userId,
      action: "post_scheduled",
      message: `“${scheduled.title}” is scheduled for ${scheduledAt.toISOString()}.`,
    });
    return scheduled;
  });
}

export async function schedulePostAt(
  postId: string,
  userId: string,
  scheduledAt: Date,
): Promise<ContentPiece | null> {
  const now = new Date();
  if (!Number.isFinite(scheduledAt.getTime()) || scheduledAt <= now) {
    throw new Error("Choose a future date and time.");
  }
  if (scheduledAt.getTime() > now.getTime() + 366 * 24 * 60 * 60_000) {
    throw new Error("Posts can be scheduled up to one year ahead.");
  }
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(contentPiecesTable)
      .where(and(eq(contentPiecesTable.id, postId), eq(contentPiecesTable.userId, userId)))
      .for("update")
      .limit(1);
    if (!current) return null;
    if (["PUBLISHED", "REJECTED", "FAILED"].includes(current.status)) {
      throw new Error("Only a draft or approved post can be scheduled.");
    }
    if (current.qualityStatus === "BLOCKED") {
      throw new Error("This post is blocked by the quality check. Edit it before scheduling.");
    }
    const [processing] = await tx.select({ id: publishJobsTable.id })
      .from(publishJobsTable)
      .where(and(
        eq(publishJobsTable.userId, userId),
        eq(publishJobsTable.contentPieceId, postId),
        eq(publishJobsTable.status, "processing"),
      ))
      .limit(1);
    if (processing) throw new Error("This post is already being published.");

    await tx.update(publishJobsTable)
      .set({
        status: "cancelled",
        errorMessage: "Rescheduled by the account owner.",
        updatedAt: now,
      })
      .where(and(
        eq(publishJobsTable.userId, userId),
        eq(publishJobsTable.contentPieceId, postId),
        eq(publishJobsTable.status, "queued"),
      ));

    const [scheduled] = await tx.update(contentPiecesTable)
      .set({ status: "SCHEDULED", scheduledAt, updatedAt: now })
      .where(and(eq(contentPiecesTable.id, postId), eq(contentPiecesTable.userId, userId)))
      .returning();
    if (!scheduled) return null;
    await tx.insert(publishJobsTable).values({
      userId,
      contentPieceId: postId,
      status: "queued",
      scheduledAt,
    });
    const scheduledRows = selectPostPlatforms(scheduled.platforms, []).map((platform) => ({
        userId,
        contentPieceId: scheduled.id,
        caption: scheduled.caption ?? "",
        hashtags: scheduled.hashtags ?? [],
        mediaUrl: scheduled.mediaUrl,
        platform,
        scheduledAt,
        status: "scheduled",
      }));
    if (scheduledRows.length) await tx.insert(scheduledPostsTable).values(scheduledRows).onConflictDoUpdate({
      target: [
        scheduledPostsTable.userId,
        scheduledPostsTable.contentPieceId,
        scheduledPostsTable.platform,
      ],
      set: {
        caption: scheduled.caption ?? "",
        hashtags: scheduled.hashtags ?? [],
        mediaUrl: scheduled.mediaUrl,
        scheduledAt,
        status: "scheduled",
        updatedAt: new Date(),
      },
    });
    await tx.insert(activityLogsTable).values({
      userId,
      action: "post_scheduled",
      message: `“${scheduled.title}” was scheduled for ${scheduledAt.toISOString()}.`,
    });
    return scheduled;
  });
}

async function scheduleApprovedPosts(): Promise<void> {
  const approved = await db
    .select()
    .from(contentPiecesTable)
    .where(eq(contentPiecesTable.status, "APPROVED"))
    .orderBy(asc(contentPiecesTable.createdAt))
    .limit(50);

  for (const post of approved) {
    await scheduleApprovedPost(post.id, post.userId);
  }
}

async function failStalePublishAttempts(now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - STALE_PUBLISH_ATTEMPT_MS);
  const staleJobs = await db
    .select()
    .from(publishJobsTable)
    .where(
      and(
        eq(publishJobsTable.status, "processing"),
        lte(publishJobsTable.updatedAt, cutoff),
      ),
    )
    .limit(100);

  for (const job of staleJobs) {
    await db.transaction(async (tx) => {
      const [failedJob] = await tx
        .update(publishJobsTable)
        .set({
          status: "failed",
          errorMessage: "Publishing was interrupted before the attempt could be confirmed. It was not retried to avoid duplicate delivery.",
          updatedAt: now,
        })
        .where(
          and(
            eq(publishJobsTable.id, job.id),
            eq(publishJobsTable.userId, job.userId),
            eq(publishJobsTable.contentPieceId, job.contentPieceId),
            eq(publishJobsTable.status, "processing"),
            lte(publishJobsTable.updatedAt, cutoff),
          ),
        )
        .returning();
      if (!failedJob) return;

      await tx
        .update(contentPiecesTable)
        .set({ status: "FAILED" })
        .where(
          and(
            eq(contentPiecesTable.id, job.contentPieceId),
            eq(contentPiecesTable.userId, job.userId),
            eq(contentPiecesTable.status, "SCHEDULED"),
          ),
        );
      await tx.insert(activityLogsTable).values({
        userId: job.userId,
        action: "post_publish_failed",
        message: "A scheduled post was interrupted while publishing and was not automatically retried.",
      });
    });
  }
}

export async function processDuePublishJobs(now = new Date()): Promise<void> {
  await failStalePublishAttempts(now);
  const dueJobs = await db
    .select()
    .from(publishJobsTable)
    .where(
      and(
        eq(publishJobsTable.status, "queued"),
        lte(publishJobsTable.scheduledAt, now),
      ),
    )
    .orderBy(asc(publishJobsTable.scheduledAt))
    .limit(100);

  for (const job of dueJobs) {
    const claimed = await db.transaction(async (tx) => {
      const [scheduledPost] = await tx
        .select({ id: contentPiecesTable.id })
        .from(contentPiecesTable)
        .where(
          and(
            eq(contentPiecesTable.id, job.contentPieceId),
            eq(contentPiecesTable.userId, job.userId),
            eq(contentPiecesTable.status, "SCHEDULED"),
          ),
        )
        .for("update")
        .limit(1);
      if (!scheduledPost) {
        await tx
          .update(publishJobsTable)
          .set({
            status: "failed",
            errorMessage: "The scheduled post is no longer available to publish.",
            updatedAt: now,
          })
          .where(
            and(
              eq(publishJobsTable.id, job.id),
              eq(publishJobsTable.userId, job.userId),
              eq(publishJobsTable.contentPieceId, job.contentPieceId),
              eq(publishJobsTable.status, "queued"),
            ),
          );
        return false;
      }

      const [otherAttempt] = await tx
        .select({ id: publishJobsTable.id })
        .from(publishJobsTable)
        .where(
          and(
            eq(publishJobsTable.userId, job.userId),
            eq(publishJobsTable.contentPieceId, job.contentPieceId),
            eq(publishJobsTable.status, "processing"),
          ),
        )
        .limit(1);
      if (otherAttempt) return false;

      const [claimedJob] = await tx
        .update(publishJobsTable)
        .set({ status: "processing", updatedAt: now })
        .where(
          and(
            eq(publishJobsTable.id, job.id),
            eq(publishJobsTable.userId, job.userId),
            eq(publishJobsTable.contentPieceId, job.contentPieceId),
            eq(publishJobsTable.status, "queued"),
          ),
        )
        .returning();
      return Boolean(claimedJob);
    });
    if (!claimed) continue;

    try {
      const [post] = await db
        .select()
        .from(contentPiecesTable)
        .where(
          and(
            eq(contentPiecesTable.id, job.contentPieceId),
            eq(contentPiecesTable.userId, job.userId),
            eq(contentPiecesTable.status, "SCHEDULED"),
          ),
        )
        .limit(1);
      if (!post) throw new Error("Scheduled post no longer exists.");

      const [profile] = await db
        .select({
          platforms: usersTable.platforms,
          defaultSocialAccountIds: usersTable.defaultSocialAccountIds,
          whatsappNumber: usersTable.whatsappNumber,
          businessName: usersTable.businessName,
        })
        .from(usersTable)
        .where(eq(usersTable.id, job.userId))
        .limit(1);
      const targetPlatforms = selectPostPlatforms(post.platforms, profile?.platforms);
      const accounts = await db
        .select()
        .from(socialAccountsTable)
        .where(eq(socialAccountsTable.userId, job.userId))
        .orderBy(desc(socialAccountsTable.connectedAt));
      const publishAccounts = selectPublishAccounts({
        postAccountIds: post.socialAccountIds,
        defaultAccountIds: profile?.defaultSocialAccountIds ?? [],
        platforms: targetPlatforms,
        accounts,
      });

      type Attempt = {
        platform: SocialPlatform | null;
        socialAccountId: string | null;
        success: boolean;
        source: string;
        externalId: string | null;
        note: string;
      };
      const attempts: Attempt[] = [];
      if (targetPlatforms.length === 0) {
        attempts.push({
          platform: null,
          socialAccountId: null,
          success: false,
          source: "scheduler",
          externalId: null,
          note: "No platforms are selected on this post or saved in the business profile.",
        });
      }
      for (const platform of targetPlatforms) {
        const platformAccounts = publishAccounts.filter(
          (item) => item.platform === platform,
        );
        if (platformAccounts.length === 0) {
          attempts.push({
            platform,
            socialAccountId: null,
            success: true,
            source: "simulated",
            externalId: null,
            note: `${platform}: no connected account; recorded as PUBLISHED_SIMULATED until one is connected.`,
          });
          continue;
        }
        for (const account of platformAccounts) {
          await db
            .update(publishJobsTable)
            .set({ updatedAt: new Date() })
            .where(
              and(
                eq(publishJobsTable.id, job.id),
                eq(publishJobsTable.userId, job.userId),
                eq(publishJobsTable.contentPieceId, job.contentPieceId),
                eq(publishJobsTable.status, "processing"),
              ),
            );
          const result = await publishToPlatform({
            account,
            post: { ...post, caption: removeWhatsAppContactDetails(post.caption) },
            mediaReadUrl: null,
          });
          attempts.push({
            platform,
            socialAccountId: account.id,
            success: result.success,
            source: "platform_api",
            externalId: result.externalId,
            note: `${account.accountName}: ${result.note}`,
          });
        }
      }

      const published = attempts.some((attempt) => attempt.success);
      const publishedAt = published ? new Date() : null;
      const failedNotes = attempts.filter((attempt) => !attempt.success).map((attempt) => attempt.note);
      const actualPlatforms = attempts
        .filter((attempt) => attempt.success && attempt.source !== "simulated")
        .map((attempt) => attempt.platform)
        .filter((platform): platform is SocialPlatform => platform !== null);
      const simulatedPlatforms = attempts
        .filter((attempt) => attempt.success && attempt.source === "simulated")
        .map((attempt) => attempt.platform)
        .filter((platform): platform is SocialPlatform => platform !== null);
      const publishSummary = [
        actualPlatforms.length ? `published to ${actualPlatforms.join(", ")}` : null,
        simulatedPlatforms.length ? `recorded as simulated for ${simulatedPlatforms.join(", ")}` : null,
      ].filter((part): part is string => Boolean(part)).join(" and ");
      await db.transaction(async (tx) => {
        const [finishedJob] = await tx
          .update(publishJobsTable)
          .set({
            status: published ? "published" : "failed",
            publishedAt,
            errorMessage: failedNotes.length ? failedNotes.join(" | ").slice(0, 1000) : null,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(publishJobsTable.id, job.id),
              eq(publishJobsTable.userId, job.userId),
              eq(publishJobsTable.contentPieceId, job.contentPieceId),
              eq(publishJobsTable.status, "processing"),
            ),
          )
          .returning();
        if (!finishedJob) return;

        for (const attempt of attempts) {
          await tx.insert(analyticsTable).values({
            userId: job.userId,
            contentPieceId: post.id,
            socialAccountId: attempt.socialAccountId,
            externalPostId: attempt.success ? attempt.externalId : null,
            reach: 0,
            views: 0,
            likes: 0,
            comments: 0,
            whatsappClicks: 0,
            platform: attempt.platform,
            status: attempt.success
              ? attempt.source === "simulated" ? "PUBLISHED_SIMULATED" : "PUBLISHED"
              : "FAILED",
            note: attempt.note,
            performanceLabel: "UNRATED",
            source: attempt.source,
          });
        }
        await tx
          .update(contentPiecesTable)
          .set({ status: published ? "PUBLISHED" : "FAILED", publishedAt })
          .where(
            and(
              eq(contentPiecesTable.id, post.id),
              eq(contentPiecesTable.userId, job.userId),
              eq(contentPiecesTable.status, "SCHEDULED"),
            ),
          );
        await tx
          .update(scheduledPostsTable)
          .set({ status: "failed", updatedAt: new Date() })
          .where(
            and(
              eq(scheduledPostsTable.userId, job.userId),
              eq(scheduledPostsTable.contentPieceId, job.contentPieceId),
            ),
          );
        for (const attempt of attempts) {
          if (!attempt.platform) continue;
          await tx
            .update(scheduledPostsTable)
            .set({
              status: attempt.success ? "posted" : "failed",
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(scheduledPostsTable.userId, job.userId),
                eq(scheduledPostsTable.contentPieceId, post.id),
                eq(scheduledPostsTable.platform, attempt.platform),
              ),
            );
        }
        await tx.insert(activityLogsTable).values({
          userId: job.userId,
          action: published ? "post_published" : "post_publish_failed",
          message: published
            ? `“${post.title}” was ${publishSummary}.`
            : `“${post.title}” could not be sent to any platform.`,
        });
      });

      if (published) {
        if (actualPlatforms.length > 0) {
          await sendPublishedWhatsAppNotification({
            phoneNumber: profile?.whatsappNumber,
            businessName: profile?.businessName,
            postTitle: post.title,
            postId: post.id,
            userId: job.userId,
          });
        }
        for (const attempt of attempts.filter((item) => item.success && item.source === "platform_api" && item.socialAccountId && item.externalId && item.platform)) {
          const account = publishAccounts.find((item) => item.id === attempt.socialAccountId);
          if (!account) continue;
          try {
            const usableAccount = await accountWithUsableToken(account);
            const accessToken = usableAccount.accessToken?.trim();
            if (!accessToken) continue;
            const insights = await fetchPlatformInsights({
              platform: attempt.platform!,
              externalPostId: attempt.externalId!,
              accessToken,
            });
            await db.update(analyticsTable)
              .set({
                reach: insights.reach ?? 0,
                views: insights.views ?? 0,
                likes: insights.likes ?? 0,
                comments: insights.comments ?? 0,
                unsupportedMetrics: insights.unsupportedMetrics,
                insightsStatus: "refreshed",
                insightsNote: null,
                metricsCheckedAt: new Date(),
                metricsRefreshedAt: new Date(),
              })
              .where(and(
                eq(analyticsTable.userId, job.userId),
                eq(analyticsTable.contentPieceId, post.id),
                eq(analyticsTable.socialAccountId, account.id),
                eq(analyticsTable.externalPostId, attempt.externalId!),
              ));
          } catch (error) {
            logger.warn(
              { err: error, userId: job.userId, postId: post.id, platform: attempt.platform },
              "Published content, but immediate platform insights were unavailable",
            );
          }
        }
      }

      if (published) {
        try {
          await generateNextPlanPost(job.userId);
        } catch (error) {
          logger.warn(
            { err: error, userId: job.userId },
            "Published post, but the next planned draft could not be generated",
          );
        }
      }
    } catch (error) {
      logger.error({ err: error, publishJobId: job.id }, "Platform publishing failed");
      await db.transaction(async (tx) => {
        const [failedJob] = await tx
          .update(publishJobsTable)
          .set({
            status: "failed",
            errorMessage: error instanceof Error ? error.message.slice(0, 1000) : "Platform publishing failed.",
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(publishJobsTable.id, job.id),
              eq(publishJobsTable.userId, job.userId),
              eq(publishJobsTable.contentPieceId, job.contentPieceId),
              eq(publishJobsTable.status, "processing"),
            ),
          )
          .returning();
        if (!failedJob) return;
        await tx
          .update(contentPiecesTable)
          .set({ status: "FAILED" })
          .where(
            and(
              eq(contentPiecesTable.id, job.contentPieceId),
              eq(contentPiecesTable.userId, job.userId),
              eq(contentPiecesTable.status, "SCHEDULED"),
            ),
          );
        await tx
          .update(scheduledPostsTable)
          .set({ status: "failed", updatedAt: new Date() })
          .where(
            and(
              eq(scheduledPostsTable.userId, job.userId),
              eq(scheduledPostsTable.contentPieceId, job.contentPieceId),
            ),
          );
        await tx.insert(activityLogsTable).values({
          userId: job.userId,
          action: "post_publish_failed",
          message: "A scheduled post could not be published to its selected platforms.",
        });
      });
    }
  }
}

async function sendPublishedWhatsAppNotification(input: {
  phoneNumber?: string | null;
  businessName?: string | null;
  postTitle: string;
  postId: string;
  userId: string;
}): Promise<void> {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const templateName = process.env.WHATSAPP_PUBLISHED_TEMPLATE_NAME;
  if (!token || !phoneNumberId || !templateName || !input.phoneNumber) return;

  const rawNumber = input.phoneNumber.trim();
  const digits = rawNumber.replace(/\D/g, "");
  const recipient = rawNumber.startsWith("+")
    ? digits
    : digits.startsWith("0")
      ? `256${digits.slice(1)}`
      : digits;
  if (!recipient) return;

  try {
    const version = process.env.META_GRAPH_API_VERSION || "v21.0";
    const response = await fetch(
      `https://graph.facebook.com/${version}/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: recipient,
          type: "template",
          template: {
            name: templateName,
            language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en" },
            components: [{
              type: "body",
              parameters: [{
                type: "text",
                text: `Your ${input.businessName?.trim() || "business"} post “${input.postTitle}” is live.`,
              }],
            }],
          },
        }),
      },
    );
    if (!response.ok) {
      logger.warn(
        { statusCode: response.status, userId: input.userId, postId: input.postId },
        "Published post, but the optional WhatsApp notification could not be delivered",
      );
    }
  } catch (error) {
    logger.warn(
      { err: error, userId: input.userId, postId: input.postId },
      "Published post, but the optional WhatsApp notification could not be delivered",
    );
  }
}

let running = false;
let timer: NodeJS.Timeout | undefined;

export function startContentScheduler(): void {
  if (timer) return;
  const tick = async () => {
    try {
      await runContentSchedulerTick();
    } catch (error) {
      logger.error({ err: error }, "Content scheduler tick failed");
    }
  };

  void tick();
  timer = setInterval(() => void tick(), TICK_MS);
  timer.unref();
}

export async function runContentSchedulerTick(): Promise<void> {
  if (running) return;
  running = true;
  try {
    await refreshInstagramAccountsExpiringSoon();
    await scheduleApprovedPosts();
    await processDuePublishJobs();
  } finally {
    running = false;
  }
}
