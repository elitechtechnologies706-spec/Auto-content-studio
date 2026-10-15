import { createInsertSchema } from "drizzle-zod";
import {
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";
import { contentPiecesTable } from "./content";
import { usersTable } from "./identity";

export const aiJobsTable = pgTable("ai_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  jobType: text("job_type").notNull(),
  provider: text("provider"),
  model: text("model"),
  status: text("status").notNull().default("queued"),
  input: jsonb("input").$type<Record<string, unknown>>().notNull().default({}),
  output: jsonb("output").$type<Record<string, unknown>>(),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export const activityLogsTable = pgTable("activity_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  action: text("action").notNull(),
  entityType: text("entity_type"),
  entityId: uuid("entity_id"),
  message: text("message").notNull(),
  details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const policyChecksTable = pgTable("policy_checks", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  contentPieceId: uuid("content_piece_id").references(
    () => contentPiecesTable.id,
    { onDelete: "set null" },
  ),
  status: text("status").notNull(),
  issues: jsonb("issues").$type<string[]>().notNull().default([]),
  checkedAt: timestamp("checked_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const optimizationLogsTable = pgTable("optimization_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  contentPieceId: uuid("content_piece_id").references(
    () => contentPiecesTable.id,
    { onDelete: "set null" },
  ),
  action: text("action").notNull(),
  rationale: text("rationale").notNull(),
  beforeValue: jsonb("before_value").$type<Record<string, unknown>>(),
  afterValue: jsonb("after_value").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertAiJobSchema = createInsertSchema(aiJobsTable);
export const insertActivityLogSchema = createInsertSchema(activityLogsTable);
export const insertPolicyCheckSchema = createInsertSchema(policyChecksTable);
export const insertOptimizationLogSchema = createInsertSchema(optimizationLogsTable);

export type AiJob = typeof aiJobsTable.$inferSelect;
export type NewAiJob = z.infer<typeof insertAiJobSchema>;
export type ActivityLog = typeof activityLogsTable.$inferSelect;
export type NewActivityLog = z.infer<typeof insertActivityLogSchema>;
export type PolicyCheck = typeof policyChecksTable.$inferSelect;
export type NewPolicyCheck = z.infer<typeof insertPolicyCheckSchema>;
export type OptimizationLog = typeof optimizationLogsTable.$inferSelect;
export type NewOptimizationLog = z.infer<typeof insertOptimizationLogSchema>;
