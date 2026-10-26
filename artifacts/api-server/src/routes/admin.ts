import { and, asc, count, desc, eq, gte, inArray, lte, sum } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  GetAdminOverviewResponse,
  GetAdminSupportConversationParams,
  GetAdminSupportConversationResponse,
  GetAdminSupportConversationsResponse,
  GetAdminServiceAccessResponse,
  ListAdminActivityResponse,
  ListAdminClientsResponse,
  UpdateAdminClientLifetimeAccessBody,
  UpdateAdminClientLifetimeAccessParams,
  UpdateAdminClientLifetimeAccessResponse,
  UpdateAdminSupportConversationBody,
  UpdateAdminSupportConversationParams,
  UpdateAdminSupportConversationResponse,
  type AdminClient,
} from "@workspace/api-zod";
import {
  activityLogsTable,
  campaignsTable,
  contentPiecesTable,
  db,
  paidCampaignsTable,
  paymentsTable,
  plusWaitlistTable,
  socialAccountsTable,
  supportConversationsTable,
  supportMessagesTable,
  subscriptionsTable,
  usersTable,
} from "@workspace/db";
import { isAdminEmail } from "../lib/admin-access";
import { requireAuthenticatedUser } from "../lib/supabase-auth";
import { statusAfterLifetimeRevocation } from "../lib/subscription-access";

const router: IRouter = Router();
const TRIAL_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

function startOfKampalaMonth(now: Date): Date {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Kampala",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  return new Date(Date.UTC(year, month - 1, 1) - 3 * 60 * 60 * 1000);
}

async function readAdminPaymentSummary(now: Date) {
  try {
    const monthStart = startOfKampalaMonth(now);
    const [totals] = await db
      .select({
        sales: sum(paymentsTable.amountUsdCents),
        count: count(),
      })
      .from(paymentsTable)
      .where(and(gte(paymentsTable.createdAt, monthStart), eq(paymentsTable.status, "SIMULATED_SUCCESS")));
    const payments = await db
      .select({
        id: paymentsTable.id,
        businessName: usersTable.businessName,
        email: usersTable.email,
        plan: paymentsTable.plan,
        amountUsdCents: paymentsTable.amountUsdCents,
        status: paymentsTable.status,
        createdAt: paymentsTable.createdAt,
      })
      .from(paymentsTable)
      .innerJoin(usersTable, eq(usersTable.id, paymentsTable.userId))
      .orderBy(desc(paymentsTable.createdAt))
      .limit(8);
    return {
      billingSchemaReady: true,
      simulatedSalesUsdCents: Number(totals?.sales ?? 0),
      paymentsThisMonth: Number(totals?.count ?? 0),
      recentPayments: payments,
    };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "42P01") {
      return {
        billingSchemaReady: false,
        simulatedSalesUsdCents: 0,
        paymentsThisMonth: 0,
        recentPayments: [],
      };
    }
    throw error;
  }
}

async function readPlusWaitlistCount(): Promise<number> {
  try {
    const [row] = await db.select({ value: count() }).from(plusWaitlistTable);
    return Number(row?.value ?? 0);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "42P01") {
      return 0;
    }
    throw error;
  }
}

async function requireAdmin(req: Parameters<typeof requireAuthenticatedUser>[0], res: Parameters<typeof requireAuthenticatedUser>[1]) {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return null;
  if (!isAdminEmail(authUser.email)) {
    res.status(403).json({ error: "Administrator access is required." });
    return null;
  }
  return authUser;
}

