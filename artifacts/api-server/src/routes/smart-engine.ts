import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { z } from "zod";
import {
  clientsTable,
  contentPiecesTable,
  db,
  optimizationLogsTable,
  productsTable,
} from "@workspace/db";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();
const feedbackInput = z.object({
  contentPieceId: z.string().uuid(),
  result: z.enum(["effective", "not_effective"]),
});
const clientQuery = z.object({ clientId: z.string().uuid().optional() });

const hookTemplates = [
  {
    id: "question",
    render: (topic: string, business: string) => `Choosing ${topic}? Ask ${business} about your options.`,
  },
  {
    id: "closer-look",
    render: (topic: string, _business: string, location: string) =>
      `A closer look at ${topic}${location ? ` in ${location}` : ""}.`,
  },
  {
    id: "guide",
    render: (topic: string) => `What to consider when exploring ${topic}.`,
  },
  {
    id: "discover",
    render: (topic: string, business: string) => `Explore ${topic} with ${business}.`,
  },
  {
    id: "conversation",
    render: (topic: string) => `Have a question about ${topic}? Start the conversation.`,
  },
] as const;

type HookPatternId = (typeof hookTemplates)[number]["id"];

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export async function getSmartHooks(input: {
  userId: string;
  clientId: string | null;
  topic: string;
  businessName: string;
  location: string;
}) {
  const logs = await db.select({
    action: optimizationLogsTable.action,
    afterValue: optimizationLogsTable.afterValue,
    createdAt: optimizationLogsTable.createdAt,
  })
    .from(optimizationLogsTable)
    .where(eq(optimizationLogsTable.userId, input.userId))
    .orderBy(desc(optimizationLogsTable.createdAt))
    .limit(500);

  const feedback = new Map<HookPatternId, { total: number; positive: number }>();
  const recentlyUsed = new Map<HookPatternId, Date>();
  const cutoff = Date.now() - 48 * 60 * 60 * 1000;

  for (const log of logs) {
    const details = objectValue(log.afterValue);
    if ((details.clientId ?? null) !== input.clientId) continue;
    const patternId = details.patternId;
    if (typeof patternId !== "string" || !hookTemplates.some((hook) => hook.id === patternId)) continue;
    const id = patternId as HookPatternId;

    if (log.action === "smart_hook_feedback") {
      const current = feedback.get(id) ?? { total: 0, positive: 0 };
      current.total += 1;
      if (details.result === "effective") current.positive += 1;
      feedback.set(id, current);
    }

    if (log.action === "smart_hook_used" && log.createdAt.getTime() >= cutoff && !recentlyUsed.has(id)) {
      recentlyUsed.set(id, log.createdAt);
    }
  }

  const ranked = hookTemplates.map((hook, order) => {
    const observed = feedback.get(hook.id) ?? { total: 0, positive: 0 };
    return {
      hook,
      order,
      observed,
      rate: observed.total ? observed.positive / observed.total : null,
    };
  }).sort((a, b) =>
    (b.rate ?? -1) - (a.rate ?? -1) ||
    b.observed.total - a.observed.total ||
    a.order - b.order,
  );

  const unused = ranked.filter(({ hook }) => !recentlyUsed.has(hook.id));
  const leastRecentlyUsed = ranked
    .filter(({ hook }) => recentlyUsed.has(hook.id))
    .sort((a, b) => recentlyUsed.get(a.hook.id)!.getTime() - recentlyUsed.get(b.hook.id)!.getTime());
  const selected = [...unused, ...leastRecentlyUsed].slice(0, 4);

  return selected.map(({ hook, observed, rate }) => ({
    id: hook.id,
    text: hook.render(input.topic, input.businessName, input.location),
    feedbackCount: observed.total,
    positiveCount: observed.positive,
    observedRate: rate,
  }));
}

export async function getProductStockStatus(input: {
  userId: string;
  clientId: string | null;
  topic: string;
}): Promise<"not_tracked" | "in_stock" | "out_of_stock"> {
  const products = await db.select({
    name: productsTable.name,
    stockQuantity: productsTable.stockQuantity,
  })
    .from(productsTable)
    .where(and(
      eq(productsTable.userId, input.userId),
      input.clientId
        ? eq(productsTable.clientId, input.clientId)
        : isNull(productsTable.clientId),
      eq(productsTable.isActive, true),
    ));
  const topic = input.topic.trim().toLocaleLowerCase();
  const match = products.find((product) =>
    topic.includes(product.name.toLocaleLowerCase()) ||
    product.name.toLocaleLowerCase().includes(topic),
  );
  if (!match || match.stockQuantity == null) return "not_tracked";
  return match.stockQuantity === 0 ? "out_of_stock" : "in_stock";
}

router.post("/smart-followup", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const parsed = z.object({ message: z.string().trim().min(1).max(1000) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a short customer question to preview a follow-up." });
    return;
  }

  const text = parsed.data.message.toLocaleLowerCase();
  const response = /how much|price|cost/.test(text)
    ? {
        when: "30 minutes",
        message: "Thanks for your question. Would you like us to share the current price and product details?",
      }
    : /tomorrow|visit|come in|pick up/.test(text)
      ? {
          when: "tomorrow morning",
          message: "You mentioned visiting. Would you like to confirm a time that works for you?",
        }
      : {
          when: "2 hours",
          message: "Thanks for your interest. Would you like more details about this post?",
        };

  res.json({ mode: "preview_only", sendable: false, ...response });
});

