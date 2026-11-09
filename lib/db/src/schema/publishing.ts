import { createInsertSchema } from "drizzle-zod";
import {
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";
import { contentPiecesTable } from "./content";
import { usersTable } from "./identity";

export const socialAccountsTable = pgTable("social_accounts", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  platform: text("platform").notNull(),
  accountName: text("account_name").notNull(),
  accountId: text("account_id"),
  accessToken: text("access_token"),
  pageId: text("page_id"),
  connectedAt: timestamp("connected_at", { withTimezone: true }),
  status: text("status").notNull().default("manual"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const publishJobsTable = pgTable("publish_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  contentPieceId: uuid("content_piece_id")
    .notNull()
    .references(() => contentPiecesTable.id, { onDelete: "cascade" }),
  socialAccountId: uuid("social_account_id").references(
    () => socialAccountsTable.id,
    { onDelete: "set null" },
  ),
  status: text("status").notNull().default("queued"),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const analyticsTable = pgTable("analytics", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  socialAccountId: uuid("social_account_id").references(
    () => socialAccountsTable.id,
    { onDelete: "set null" },
  ),
  externalPostId: text("external_post_id"),
  contentPieceId: uuid("content_piece_id").references(
    () => contentPiecesTable.id,
    { onDelete: "set null" },
  ),
  recordedAt: timestamp("recorded_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  reach: integer("reach").notNull().default(0),
  views: integer("views").notNull().default(0),
  likes: integer("likes").notNull().default(0),
  comments: integer("comments").notNull().default(0),
  orders: integer("orders").notNull().default(0),
  revenueUgx: integer("revenue_ugx").notNull().default(0),
  whatsappClicks: integer("whatsapp_clicks").notNull().default(0),
  insightsStatus: text("insights_status").notNull().default("pending"),
  insightsNote: text("insights_note"),
  unsupportedMetrics: text("unsupported_metrics").array().notNull().default([]),
  metricsCheckedAt: timestamp("metrics_checked_at", { withTimezone: true }),
  metricsRefreshedAt: timestamp("metrics_refreshed_at", { withTimezone: true }),
  platform: text("platform"),
  status: text("status").notNull().default("PUBLISHED"),
  note: text("note"),
  performanceLabel: text("performance_label"),
  source: text("source").notNull().default("manual"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertSocialAccountSchema = createInsertSchema(socialAccountsTable);
export const insertPublishJobSchema = createInsertSchema(publishJobsTable);
export const insertAnalyticsSchema = createInsertSchema(analyticsTable);

export type SocialAccount = typeof socialAccountsTable.$inferSelect;
export type NewSocialAccount = z.infer<typeof insertSocialAccountSchema>;
export type PublishJob = typeof publishJobsTable.$inferSelect;
export type NewPublishJob = z.infer<typeof insertPublishJobSchema>;
export type Analytics = typeof analyticsTable.$inferSelect;
export type NewAnalytics = z.infer<typeof insertAnalyticsSchema>;
