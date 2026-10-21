import { createInsertSchema } from "drizzle-zod";
import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { usersTable } from "./identity";

export const userTemplatesTable = pgTable(
  "user_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
    templateKey: text("template_key").notNull(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    content: jsonb("content").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("user_templates_user_created_idx").on(table.userId, table.createdAt)],
);

export const insertUserTemplateSchema = createInsertSchema(userTemplatesTable);
export type UserTemplate = typeof userTemplatesTable.$inferSelect;
