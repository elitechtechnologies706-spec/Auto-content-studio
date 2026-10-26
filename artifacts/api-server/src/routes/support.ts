import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { AskSupportBody, AskSupportResponse } from "@workspace/api-zod";
import {
  db,
  supportConversationsTable,
  supportMessagesTable,
} from "@workspace/db";
import { generateSupportReply, type SupportMessage, FreeAiUnavailableError } from "../lib/support-ai";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();
const requestWindows = new Map<string, { startedAt: number; count: number }>();
const SUPPORT_REQUESTS_PER_MINUTE = 20;
const SUPPORT_HISTORY_LIMIT = 12;
const SUPPORT_DISPLAY_HISTORY_LIMIT = 100;

function consumeSupportRequest(userId: string): boolean {
  const now = Date.now();
  if (requestWindows.size > 2_000) {
    for (const [id, window] of requestWindows) {
      if (now - window.startedAt >= 60_000) requestWindows.delete(id);
    }
  }
  const current = requestWindows.get(userId);
  if (!current || now - current.startedAt >= 60_000) {
    requestWindows.set(userId, { startedAt: now, count: 1 });
    return true;
  }
  if (current.count >= SUPPORT_REQUESTS_PER_MINUTE) return false;
  current.count += 1;
  return true;
}

async function getOrCreateConversation(userId: string) {
  const existing = await db
    .select()
    .from(supportConversationsTable)
    .where(eq(supportConversationsTable.userId, userId))
    .limit(1);
  if (existing[0]) return existing[0];

  try {
    const created = await db
      .insert(supportConversationsTable)
      .values({ userId, status: "open", lastMessage: "" })
      .onConflictDoNothing()
      .returning();
    if (created[0]) return created[0];
  } catch (error) {
    // Another request may have created this user's single thread concurrently.
    const raced = await db
      .select()
      .from(supportConversationsTable)
      .where(eq(supportConversationsTable.userId, userId))
      .limit(1);
    if (raced[0]) return raced[0];
    throw error;
  }

  const raced = await db
    .select()
    .from(supportConversationsTable)
    .where(eq(supportConversationsTable.userId, userId))
    .limit(1);
  if (raced[0]) return raced[0];
  throw new Error("Support conversation could not be created.");
}

router.get("/support/conversation", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const [conversation] = await db
    .select({
      id: supportConversationsTable.id,
      status: supportConversationsTable.status,
      updatedAt: supportConversationsTable.updatedAt,
    })
    .from(supportConversationsTable)
    .where(eq(supportConversationsTable.userId, authUser.id))
    .limit(1);
  if (!conversation) {
    res.json({ conversation: null, messages: [] });
    return;
  }

  const newestMessages = await db
    .select({
      id: supportMessagesTable.id,
      role: supportMessagesTable.role,
      content: supportMessagesTable.content,
      createdAt: supportMessagesTable.createdAt,
    })
    .from(supportMessagesTable)
    .where(and(
      eq(supportMessagesTable.conversationId, conversation.id),
      eq(supportMessagesTable.userId, authUser.id),
    ))
    .orderBy(desc(supportMessagesTable.createdAt))
    .limit(SUPPORT_DISPLAY_HISTORY_LIMIT);
  res.json({ conversation, messages: newestMessages.reverse() });
});

router.post("/support/chat", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const input = AskSupportBody.safeParse(req.body);
  const latestMessage = input.success ? input.data.messages.at(-1) : undefined;
  if (!input.success || latestMessage?.role !== "user") {
    res.status(400).json({ error: "Send a message to the support assistant to continue." });
    return;
  }
  if (!consumeSupportRequest(authUser.id)) {
    res.status(429).json({ error: "Please wait a moment before sending another support message." });
    return;
  }

  const conversation = await getOrCreateConversation(authUser.id);
  const clientMessageId = latestMessage.clientMessageId?.trim() || randomUUID();
  const existingReply = await db
    .select({ content: supportMessagesTable.content })
    .from(supportMessagesTable)
    .where(and(
      eq(supportMessagesTable.conversationId, conversation.id),
      eq(supportMessagesTable.userId, authUser.id),
      eq(supportMessagesTable.replyToClientMessageId, clientMessageId),
    ))
    .limit(1);
  if (existingReply[0]) {
    res.json({ reply: existingReply[0].content });
    return;
  }

  const existingUserMessage = await db
    .select({ id: supportMessagesTable.id })
    .from(supportMessagesTable)
    .where(and(
      eq(supportMessagesTable.conversationId, conversation.id),
      eq(supportMessagesTable.userId, authUser.id),
      eq(supportMessagesTable.clientMessageId, clientMessageId),
    ))
    .limit(1);
  if (!existingUserMessage[0]) {
    await db.insert(supportMessagesTable).values({
      conversationId: conversation.id,
      userId: authUser.id,
      role: "user",
      content: latestMessage.content,
      clientMessageId,
    });
  }
  const now = new Date();
  await db.update(supportConversationsTable).set({
    status: "open",
    lastMessage: latestMessage.content,
    lastMessageRole: "user",
    updatedAt: now,
  }).where(eq(supportConversationsTable.id, conversation.id));

  const history = await db
    .select({ role: supportMessagesTable.role, content: supportMessagesTable.content })
    .from(supportMessagesTable)
    .where(and(
      eq(supportMessagesTable.conversationId, conversation.id),
      eq(supportMessagesTable.userId, authUser.id),
    ))
    .orderBy(desc(supportMessagesTable.createdAt))
    .limit(SUPPORT_HISTORY_LIMIT);
  const safeHistory = history.reverse().map((message) => ({
    role: message.role as SupportMessage["role"],
    content: message.content,
  }));

  try {
    const reply = await generateSupportReply(safeHistory);
    const output = AskSupportResponse.safeParse({ reply });
    if (!output.success) {
      res.status(502).json({ error: "The support assistant returned an invalid reply." });
      return;
    }
    await db.insert(supportMessagesTable).values({
      conversationId: conversation.id,
      userId: authUser.id,
      role: "assistant",
      content: output.data.reply,
      replyToClientMessageId: clientMessageId,
    }).onConflictDoNothing();
    await db.update(supportConversationsTable).set({
      lastMessage: output.data.reply,
      lastMessageRole: "assistant",
      updatedAt: new Date(),
    }).where(eq(supportConversationsTable.id, conversation.id));
    res.json(output.data);
  } catch (error) {
    const status = error instanceof FreeAiUnavailableError ? error.status : undefined;
    req.log.warn({ provider: "groq", status }, "Free AI support request failed");
    res.status(503).json({
      error: "AI support is temporarily unavailable. Use the WhatsApp support button for extra help.",
    });
  }
});

export default router;
