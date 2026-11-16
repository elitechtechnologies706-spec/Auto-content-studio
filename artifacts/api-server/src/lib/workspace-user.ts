import { and, eq, sql } from "drizzle-orm";
import {
  activityLogsTable,
  db,
  subscriptionsTable,
  usersTable,
} from "@workspace/db";
import { isAdminEmail } from "./admin-access";

export async function upsertWorkspaceUser(
  userId: string,
  identity: { phone?: string | null; email?: string | null; fullName?: string | null },
): Promise<void> {
  const phone = identity.phone?.trim() || null;
  const email = identity.email?.trim().toLowerCase() || null;
  const fullName = identity.fullName?.trim().slice(0, 100) || null;
  const role = isAdminEmail(email) ? "admin" : "client";
  const updates = {
    ...(phone ? { phone } : {}),
    ...(email ? { email } : {}),
    ...(fullName
      ? { fullName: sql`COALESCE(NULLIF(${usersTable.fullName}, ''), ${fullName})` }
      : {}),
    role,
    updatedAt: new Date(),
  };

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .insert(usersTable)
      .values({ id: userId, phone, email, fullName, role })
      .onConflictDoUpdate({
        target: usersTable.id,
        set: updates,
      })
      .returning({ id: usersTable.id });

    const [subscription] = await tx
      .select({ id: subscriptionsTable.id })
      .from(subscriptionsTable)
      .where(eq(subscriptionsTable.userId, userId))
      .limit(1);

    if (!subscription) {
      await tx.insert(subscriptionsTable).values({ userId });
    }

    if (existing) {
      const [log] = await tx
        .select({ id: activityLogsTable.id })
        .from(activityLogsTable)
        .where(
          and(
            eq(activityLogsTable.userId, userId),
            eq(activityLogsTable.action, "account_created"),
          ),
        )
        .limit(1);
      if (!log) {
        await tx.insert(activityLogsTable).values({
          userId,
          action: "account_created",
          message: "Your Auto Content Studio account is ready.",
        });
      }
    }
  });
}