router.post("/hook-learn", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const parsed = feedbackInput.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Select a generated post and give valid hook feedback." });
    return;
  }

  const [post] = await db.select({
    id: contentPiecesTable.id,
    userId: contentPiecesTable.userId,
    qualityReport: contentPiecesTable.qualityReport,
    clientId: contentPiecesTable.clientId,
  }).from(contentPiecesTable)
    .where(eq(contentPiecesTable.id, parsed.data.contentPieceId))
    .limit(1);
  if (!post) {
    res.status(404).json({ error: "The post or its generated hook was not found." });
    return;
  }
  if (post.userId !== authUser.id) {
    res.status(403).json({ error: "You cannot give feedback on another workspace's post." });
    return;
  }

  const patternId = objectValue(post.qualityReport).smartHookPatternId;
  if (typeof patternId !== "string" || !hookTemplates.some((hook) => hook.id === patternId)) {
    res.status(404).json({ error: "This post does not have a tracked smart hook." });
    return;
  }

  const existing = await db.select({ id: optimizationLogsTable.id })
    .from(optimizationLogsTable)
    .where(and(
      eq(optimizationLogsTable.userId, authUser.id),
      eq(optimizationLogsTable.contentPieceId, post.id),
      eq(optimizationLogsTable.action, "smart_hook_feedback"),
    ))
    .limit(1);
  const values = {
    afterValue: { patternId, clientId: post.clientId, result: parsed.data.result },
    rationale: `Owner marked this hook ${parsed.data.result.replace("_", " ")}.`,
  };
  if (existing[0]) {
    await db.update(optimizationLogsTable)
      .set({ ...values, createdAt: new Date() })
      .where(and(
        eq(optimizationLogsTable.id, existing[0].id),
        eq(optimizationLogsTable.userId, authUser.id),
      ));
  } else {
    await db.insert(optimizationLogsTable).values({
      userId: authUser.id,
      contentPieceId: post.id,
      action: "smart_hook_feedback",
      ...values,
      beforeValue: null,
    });
  }
  res.json({ recorded: true, hookId: patternId });
});

router.get("/stock-alerts", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const parsed = clientQuery.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "The client selection is invalid." });
    return;
  }
  if (parsed.data.clientId) {
    const [client] = await db.select({ userId: clientsTable.userId })
      .from(clientsTable)
      .where(eq(clientsTable.id, parsed.data.clientId))
      .limit(1);
    if (!client) {
      res.status(404).json({ error: "Client not found." });
      return;
    }
    if (client.userId !== authUser.id) {
      res.status(403).json({ error: "You cannot view another workspace's stock alerts." });
      return;
    }
  }

  const products = await db.select({
    id: productsTable.id,
    clientId: productsTable.clientId,
    name: productsTable.name,
    stockQuantity: productsTable.stockQuantity,
  }).from(productsTable)
    .where(and(
      eq(productsTable.userId, authUser.id),
      eq(productsTable.stockQuantity, 0),
      parsed.data.clientId ? eq(productsTable.clientId, parsed.data.clientId) : undefined,
    ))
    .orderBy(desc(productsTable.updatedAt));
  const clientIds = [...new Set(products.map((product) => product.clientId).filter((id): id is string => Boolean(id)))];
  const clients = clientIds.length
    ? await db.select({ id: clientsTable.id, name: clientsTable.name })
      .from(clientsTable)
      .where(and(eq(clientsTable.userId, authUser.id), inArray(clientsTable.id, clientIds)))
    : [];
  const clientNames = new Map(clients.map((client) => [client.id, client.name]));
  res.json(products.map((product) => ({
    productId: product.id,
    clientId: product.clientId,
    clientName: product.clientId ? clientNames.get(product.clientId) ?? null : null,
    productName: product.name,
    stockQuantity: 0,
  })));
});

router.get("/queue", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const parsed = clientQuery.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "The client selection is invalid." });
    return;
  }
  if (parsed.data.clientId) {
    const [client] = await db.select({ userId: clientsTable.userId })
      .from(clientsTable)
      .where(eq(clientsTable.id, parsed.data.clientId))
      .limit(1);
    if (!client) {
      res.status(404).json({ error: "Client not found." });
      return;
    }
    if (client.userId !== authUser.id) {
      res.status(403).json({ error: "You cannot view another workspace's publishing queue." });
      return;
    }
  }
  const posts = await db.select({
    id: contentPiecesTable.id,
    clientId: contentPiecesTable.clientId,
    title: contentPiecesTable.title,
    status: contentPiecesTable.status,
    scheduledAt: contentPiecesTable.scheduledAt,
    createdAt: contentPiecesTable.createdAt,
  }).from(contentPiecesTable)
    .where(and(
      eq(contentPiecesTable.userId, authUser.id),
      inArray(contentPiecesTable.status, ["APPROVED", "SCHEDULED"]),
      parsed.data.clientId ? eq(contentPiecesTable.clientId, parsed.data.clientId) : undefined,
    ))
    .orderBy(desc(contentPiecesTable.scheduledAt), desc(contentPiecesTable.createdAt))
    .limit(100);
  res.json(posts);
});

export default router;
