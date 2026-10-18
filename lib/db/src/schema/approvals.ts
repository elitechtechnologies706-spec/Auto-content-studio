import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { contentPiecesTable } from "./content";
import { usersTable } from "./identity";

export const whatsappApprovalRequestsTable = pgTable(
  "whatsapp_approval_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    contentPieceId: uuid("content_piece_id")
      .notNull()
      .references(() => contentPiecesTable.id, { onDelete: "cascade" }),
    recipientPhone: text("recipient_phone").notNull(),
    outboundMessageId: text("outbound_message_id"),
    inboundMessageId: text("inbound_message_id"),
    status: text("status").notNull().default("pending"),
    replyText: text("reply_text"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
  },
  (table) => [
    index("whatsapp_approval_user_post_idx").on(table.userId, table.contentPieceId),
    uniqueIndex("whatsapp_approval_outbound_message_unique").on(table.outboundMessageId),
    uniqueIndex("whatsapp_approval_inbound_message_unique").on(table.inboundMessageId),
  ],
);
