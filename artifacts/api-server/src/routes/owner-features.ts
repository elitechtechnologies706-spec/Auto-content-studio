import { randomBytes } from "node:crypto";
import { and, count, desc, eq, gte, sql, sum } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { z } from "zod/v4";
import {
  agentReferralsTable,
  agentsTable,
  contentPiecesTable,
  db,
  mediaAssetsTable,
  remindersTable,
  usersTable,
} from "@workspace/db";
import { isAdminEmail } from "../lib/admin-access";
import { whatsappUrl } from "../lib/content-generation";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();
const agentClaimSchema = z.object({ code: z.string().trim().min(4).max(40) });
const createAgentSchema = z.object({ email: z.string().trim().email() });
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
const REMINDER_TEXT = "Your page is sleeping. Tap to post today's offer.";

async function requireAdmin(req: Parameters<typeof requireAuthenticatedUser>[0], res: Parameters<typeof requireAuthenticatedUser>[1]) {
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return null;
  if (!isAdminEmail(user.email)) {
    res.status(403).json({ error: "Administrator access is required." });
    return null;
  }
  return user;
}

router.get("/owner-features", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const now = new Date();
  const cutoff = new Date(now.getTime() - THREE_DAYS_MS);
  const [[user], [recentPost], photos, [agent]] = await Promise.all([
    db.select({ whatsappNumber: usersTable.whatsappNumber, phone: usersTable.phone })
      .from(usersTable).where(eq(usersTable.id, authUser.id)).limit(1),
    db.select({ id: contentPiecesTable.id }).from(contentPiecesTable)
      .where(and(eq(contentPiecesTable.userId, authUser.id), gte(contentPiecesTable.createdAt, cutoff))).limit(1),
    db.select({ id: mediaAssetsTable.id, objectPath: mediaAssetsTable.objectPath, mediaType: mediaAssetsTable.mediaType })
      .from(mediaAssetsTable)
      .where(eq(mediaAssetsTable.userId, authUser.id))
      .orderBy(desc(mediaAssetsTable.createdAt)).limit(5),
    db.select().from(agentsTable).where(eq(agentsTable.userId, authUser.id)).limit(1),
  ]);

  let reminder: { message: string; whatsappUrl: string | null; status: string } | null = null;
  if (!recentPost) {
    const dayStart = new Date(now);
    dayStart.setUTCHours(0, 0, 0, 0);
    const [existing] = await db.select().from(remindersTable)
      .where(and(
        eq(remindersTable.userId, authUser.id),
        eq(remindersTable.reminderType, "INACTIVE_3_DAYS"),
        gte(remindersTable.sentAt, dayStart),
      )).limit(1);
    if (!existing) {
      await db.insert(remindersTable).values({
        userId: authUser.id,
        reminderType: "INACTIVE_3_DAYS",
        message: REMINDER_TEXT,
        status: "DEMO_READY",
      });
    }
    reminder = {
      message: REMINDER_TEXT,
      whatsappUrl: whatsappUrl(user?.whatsappNumber ?? user?.phone ?? null, REMINDER_TEXT),
      status: "DEMO_READY",
    };
  }
  res.json({
    businessPhotos: photos.map((photo) => ({
      id: photo.id,
      mediaUrl: `/api/storage${photo.objectPath}`,
      mediaType: photo.mediaType,
    })),
    businessPhotoLimit: 5,
    reminder,
    agent: agent ? { code: agent.code, active: agent.active } : null,
  });
});

router.post("/agents/claim", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const parsed = agentClaimSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Agent link is invalid." });
    return;
  }
  const [agent] = await db.select().from(agentsTable)
    .where(and(eq(agentsTable.code, parsed.data.code.toUpperCase()), eq(agentsTable.active, true))).limit(1);
  if (!agent || agent.userId === authUser.id) {
    res.status(400).json({ error: "Agent link is invalid." });
    return;
  }
  await db.insert(agentReferralsTable)
    .values({ agentId: agent.id, clientUserId: authUser.id })
    .onConflictDoNothing();
  res.json({ claimed: true });
});

router.get("/agents/me", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const [agent] = await db.select().from(agentsTable).where(eq(agentsTable.userId, authUser.id)).limit(1);
  if (!agent) {
    res.status(404).json({ error: "This account is not an agent." });
    return;
  }
  const [totals] = await db.select({
    clients: sql<number>`count(*)::int`,
    earned: sum(agentReferralsTable.commissionUsdCents),
    sales: sql<number>`count(*) filter (where ${agentReferralsTable.status} = 'simulated')::int`,
  }).from(agentReferralsTable).where(eq(agentReferralsTable.agentId, agent.id));
  res.json({
    code: agent.code,
    active: agent.active,
    commissionPercent: agent.commissionPercent,
    clientsReferred: Number(totals?.clients ?? 0),
    sales: Number(totals?.sales ?? 0),
    commissionUsdCents: Number(totals?.earned ?? 0),
  });
});

router.get("/admin/agents", async (req, res): Promise<void> => {
  const authUser = await requireAdmin(req, res);
  if (!authUser) return;
  const rows = await db.select({
    id: agentsTable.id,
    userId: agentsTable.userId,
    email: usersTable.email,
    businessName: usersTable.businessName,
    code: agentsTable.code,
    active: agentsTable.active,
    commissionPercent: agentsTable.commissionPercent,
    createdAt: agentsTable.createdAt,
    referredClients: count(agentReferralsTable.id),
    demoCheckouts: sql<number>`count(*) filter (where ${agentReferralsTable.status} = 'simulated')::int`,
    demoCommissionUsdCents: sum(agentReferralsTable.commissionUsdCents),
  }).from(agentsTable).innerJoin(usersTable, eq(usersTable.id, agentsTable.userId))
    .leftJoin(agentReferralsTable, eq(agentReferralsTable.agentId, agentsTable.id))
    .groupBy(agentsTable.id, usersTable.id)
    .orderBy(desc(agentsTable.createdAt));
  res.json({ agents: rows });
});

router.post("/admin/agents", async (req, res): Promise<void> => {
  const authUser = await requireAdmin(req, res);
  if (!authUser) return;
  const parsed = createAgentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a valid existing account email." });
    return;
  }
  const [target] = await db.select({ id: usersTable.id, email: usersTable.email })
    .from(usersTable).where(eq(usersTable.email, parsed.data.email.toLowerCase())).limit(1);
  if (!target) {
    res.status(404).json({ error: "Ask this person to create an account first." });
    return;
  }
  const code = `AGENT-${randomBytes(5).toString("hex").toUpperCase()}`;
  const [agent] = await db.insert(agentsTable).values({
    userId: target.id,
    code,
    commissionPercent: 20,
    createdBy: authUser.id,
  }).onConflictDoUpdate({
    target: agentsTable.userId,
    set: { active: true },
  }).returning();
  res.status(201).json(agent);
});

export default router;
