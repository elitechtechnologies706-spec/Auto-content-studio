import { createInsertSchema } from "drizzle-zod";
import { jsonb, pgTable, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { usersTable } from "./identity";

export type AnalyticsDashboardSnapshot = {
  totals: { views: number; likes: number; followers: number; posts: number };
  followerMessage: string;
  viewsByDay: Array<{ day: string; views: number }>;
  engagementByDay: Array<{ day: string; likes: number; comments: number }>;
  bestHours: Array<{ day: number; hour: number; likes: number }>;
  topPosts: Array<{
    id: string;
    title: string;
    caption: string;
    platform: string;
    mediaUrl: string | null;
    views: number;
    likes: number;
    comments: number;
  }>;
  insight: string;
  generatedAt: string;
};

export const analyticsCacheTable = pgTable(
  "analytics_cache",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
    snapshot: jsonb("snapshot").$type<AnalyticsDashboardSnapshot>().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("analytics_cache_user_unique").on(table.userId)],
);

export const insertAnalyticsCacheSchema = createInsertSchema(analyticsCacheTable);
export type AnalyticsCache = typeof analyticsCacheTable.$inferSelect;