function toAdminSupportConversation(
  row: {
    id: string;
    userId: string;
    status: string;
    lastMessage: string;
    lastMessageRole: string | null;
    createdAt: Date;
    updatedAt: Date;
  },
  owner: { businessName: string | null; email: string | null } | undefined,
) {
  return {
    id: row.id,
    userId: row.userId,
    businessName: owner?.businessName ?? null,
    email: owner?.email ?? null,
    status: row.status,
    lastMessage: row.lastMessage,
    lastMessageRole: row.lastMessageRole,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function adminClient(row: {
  id: string;
  businessName: string | null;
  email: string | null;
  phone: string | null;
  createdAt: Date;
  subscriptionStatus: string | null;
  plan: string | null;
  demosUsed: number | null;
  lifetimeAccess: boolean | null;
  subscriptionCreatedAt: Date | null;
}): AdminClient {
  const trialStart = row.subscriptionCreatedAt ?? row.createdAt;
  return {
    id: row.id,
    businessName: row.businessName,
    email: row.email,
    phone: row.phone,
    isAdmin: isAdminEmail(row.email),
    subscriptionStatus: row.subscriptionStatus ?? "missing",
    plan: row.plan,
    demosUsed: row.demosUsed ?? 0,
    lifetimeAccess: row.lifetimeAccess ?? false,
    trialEndsAt: new Date(trialStart.getTime() + TRIAL_DURATION_MS),
    createdAt: row.createdAt,
  };
}

async function findAdminClient(id: string): Promise<AdminClient | null> {
  const [row] = await db
    .select({
      id: usersTable.id,
      businessName: usersTable.businessName,
      email: usersTable.email,
      phone: usersTable.phone,
      createdAt: usersTable.createdAt,
      subscriptionStatus: subscriptionsTable.status,
      plan: subscriptionsTable.plan,
      demosUsed: subscriptionsTable.demosUsed,
      lifetimeAccess: subscriptionsTable.lifetimeAccess,
      subscriptionCreatedAt: subscriptionsTable.createdAt,
    })
    .from(usersTable)
    .leftJoin(subscriptionsTable, eq(subscriptionsTable.userId, usersTable.id))
    .where(eq(usersTable.id, id))
    .limit(1);

  return row ? adminClient(row) : null;
}

router.get("/admin/overview", async (req, res): Promise<void> => {
  const authUser = await requireAdmin(req, res);
  if (!authUser) return;

  const [
    accounts,
    lifetimeMembers,
    demoAccounts,
    totalPosts,
    drafts,
    awaitingApproval,
    scheduled,
    published,
    failed,
    expiringWithin7Days,
  ] = await Promise.all([
    db.select({ value: count() }).from(usersTable),
    db.select({ value: count() }).from(subscriptionsTable).where(eq(subscriptionsTable.lifetimeAccess, true)),
    db.select({ value: count() }).from(subscriptionsTable).where(eq(subscriptionsTable.status, "free_demo")),
    db.select({ value: count() }).from(contentPiecesTable),
    db.select({ value: count() }).from(contentPiecesTable).where(eq(contentPiecesTable.status, "DRAFT")),
    db.select({ value: count() }).from(contentPiecesTable).where(eq(contentPiecesTable.status, "REVIEW")),
    db.select({ value: count() }).from(contentPiecesTable).where(eq(contentPiecesTable.status, "SCHEDULED")),
    db.select({ value: count() }).from(contentPiecesTable).where(eq(contentPiecesTable.status, "PUBLISHED")),
    db.select({ value: count() }).from(contentPiecesTable).where(eq(contentPiecesTable.status, "FAILED")),
    db.select({ value: count() })
      .from(subscriptionsTable)
      .where(and(
        eq(subscriptionsTable.lifetimeAccess, false),
        inArray(subscriptionsTable.status, ["active", "paid", "trialing"]),
        gte(subscriptionsTable.currentPeriodEnd, new Date()),
        lte(subscriptionsTable.currentPeriodEnd, new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)),
      )),
  ]);
  const [payments, plusWaitlistCount] = await Promise.all([
    readAdminPaymentSummary(new Date()),
    readPlusWaitlistCount(),
  ]);

  res.json(
    GetAdminOverviewResponse.parse({
      accounts: accounts[0]?.value ?? 0,
      lifetimeMembers: lifetimeMembers[0]?.value ?? 0,
      demoAccounts: demoAccounts[0]?.value ?? 0,
      totalPosts: totalPosts[0]?.value ?? 0,
      drafts: drafts[0]?.value ?? 0,
      awaitingApproval: awaitingApproval[0]?.value ?? 0,
      scheduled: scheduled[0]?.value ?? 0,
      published: published[0]?.value ?? 0,
      failed: failed[0]?.value ?? 0,
      simulatedSalesUsdCents: payments.simulatedSalesUsdCents,
      paymentsThisMonth: payments.paymentsThisMonth,
      expiringWithin7Days: expiringWithin7Days[0]?.value ?? 0,
      billingSchemaReady: payments.billingSchemaReady,
      plusWaitlistCount,
      recentPayments: payments.recentPayments,
    }),
  );
});

router.get("/admin/service-access", async (req, res): Promise<void> => {
  const authUser = await requireAdmin(req, res);
  if (!authUser) return;

  const [subscriptions, payments, socialAccounts, campaigns, paidCampaigns] = await Promise.all([
    db
      .select({
        userId: usersTable.id,
        businessName: usersTable.businessName,
        email: usersTable.email,
        plan: subscriptionsTable.plan,
        status: subscriptionsTable.status,
        lifetimeAccess: subscriptionsTable.lifetimeAccess,
        currentPeriodEnd: subscriptionsTable.currentPeriodEnd,
        updatedAt: subscriptionsTable.updatedAt,
      })
      .from(subscriptionsTable)
      .innerJoin(usersTable, eq(usersTable.id, subscriptionsTable.userId))
      .orderBy(desc(subscriptionsTable.updatedAt)),
    db
      .select({
        id: paymentsTable.id,
        userId: usersTable.id,
        businessName: usersTable.businessName,
        email: usersTable.email,
        plan: paymentsTable.plan,
        amountUsdCents: paymentsTable.amountUsdCents,
        currency: paymentsTable.currency,
        status: paymentsTable.status,
        paymentMethod: paymentsTable.paymentMethod,
        paidUntil: paymentsTable.paidUntil,
        createdAt: paymentsTable.createdAt,
      })
      .from(paymentsTable)
      .innerJoin(usersTable, eq(usersTable.id, paymentsTable.userId))
      .orderBy(desc(paymentsTable.createdAt)),
    db
      .select({
        id: socialAccountsTable.id,
        userId: usersTable.id,
        businessName: usersTable.businessName,
        email: usersTable.email,
        platform: socialAccountsTable.platform,
        accountName: socialAccountsTable.accountName,
        status: socialAccountsTable.status,
        connectedAt: socialAccountsTable.connectedAt,
      })
      .from(socialAccountsTable)
      .innerJoin(usersTable, eq(usersTable.id, socialAccountsTable.userId))
      .orderBy(desc(socialAccountsTable.updatedAt)),
    db
      .select({
        id: campaignsTable.id,
        userId: usersTable.id,
        businessName: usersTable.businessName,
        email: usersTable.email,
        name: campaignsTable.name,
        objective: campaignsTable.objective,
        status: campaignsTable.status,
        startsAt: campaignsTable.startsAt,
        endsAt: campaignsTable.endsAt,
        createdAt: campaignsTable.createdAt,
      })
      .from(campaignsTable)
      .innerJoin(usersTable, eq(usersTable.id, campaignsTable.userId))
      .orderBy(desc(campaignsTable.createdAt)),
    db
      .select({
        id: paidCampaignsTable.id,
        userId: usersTable.id,
        businessName: usersTable.businessName,
        email: usersTable.email,
        campaignName: paidCampaignsTable.campaignName,
        platform: paidCampaignsTable.platform,
        objective: paidCampaignsTable.objective,
        status: paidCampaignsTable.status,
        dailyBudgetCents: paidCampaignsTable.dailyBudgetCents,
        clicks: paidCampaignsTable.clicks,
        spendCents: paidCampaignsTable.spendCents,
        createdAt: paidCampaignsTable.createdAt,
      })
      .from(paidCampaignsTable)
      .innerJoin(usersTable, eq(usersTable.id, paidCampaignsTable.userId))
      .orderBy(desc(paidCampaignsTable.createdAt)),
  ]);

  res.json(GetAdminServiceAccessResponse.parse({
    subscriptions,
    payments,
    socialAccounts,
    campaigns,
    paidCampaigns,
  }));
});

router.get("/admin/support/conversations", async (req, res): Promise<void> => {
  const authUser = await requireAdmin(req, res);
  if (!authUser) return;

  const conversationRows = await db
    .select({
      id: supportConversationsTable.id,
      userId: supportConversationsTable.userId,
      status: supportConversationsTable.status,
      lastMessage: supportConversationsTable.lastMessage,
      lastMessageRole: supportConversationsTable.lastMessageRole,
      createdAt: supportConversationsTable.createdAt,
      updatedAt: supportConversationsTable.updatedAt,
    })
    .from(supportConversationsTable)
    .orderBy(desc(supportConversationsTable.updatedAt));
  const userIds = [...new Set(conversationRows.map((conversation) => conversation.userId))];
  const owners = userIds.length
    ? await db
      .select({ id: usersTable.id, businessName: usersTable.businessName, email: usersTable.email })
      .from(usersTable)
      .where(inArray(usersTable.id, userIds))
    : [];
  const ownersById = new Map(owners.map((owner) => [owner.id, owner]));
  res.json(GetAdminSupportConversationsResponse.parse({
    conversations: conversationRows.map((row) => toAdminSupportConversation(row, ownersById.get(row.userId))),
  }));
});

async function readAdminSupportConversation(conversationId: string) {
  const [row] = await db
    .select({
      id: supportConversationsTable.id,
      userId: supportConversationsTable.userId,
      status: supportConversationsTable.status,
      lastMessage: supportConversationsTable.lastMessage,
      lastMessageRole: supportConversationsTable.lastMessageRole,
      createdAt: supportConversationsTable.createdAt,
      updatedAt: supportConversationsTable.updatedAt,
    })
    .from(supportConversationsTable)
    .where(eq(supportConversationsTable.id, conversationId))
    .limit(1);
  if (!row) return null;

  const [[owner], messages] = await Promise.all([
    db
      .select({ id: usersTable.id, businessName: usersTable.businessName, email: usersTable.email })
      .from(usersTable)
      .where(eq(usersTable.id, row.userId))
      .limit(1),
    db
      .select({
        id: supportMessagesTable.id,
        role: supportMessagesTable.role,
        content: supportMessagesTable.content,
        createdAt: supportMessagesTable.createdAt,
      })
      .from(supportMessagesTable)
      .where(and(
        eq(supportMessagesTable.conversationId, row.id),
        eq(supportMessagesTable.userId, row.userId),
      ))
      .orderBy(asc(supportMessagesTable.createdAt)),
  ]);
  return {
    conversation: toAdminSupportConversation(row, owner),
    messages,
  };
}

router.get("/admin/support/conversations/:conversationId", async (req, res): Promise<void> => {
  const authUser = await requireAdmin(req, res);
  if (!authUser) return;
  const params = GetAdminSupportConversationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "Conversation ID is invalid." });
    return;
  }
  const data = await readAdminSupportConversation(params.data.conversationId);
  if (!data) {
    res.status(404).json({ error: "Support conversation not found." });
    return;
  }
  res.json(GetAdminSupportConversationResponse.parse(data));
});

