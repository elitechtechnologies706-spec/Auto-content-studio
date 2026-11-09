import { createInsertSchema } from "drizzle-zod";
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { clientsTable, usersTable } from "./identity";

export const ordersTable = pgTable("orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").references(() => clientsTable.id, { onDelete: "set null" }),
  buyerName: text("buyer_name").notNull(),
  buyerPhone: text("buyer_phone"),
  product: text("product").notNull(),
  amountUgx: integer("amount_ugx").notNull(),
  method: text("method").notNull().default("MoMo"),
  status: text("status").notNull().default("pending"),
  followUpSentAt: timestamp("follow_up_sent_at", { withTimezone: true }),
  postApproved: boolean("post_approved").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("orders_user_created_idx").on(table.userId, table.createdAt),
  index("orders_client_created_idx").on(table.clientId, table.createdAt),
]);

export const insertOrderSchema = createInsertSchema(ordersTable);
export type Order = typeof ordersTable.$inferSelect;
export type NewOrder = typeof ordersTable.$inferInsert;
