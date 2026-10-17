import { desc, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  ListAdminClientsResponse,
  UpdateAdminClientLifetimeAccessBody,
  UpdateAdminClientLifetimeAccessParams,
  UpdateAdminClientLifetimeAccessResponse,
  type AdminClient,
} from "@workspace/api-zod";
import {
  activityLogsTable,
  db,
  subscriptionsTable,
  usersTable,
} from "@workspace/db";
import { isAdminEmail } from "../lib/admin-access";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();
const TRIAL_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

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
    subscriptionStatus: row.subscriptionStatus ?? "missing",
    plan: row.plan,
    demosUsed: row.demosUsed ?? 0,
    lifetimeAccess: row.lifetimeAccess ?? false,
    trialEndsAt: new Date(trialStart.getTime() + TRIAL_DURATION_MS).toISOString(),
    createdAt: row.createdAt.toISOString(),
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

router.get("/admin/clients", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  if (!isAdminEmail(authUser.email)) {
    res.status(403).json({ error: "Administrator access is required." });
    return;
  }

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
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  if (!isAdminEmail(authUser.email)) {
    res.status(403).json({ error: "Administrator access is required." });
    return;
  }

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
      .select({ lifetimeAccess: subscriptionsTable.lifetimeAccess })
      .from(subscriptionsTable)
      .where(eq(subscriptionsTable.userId, target.id))
      .limit(1);
    const changed = (current?.lifetimeAccess ?? false) !== body.data.lifetimeAccess;
    const timestamp = body.data.lifetimeAccess ? new Date() : null;

    await db.transaction(async (tx) => {
      await tx
        .insert(subscriptionsTable)
        .values({
          userId: target.id,
          lifetimeAccess: body.data.lifetimeAccess,
          lifetimeGrantedAt: timestamp,
          lifetimeGrantedBy: body.data.lifetimeAccess ? authUser.id : null,
        })
        .onConflictDoUpdate({
          target: subscriptionsTable.userId,
          set: {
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