router.patch("/admin/support/conversations/:conversationId", async (req, res): Promise<void> => {
  const authUser = await requireAdmin(req, res);
  if (!authUser) return;
  const params = UpdateAdminSupportConversationParams.safeParse(req.params);
  const body = UpdateAdminSupportConversationBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Conversation ID or status is invalid." });
    return;
  }
  const updated = await db.update(supportConversationsTable).set({
    status: body.data.status,
    updatedAt: new Date(),
  }).where(eq(supportConversationsTable.id, params.data.conversationId)).returning();
  if (!updated[0]) {
    res.status(404).json({ error: "Support conversation not found." });
    return;
  }
  const data = await readAdminSupportConversation(params.data.conversationId);
  if (!data) {
    res.status(404).json({ error: "Support conversation not found." });
    return;
  }
  res.json(UpdateAdminSupportConversationResponse.parse({ conversation: data.conversation }));
});

router.get("/admin/activity", async (req, res): Promise<void> => {
  const authUser = await requireAdmin(req, res);
  if (!authUser) return;

  const activity = await db
    .select({
      id: activityLogsTable.id,
      accountId: usersTable.id,
      businessName: usersTable.businessName,
      email: usersTable.email,
      action: activityLogsTable.action,
      message: activityLogsTable.message,
      createdAt: activityLogsTable.createdAt,
    })
    .from(activityLogsTable)
    .innerJoin(usersTable, eq(activityLogsTable.userId, usersTable.id))
    .orderBy(desc(activityLogsTable.createdAt))
    .limit(30);

  res.json(ListAdminActivityResponse.parse({ activity }));
});

