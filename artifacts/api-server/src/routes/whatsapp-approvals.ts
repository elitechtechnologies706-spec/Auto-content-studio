import { createHmac, timingSafeEqual } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { Router, type IRouter, type Request } from "express";
import { z } from "zod/v4";
import {
  activityLogsTable,
  clientsTable,
  contentPiecesTable,
  db,
  usersTable,
  whatsappApprovalRequestsTable,
} from "@workspace/db";
import { requireAuthenticatedUser } from "../lib/supabase-auth";
import { scheduleApprovedPost } from "../lib/content-scheduler";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const GRAPH_URL = "https://graph.facebook.com/v20.0";

function approvalNumber(value: string | null | undefined): string | null {
  if (!value) return null;
  let digits = value.replace(/\D/g, "");
  if (value.trim().startsWith("+")) return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
  if (digits.startsWith("0")) digits = `256${digits.slice(1)}`;
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

function whatsappConfigured() {
  return Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

async function sendWhatsApp(payload: Record<string, unknown>): Promise<string | null> {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneId) throw new Error("WhatsApp Cloud API is not configured.");
  const response = await fetch(`${GRAPH_URL}/${encodeURIComponent(phoneId)}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
  });
  const result = await response.json().catch(() => ({})) as {
    messages?: Array<{ id?: string }>;
    error?: { message?: string };
  };
  if (!response.ok) throw new Error(result.error?.message || `WhatsApp returned ${response.status}.`);
  return result.messages?.[0]?.id ?? null;
}

router.post("/posts/:id/whatsapp-approval", async (req, res): Promise<void> => {
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return;
  const postIdResult = z.string().uuid().safeParse(req.params.id);
  if (!postIdResult.success) {
    res.status(400).json({ error: "The post ID is invalid." });
    return;
  }
  if (!whatsappConfigured()) {
    res.status(503).json({ error: "WhatsApp approval needs WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID in workspace secrets." });
    return;
  }
  const [post] = await db.select().from(contentPiecesTable)
    .where(eq(contentPiecesTable.id, postIdResult.data)).limit(1);
  if (!post) {
    res.status(404).json({ error: "Post not found." });
    return;
  }
  if (post.userId !== user.id) {
    res.status(403).json({ error: "You cannot send another user's post for approval." });
    return;
  }
  if (!["DRAFT", "REVIEW", "AWAITING_APPROVAL"].includes(post.status)) {
    res.status(409).json({ error: "Only a draft awaiting review can be sent for approval." });
    return;
  }
  if (post.qualityStatus === "BLOCKED") {
    res.status(409).json({ error: "This post is blocked by the quality check." });
    return;
  }
  const [profile] = await db.select({
    phone: usersTable.phone,
    whatsappNumber: usersTable.whatsappNumber,
    approvalWhatsappNumber: usersTable.approvalWhatsappNumber,
  }).from(usersTable).where(eq(usersTable.id, user.id)).limit(1);
  const recipient = approvalNumber(profile?.approvalWhatsappNumber || profile?.whatsappNumber || profile?.phone);
  if (!recipient) {
    res.status(400).json({ error: "Add a verified phone number with its country code to receive WhatsApp approvals." });
    return;
  }
  const [request] = await db.insert(whatsappApprovalRequestsTable).values({
    userId: user.id,
    contentPieceId: post.id,
    recipientPhone: recipient,
    status: "sending",
  }).returning();
  if (!request) {
    res.status(500).json({ error: "The approval request could not be saved." });
    return;
  }
  try {
    const [client] = post.clientId
      ? await db.select({ name: clientsTable.name }).from(clientsTable)
          .where(and(eq(clientsTable.id, post.clientId), eq(clientsTable.userId, user.id))).limit(1)
      : [];
    const caption = [post.title, post.caption, post.hashtags.join(" ")].filter(Boolean).join("\n").slice(0, 950);
    if (post.mediaUrl?.startsWith("https://") && post.mediaType?.startsWith("image/")) {
      await sendWhatsApp({
        to: recipient,
        type: "image",
        image: { link: post.mediaUrl, caption },
      });
    } else if (post.mediaUrl?.startsWith("https://") && post.mediaType?.startsWith("video/")) {
      await sendWhatsApp({
        to: recipient,
        type: "video",
        video: { link: post.mediaUrl, caption },
      });
    }
    const interactiveId = await sendWhatsApp({
      to: recipient,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: `${client?.name ? `${client.name}: ` : ""}${caption}\n\nDo you approve this post?` },
        action: {
          buttons: [
            { type: "reply", reply: { id: `acs-yes-${request.id}`, title: "YES" } },
            { type: "reply", reply: { id: `acs-no-${request.id}`, title: "NO" } },
          ],
        },
      },
    });
    await db.update(whatsappApprovalRequestsTable).set({
      status: "sent",
      outboundMessageId: interactiveId,
    }).where(and(
      eq(whatsappApprovalRequestsTable.id, request.id),
      eq(whatsappApprovalRequestsTable.userId, user.id),
    ));
    res.status(202).json({ sent: true });
  } catch (error) {
    await db.update(whatsappApprovalRequestsTable).set({
      status: "failed",
      replyText: error instanceof Error ? error.message.slice(0, 500) : "WhatsApp send failed.",
    }).where(eq(whatsappApprovalRequestsTable.id, request.id));
    logger.warn({ err: error, userId: user.id, postId: post.id }, "WhatsApp post approval could not be sent");
    res.status(502).json({ error: error instanceof Error ? error.message : "WhatsApp approval could not be sent." });
  }
});

router.get("/webhooks/whatsapp", (req, res): void => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (
    mode === "subscribe" &&
    typeof token === "string" &&
    process.env.WHATSAPP_VERIFY_TOKEN &&
    token === process.env.WHATSAPP_VERIFY_TOKEN &&
    typeof challenge === "string"
  ) {
    res.status(200).send(challenge);
    return;
  }
  res.sendStatus(403);
});

function validWebhookSignature(req: Request): boolean {
  const appSecret = process.env.WHATSAPP_APP_SECRET;
  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  const header = req.header("x-hub-signature-256");
  if (!appSecret || !rawBody || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody).digest();
  const received = Buffer.from(header.slice(7), "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

router.post("/webhooks/whatsapp", async (req, res): Promise<void> => {
  if (!validWebhookSignature(req)) {
    res.sendStatus(401);
    return;
  }
  const payload = req.body as {
    entry?: Array<{ changes?: Array<{ value?: { messages?: Array<Record<string, unknown>> } }> }>;
  };
  const messages = (payload.entry || []).flatMap((entry) =>
    (entry.changes || []).flatMap((change) => change.value?.messages || []),
  );
  for (const message of messages) {
    const sender = typeof message.from === "string" ? message.from.replace(/\D/g, "") : "";
    const messageId = typeof message.id === "string" ? message.id : null;
    const interactive = message.interactive as { button_reply?: { id?: string; title?: string } } | undefined;
    const textObject = message.text as { body?: string } | undefined;
    const replyId = interactive?.button_reply?.id ?? "";
    const replyText = interactive?.button_reply?.title ?? textObject?.body ?? "";
    const verdict = /^(?:acs-yes-|yes\b|approve\b)/i.test(replyId || replyText) ? "yes"
      : /^(?:acs-no-|no\b|reject\b)/i.test(replyId || replyText) ? "no" : null;
    if (!sender || !verdict) continue;
    const requestId = replyId.match(/^acs-(?:yes|no)-([0-9a-f-]{36})$/i)?.[1];
    const [approval] = await db.select().from(whatsappApprovalRequestsTable)
      .where(and(
        ...(requestId ? [eq(whatsappApprovalRequestsTable.id, requestId)] : []),
        eq(whatsappApprovalRequestsTable.recipientPhone, sender),
        eq(whatsappApprovalRequestsTable.status, "sent"),
      ))
      .orderBy(desc(whatsappApprovalRequestsTable.createdAt))
      .limit(1);
    if (!approval) continue;
    const [post] = await db.select().from(contentPiecesTable)
      .where(and(
        eq(contentPiecesTable.id, approval.contentPieceId),
        eq(contentPiecesTable.userId, approval.userId),
      )).limit(1);
    if (!post) continue;
    let finalStatus: string;
    if (verdict === "yes") {
      await db.update(contentPiecesTable).set({ status: "APPROVED", updatedAt: new Date() })
        .where(and(eq(contentPiecesTable.id, post.id), eq(contentPiecesTable.userId, approval.userId)));
      try {
        await scheduleApprovedPost(post.id, approval.userId);
        finalStatus = "approved";
      } catch (error) {
        logger.warn({ err: error, userId: approval.userId, postId: post.id }, "WhatsApp approval received, but post scheduling failed");
        finalStatus = "schedule_failed";
      }
    } else {
      await db.update(contentPiecesTable).set({
        status: "REVIEW",
        updatedAt: new Date(),
        qualityReport: { ...post.qualityReport, changeRequest: "Client requested changes through WhatsApp." },
      }).where(and(eq(contentPiecesTable.id, post.id), eq(contentPiecesTable.userId, approval.userId)));
      finalStatus = "needs_revision";
    }
    await db.update(whatsappApprovalRequestsTable).set({
      status: finalStatus,
      inboundMessageId: messageId,
      replyText: replyText.slice(0, 500),
      respondedAt: new Date(),
    }).where(and(
      eq(whatsappApprovalRequestsTable.id, approval.id),
      eq(whatsappApprovalRequestsTable.status, "sent"),
    ));
    await db.insert(activityLogsTable).values({
      userId: approval.userId,
      action: verdict === "yes" ? "whatsapp_approved" : "whatsapp_changes_requested",
      message: verdict === "yes" ? `“${post.title}” was approved from WhatsApp.` : `Changes were requested for “${post.title}” from WhatsApp.`,
    });
    const acknowledgement = finalStatus === "approved"
      ? "Thanks, your post is approved and scheduled."
      : finalStatus === "needs_revision"
        ? "Thanks, this post was sent back for changes."
        : "Thanks. We received your approval, but scheduling needs attention in the dashboard.";
    try {
      await sendWhatsApp({ to: sender, type: "text", text: { body: acknowledgement } });
    } catch (error) {
      logger.warn({ err: error }, "WhatsApp approval acknowledgement could not be sent");
    }
  }
  res.sendStatus(200);
});

export default router;
