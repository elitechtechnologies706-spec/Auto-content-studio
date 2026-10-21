import { createInsertSchema } from "drizzle-zod";
import {
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { usersTable } from "./identity";

export const flowPromptsTable = pgTable(
  "flow_prompts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    originalPrompt: text("original_prompt").notNull(),
    enhancedPrompt: text("enhanced_prompt").notNull(),
    style: text("style").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("flow_prompts_user_created_idx").on(table.userId, table.createdAt)],
);

export const insertFlowPromptSchema = createInsertSchema(flowPromptsTable);
export type FlowPrompt = typeof flowPromptsTable.$inferSelect;