router.get("/admin/clients", async (req, res): Promise<void> => {
  const authUser = await requireAdmin(req, res);
  if (!authUser) return;

  const rows = await db
    .select({
      id: usersTable.id,
      businessName: usersTable.businessName,
      email: usersTable.email,
      phone: usersTable.phone,
      createdAt: usersTable.createdAt,
      subscriptionStatus: subscriptionsTable.status,
      plan: subscriptionsTable.plan,
      demosUsed: subscriptionsTable.demosUsed,
      lifetimeAccess: subscriptionsTable.lifetimeAccess,
      subscriptionCreatedAt: subscriptionsTable.createdAt,
    })
    .from(usersTable)
    .leftJoin(subscriptionsTable, eq(subscriptionsTable.userId, usersTable.id))
    .orderBy(desc(usersTable.createdAt));

  res.json(ListAdminClientsResponse.parse({ clients: rows.map(adminClient) }));
});

router.patch("/admin/clients/:clientId/lifetime-access", async (req, res): Promise<void> => {
  const authUser = await requireAdmin(req, res);
  if (!authUser) return;

  const params = UpdateAdminClientLifetimeAccessParams.safeParse(req.params);
  const body = UpdateAdminClientLifetimeAccessBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "The client or lifetime access value is invalid." });
    return;
  }
  if (params.data.clientId === authUser.id) {
    res.status(403).json({ error: "Administrators cannot grant lifetime access to their own account." });
    return;
  }

  try {
    const [target] = await db
      .select({
        id: usersTable.id,
        businessName: usersTable.businessName,
      })
      .from(usersTable)
      .where(eq(usersTable.id, params.data.clientId))
      .limit(1);
    if (!target) {
      res.status(404).json({ error: "Client account not found." });
      return;
    }

    const [current] = await db
      .select({
        lifetimeAccess: subscriptionsTable.lifetimeAccess,
        status: subscriptionsTable.status,
        currentPeriodEnd: subscriptionsTable.currentPeriodEnd,
      })
      .from(subscriptionsTable)
      .where(eq(subscriptionsTable.userId, target.id))
      .limit(1);
    const changed = (current?.lifetimeAccess ?? false) !== body.data.lifetimeAccess;
    const timestamp = body.data.lifetimeAccess ? new Date() : null;
    const status =
      !body.data.lifetimeAccess && current?.lifetimeAccess
        ? statusAfterLifetimeRevocation(current, new Date())
        : current?.status ?? "free_demo";

    await db.transaction(async (tx) => {
      await tx
        .insert(subscriptionsTable)
        .values({
          userId: target.id,
          status,
          lifetimeAccess: body.data.lifetimeAccess,
          lifetimeGrantedAt: timestamp,
          lifetimeGrantedBy: body.data.lifetimeAccess ? authUser.id : null,
        })
        .onConflictDoUpdate({
          target: subscriptionsTable.userId,
          set: {
            status,
            lifetimeAccess: body.data.lifetimeAccess,
            lifetimeGrantedAt: timestamp,
            lifetimeGrantedBy: body.data.lifetimeAccess ? authUser.id : null,
            updatedAt: new Date(),
          },
        });

      if (changed) {
        const action = body.data.lifetimeAccess
          ? "lifetime_access_granted"
          : "lifetime_access_removed";
        const business = target.businessName?.trim() || "client account";
        const verb = body.data.lifetimeAccess ? "granted to" : "removed from";
        const message = `Lifetime access ${verb} ${business}.`;
        await tx.insert(activityLogsTable).values([
          { userId: target.id, action, message },
          { userId: authUser.id, action, message },
        ]);
      }
    });

    const updated = await findAdminClient(target.id);
    if (!updated) {
      res.status(404).json({ error: "Client account not found." });
      return;
    }
    res.json(UpdateAdminClientLifetimeAccessResponse.parse(updated));
  } catch (error) {
    req.log.error({ err: error }, "Admin lifetime access update failed");
    res.status(500).json({ error: "Lifetime access could not be updated." });
  }
});

export default router;
