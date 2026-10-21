import { createInsertSchema } from "drizzle-zod";
import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { mediaAssetsTable } from "./content";
import { usersTable } from "./identity";

export const plusSubscriptionsTable = pgTable("plus_subscriptions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  plan: text("plan").notNull().default("plus"),
  stripeStatus: text("stripe_status").notNull().default("inactive"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [uniqueIndex("plus_subscriptions_user_unique").on(table.userId)]);

export const plusWaitlistTable = pgTable("plus_waitlist", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  plan: text("plan").notNull().default("plus"),
  status: text("status").notNull().default("waiting"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("plus_waitlist_user_unique").on(table.userId)]);

export const paidCampaignsTable = pgTable("paid_campaigns", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  mediaAssetId: uuid("media_asset_id").references(() => mediaAssetsTable.id, { onDelete: "set null" }),
  campaignName: text("campaign_name").notNull(),
  platform: text("platform").notNull(),
  objective: text("objective").notNull(),
  dailyBudgetCents: integer("daily_budget_cents").notNull().default(500),
  location: text("location").notNull().default(""),
  targetAudience: text("target_audience").notNull().default(""),
  creative: jsonb("creative").$type<Record<string, unknown>>().notNull().default({}),
  status: text("status").notNull().default("draft"),
  clicks: integer("clicks").notNull().default(0),
  spendCents: integer("spend_cents").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [index("paid_campaigns_user_created_idx").on(table.userId, table.createdAt)]);

export const insertPlusSubscriptionSchema = createInsertSchema(plusSubscriptionsTable);
export const insertPlusWaitlistSchema = createInsertSchema(plusWaitlistTable);
export const insertPaidCampaignSchema = createInsertSchema(paidCampaignsTable);
export type PlusSubscription = typeof plusSubscriptionsTable.$inferSelect;
export type PlusWaitlistItem = typeof plusWaitlistTable.$inferSelect;
export type PaidCampaign = typeof paidCampaignsTable.$inferSelect;
