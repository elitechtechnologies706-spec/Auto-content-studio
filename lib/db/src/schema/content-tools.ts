import { createInsertSchema } from "drizzle-zod";
import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { usersTable } from "./identity";
import { contentPiecesTable } from "./content";

export const ideasTable = pgTable(
  "ideas",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    niche: text("niche").notNull(),
    country: text("country").notNull(),
    topic: text("topic").notNull(),
    hook: text("hook").notNull(),
    captionIdea: text("caption_idea").notNull(),
    flowPrompt: text("flow_prompt").notNull(),
    viralScoreEstimate: integer("viral_score_estimate").notNull(),
    status: text("status").notNull().default("NEW"),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("ideas_user_created_idx").on(table.userId, table.createdAt),
    index("ideas_user_status_idx").on(table.userId, table.status),
  ],
);

export const audienceTestsTable = pgTable(
  "audience_tests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    contentPieceId: uuid("content_piece_id")
      .notNull()
      .references(() => contentPiecesTable.id, { onDelete: "cascade" }),
    simulatedViewers: integer("simulated_viewers").notNull().default(100),
    score: integer("score").notNull(),
    topComments: jsonb("top_comments").$type<string[]>().notNull().default([]),
    winningHook: text("winning_hook").notNull(),
    recommendation: text("recommendation").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("audience_tests_user_post_created_idx").on(table.userId, table.contentPieceId, table.createdAt)],
);

export const insertIdeaSchema = createInsertSchema(ideasTable);
export const insertAudienceTestSchema = createInsertSchema(audienceTestsTable);

export type ContentIdea = typeof ideasTable.$inferSelect;
export type NewContentIdea = typeof ideasTable.$inferInsert;
export type AudienceTest = typeof audienceTestsTable.$inferSelect;
