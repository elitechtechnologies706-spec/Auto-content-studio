import { createInsertSchema } from "drizzle-zod";
import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { contentPiecesTable } from "./content";
import { usersTable } from "./identity";

export const scheduledPostsTable = pgTable(
  "scheduled_posts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    contentPieceId: uuid("content_piece_id")
      .notNull()
      .references(() => contentPiecesTable.id, { onDelete: "cascade" }),
    caption: text("caption").notNull(),
    hashtags: jsonb("hashtags").$type<string[]>().notNull().default([]),
    mediaUrl: text("media_url"),
    platform: text("platform").notNull(),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("scheduled"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("scheduled_posts_user_content_platform_unique").on(
      table.userId,
      table.contentPieceId,
      table.platform,
    ),
    index("scheduled_posts_user_time_status_idx").on(
      table.userId,
      table.scheduledAt,
      table.status,
    ),
  ],
);

export const insertScheduledPostSchema = createInsertSchema(scheduledPostsTable);
export type ScheduledPost = typeof scheduledPostsTable.$inferSelect;
export type NewScheduledPost = typeof scheduledPostsTable.$inferInsert;
