import { createInsertSchema } from "drizzle-zod";
import { jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { z } from "zod/v4";
import { usersTable } from "./identity";

export type ContentPlanItem = {
  day: number;
  category: string;
  topic: string;
  objective: string;
  callToAction: string;
  caption?: string;
  hashtags?: string[];
  bestTime?: "09:00" | "13:00" | "18:00";
  scheduledDate?: string;
  contentFormat?: "IMAGE" | "VIDEO" | "TEXT";
  mediaAssetId?: string | null;
  mediaUrl?: string | null;
  mediaType?: string | null;
  cropTemplate?: string | null;
};

export const contentPlansTable = pgTable("content_plans", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  summary: text("summary").notNull(),
  items: jsonb("items").$type<ContentPlanItem[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertContentPlanSchema = createInsertSchema(contentPlansTable);

export type ContentPlan = typeof contentPlansTable.$inferSelect;
export type NewContentPlan = z.infer<typeof insertContentPlanSchema>;
