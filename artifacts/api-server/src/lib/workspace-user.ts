import { and, eq } from "drizzle-orm";
import {
  activityLogsTable,
  db,
  subscriptionsTable,
  usersTable,
} from "@workspace/db";

export async function upsertWorkspaceUser(
  userId: string,
  identity: { phone?: string | null; email?: string | null },
): Promise<void> {
  const email = identity.email?.trim().toLowerCase() || null;
  const updates = {
    ...(identity.phone ? { phone: identity.phone } : {}),
    ...(email ? { email } : {}),
    updatedAt: new Date(),
  };

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .insert(usersTable)
      .values({ id: userId, phone: identity.phone ?? null, email })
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
