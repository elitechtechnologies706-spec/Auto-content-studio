// Export your models here. Add one export per file
// export * from "./posts";
//
// Each model/table should ideally be split into different files.
// Each model/table should define a Drizzle table, insert schema, and types:
//
//   import { pgTable, text, serial } from "drizzle-orm/pg-core";
//   import { createInsertSchema } from "drizzle-zod";
//   import { z } from "zod/v4";
//
//   export const postsTable = pgTable("posts", {
//     id: serial("id").primaryKey(),
//     title: text("title").notNull(),
//   });
//
//   export const insertPostSchema = createInsertSchema(postsTable).omit({ id: true });
//   export type InsertPost = z.infer<typeof insertPostSchema>;
//   export type Post = typeof postsTable.$inferSelect;

export * from "./identity";
export * from "./content-plans";
export * from "./content";
export * from "./publishing";
export * from "./quality";
export * from "./commerce";
export * from "./approvals";
export * from "./scheduled-posts";
export * from "./flow-prompts";
export * from "./analytics-cache";
export * from "./user-templates";
export * from "./paid-ads";
export * from "./content-tools";
export * from "./support";
export * from "./orders";