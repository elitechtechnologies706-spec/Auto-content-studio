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
  const [[user], [recentPost], allPhotos, [agent]] = await Promise.all([
    db.select({ whatsappNumber: usersTable.whatsappNumber, phone: usersTable.phone, createdAt: usersTable.createdAt })
      .from(usersTable).where(eq(usersTable.id, authUser.id)).limit(1),
    db.select({ id: contentPiecesTable.id }).from(contentPiecesTable)
      .where(and(
        eq(contentPiecesTable.userId, authUser.id),
        eq(contentPiecesTable.status, "PUBLISHED"),
        gte(contentPiecesTable.publishedAt, cutoff),
      )).limit(1),
    db.select({ id: mediaAssetsTable.id, objectPath: mediaAssetsTable.objectPath, publicUrl: mediaAssetsTable.publicUrl, mediaType: mediaAssetsTable.mediaType, metadata: mediaAssetsTable.metadata })
      .from(mediaAssetsTable)
      .where(eq(mediaAssetsTable.userId, authUser.id))
      .orderBy(desc(mediaAssetsTable.createdAt)),
    db.select().from(agentsTable).where(eq(agentsTable.userId, authUser.id)).limit(1),
  ]);

  let reminder: { message: string; whatsappUrl: string | null; status: string } | null = null;
  if (user && user.createdAt.getTime() <= cutoff.getTime() && !recentPost) {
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
    businessPhotos: allPhotos.filter((photo) => photo.mediaType.startsWith("image/") && photo.metadata.businessPhoto === true).slice(0, 5).map((photo) => ({
      id: photo.id,
      mediaUrl: photo.publicUrl || `/api/storage${photo.objectPath}`,
      mediaType: photo.mediaType,
    })),
    businessPhotoLimit: 5,
    reminder,
    agent: agent ? { code: agent.code, active: agent.active } : null,
  });
});

router.post("/media-assets/business-photo", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const parsed = z.object({
    objectPath: z.string().min(1).max(600).optional(),
    assetId: z.string().uuid().optional(),
  }).refine((value) => Boolean(value.objectPath || value.assetId)).safeParse(req.body);
  if (!parsed.success || (parsed.data.objectPath && !parsed.data.objectPath.startsWith(`/objects/uploads/${authUser.id}/`))) {
    res.status(400).json({ error: "Choose an image uploaded to this account." });
    return;
  }
  const [asset] = await db.select().from(mediaAssetsTable).where(and(
    eq(mediaAssetsTable.userId, authUser.id),
    parsed.data.assetId
      ? eq(mediaAssetsTable.id, parsed.data.assetId)
      : eq(mediaAssetsTable.objectPath, parsed.data.objectPath!),
  )).limit(1);
  if (!asset || !asset.mediaType.startsWith("image/")) {
    res.status(404).json({ error: "The uploaded image could not be found." });
    return;
  }
  const tagged = asset.metadata.businessPhoto === true;
  if (!tagged) {
    const existing = await db.select({ metadata: mediaAssetsTable.metadata }).from(mediaAssetsTable)
      .where(eq(mediaAssetsTable.userId, authUser.id));
    const countBusinessPhotos = existing.filter((row) => row.metadata.businessPhoto === true).length;
    if (countBusinessPhotos >= 5) {
      res.status(409).json({ error: "Your five saved business photo slots are full." });
      return;
    }
  }
  await db.update(mediaAssetsTable)
    .set({ metadata: { ...asset.metadata, businessPhoto: true } })
    .where(and(eq(mediaAssetsTable.id, asset.id), eq(mediaAssetsTable.userId, authUser.id)));
  res.json({ saved: true });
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
    .values({ userId: agent.userId, agentId: agent.id, clientUserId: authUser.id })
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
