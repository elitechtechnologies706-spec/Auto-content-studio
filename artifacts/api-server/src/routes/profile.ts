import { eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  GetProfileResponse,
  UpdateProfileBody,
  UpdateProfileResponse,
} from "@workspace/api-zod";
import { activityLogsTable, db, usersTable } from "@workspace/db";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();

router.get("/profile", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, authUser.id))
    .limit(1);
  if (!user) {
    res.status(404).json({ error: "Profile not found." });
    return;
  }

  res.json(GetProfileResponse.parse(user));
});

router.patch("/profile", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const parsed = UpdateProfileBody.safeParse(req.body);
  if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
    res.status(400).json({ error: "Add at least one profile field to update." });
    return;
  }

  const [user] = await db
    .update(usersTable)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(usersTable.id, authUser.id))
    .returning();
  if (!user) {
    res.status(404).json({ error: "Profile not found." });
    return;
  }

  await db.insert(activityLogsTable).values({
    userId: authUser.id,
    action: "profile_updated",
    message: "Business profile updated.",
  });
  res.json(UpdateProfileResponse.parse(user));
});

export default router;
