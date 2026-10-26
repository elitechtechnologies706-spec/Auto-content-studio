import { createInsertSchema } from "drizzle-zod";
import {
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { usersTable } from "./identity";

export const supportConversationsTable = pgTable(
  "support_conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("open"),
    lastMessage: text("last_message").notNull().default(""),
    lastMessageRole: text("last_message_role"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("support_conversations_user_unique").on(table.userId),
    index("support_conversations_status_updated_idx").on(table.status, table.updatedAt),
  ],
);

export const supportMessagesTable = pgTable(
  "support_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => supportConversationsTable.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    content: text("content").notNull(),
    clientMessageId: text("client_message_id"),
    replyToClientMessageId: text("reply_to_client_message_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("support_messages_conversation_created_idx").on(table.conversationId, table.createdAt),
    uniqueIndex("support_messages_client_message_unique").on(table.conversationId, table.clientMessageId),
    uniqueIndex("support_messages_reply_unique").on(table.conversationId, table.replyToClientMessageId),
  ],
);

export const insertSupportConversationSchema = createInsertSchema(supportConversationsTable);
export const insertSupportMessageSchema = createInsertSchema(supportMessagesTable);
export type SupportConversation = typeof supportConversationsTable.$inferSelect;
export type SupportMessage = typeof supportMessagesTable.$inferSelect;
