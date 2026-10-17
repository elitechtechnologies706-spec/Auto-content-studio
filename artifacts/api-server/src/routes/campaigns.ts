import { desc, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { z } from "zod/v4";
import {
  type CampaignItem,
  CreateCampaignBody,
} from "@workspace/api-zod";
import { campaignsTable, db } from "@workspace/db";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();

const campaignItemSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  objective: z.string(),
  status: z.string(),
  startsAt: z.date().nullable(),
  endsAt: z.date().nullable(),
  createdAt: z.date(),
});

function toCampaignItem(campaign: typeof campaignsTable.$inferSelect) {
  return campaignItemSchema.parse({
    id: campaign.id,
    name: campaign.name,
    objective: campaign.objective,
    status: campaign.status,
    startsAt: campaign.startsAt,
    endsAt: campaign.endsAt,
    createdAt: campaign.createdAt,
  }) satisfies CampaignItem;
}

router.get("/campaigns", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const campaigns = await db
    .select()
    .from(campaignsTable)
    .where(eq(campaignsTable.userId, authUser.id))
    .orderBy(desc(campaignsTable.createdAt))
    .limit(200);

  res.json(campaigns.map(toCampaignItem));
});

router.post("/campaigns", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const parsed = CreateCampaignBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a campaign name and choose an objective." });
    return;
  }

  const startsAt = new Date();
  const endsAt = new Date(startsAt.getTime() + 7 * 24 * 60 * 60 * 1000);
  const [campaign] = await db
    .insert(campaignsTable)
    .values({
      userId: authUser.id,
      name: parsed.data.name.trim(),
      objective: parsed.data.objective,
      status: "ACTIVE",
      startsAt,
      endsAt,
    })
    .returning();

  res.status(201).json(toCampaignItem(campaign));
});

export default router;
