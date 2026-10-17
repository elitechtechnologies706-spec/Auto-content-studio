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
import { z } from "zod/v4";
import { subscriptionPlanEnum, usersTable } from "./identity";

export const paymentsTable = pgTable(
  "payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    plan: subscriptionPlanEnum("plan").notNull(),
    amountUsdCents: integer("amount_usd_cents").notNull(),
    currency: text("currency").notNull().default("USD"),
    status: text("status").notNull(),
    paymentMethod: text("payment_method").notNull().default("DEMO_MODE"),
    paidUntil: timestamp("paid_until", { withTimezone: true }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("payments_user_created_idx").on(table.userId, table.createdAt),
    index("payments_created_idx").on(table.createdAt),
  ],
);

export const referralCodesTable = pgTable(
  "referral_codes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("referral_codes_user_unique").on(table.userId),
    uniqueIndex("referral_codes_code_unique").on(table.code),
  ],
);

export const referralsTable = pgTable(
  "referrals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    referrerUserId: uuid("referrer_user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    referredUserId: uuid("referred_user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("pending"),
    rewardMonths: integer("reward_months").notNull().default(1),
    rewardGrantedAt: timestamp("reward_granted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("referrals_referred_user_unique").on(table.referredUserId),
    index("referrals_referrer_status_idx").on(table.referrerUserId, table.status),
  ],
);

export const insertPaymentSchema = createInsertSchema(paymentsTable);
export const insertReferralCodeSchema = createInsertSchema(referralCodesTable);
export const insertReferralSchema = createInsertSchema(referralsTable);
export type Payment = typeof paymentsTable.$inferSelect;
export type NewPayment = z.infer<typeof insertPaymentSchema>;
export type Referral = typeof referralsTable.$inferSelect;
