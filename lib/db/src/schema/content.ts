import { createInsertSchema } from "drizzle-zod";
import {
  integer,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";
import { contentPlansTable } from "./content-plans";
import { clientsTable, usersTable, type SocialPlatform } from "./identity";

export const contentStatusEnum = pgEnum("content_status", [
  "DRAFT",
  "REVIEW",
  "APPROVED",
  "SCHEDULED",
  "PUBLISHED",
  "REJECTED",
  "FAILED",
]);

export const qualityStatusEnum = pgEnum("quality_status", [
  "READY",
  "HUMAN_REVIEW",
  "BLOCKED",
]);

export const mediaAssetsTable = pgTable("media_assets", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").references(() => clientsTable.id, {
    onDelete: "cascade",
  }),
  objectPath: text("object_path").notNull(),
  publicUrl: text("public_url"),
  publicId: text("public_id"),
  folder: text("folder"),
  mediaType: text("media_type").notNull(),
  provider: text("provider").notNull().default("cloudinary"),
  usedCount: integer("used_count").notNull().default(0),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  cropTemplate: text("crop_template"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const campaignsTable = pgTable("campaigns", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  objective: text("objective").notNull().default("WHATSAPP_LEADS"),
  status: text("status").notNull().default("DRAFT"),
  startsAt: timestamp("starts_at", { withTimezone: true }),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const contentPiecesTable = pgTable("content_pieces", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").references(() => clientsTable.id, {
    onDelete: "set null",
  }),
  campaignId: uuid("campaign_id").references(() => campaignsTable.id, {
    onDelete: "set null",
  }),
  title: text("title").notNull(),
  contentType: text("content_type").notNull(),
  category: text("category"),
  caption: text("caption"),
  hashtags: jsonb("hashtags").$type<string[]>().notNull().default([]),
  platforms: jsonb("platforms").$type<SocialPlatform[]>().notNull().default([]),
  socialAccountIds: uuid("social_account_ids").array(),
  qualityReport: jsonb("quality_report")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  viralScore: integer("viral_score"),
  viralScoreFactors: jsonb("viral_score_factors")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  contentPlanId: uuid("content_plan_id").references(() => contentPlansTable.id, {
    onDelete: "set null",
  }),
  planItemIndex: integer("plan_item_index"),
  mediaAssetIds: jsonb("media_asset_ids").$type<string[]>().notNull().default([]),
  mediaUrl: text("media_url"),
  originalMediaUrl: text("original_url"),
  mediaType: text("media_type"),
  thumbnailUrl: text("thumbnail_url"),
  aiAnalysis: text("ai_analysis"),
  websiteLink: text("website_link"),
  videoUrl: text("video_url"),
  status: contentStatusEnum("status").notNull().default("DRAFT"),
  qualityStatus: qualityStatusEnum("quality_status").notNull().default("HUMAN_REVIEW"),
  whatsappCtaUrl: text("whatsapp_cta_url"),
  ctaText: text("cta_text"),
  qualityScore: integer("quality_score"),
  whatsappClicks: integer("whatsapp_clicks").notNull().default(0),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
}, (table) => [index("content_pieces_user_client_idx").on(table.userId, table.clientId)]);

export const contentVariantsTable = pgTable("content_variants", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  contentPieceId: uuid("content_piece_id")
    .notNull()
    .references(() => contentPiecesTable.id, { onDelete: "cascade" }),
  variantNumber: integer("variant_number").notNull(),
  caption: text("caption").notNull(),
  format: text("format"),
  platform: text("platform"),
  hashtags: jsonb("hashtags").$type<string[]>().notNull().default([]),
  imageUrl: text("image_url"),
  cropTemplate: text("crop_template"),
  qualityStatus: qualityStatusEnum("quality_status").notNull().default("HUMAN_REVIEW"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const insertMediaAssetSchema = createInsertSchema(mediaAssetsTable);
export const insertCampaignSchema = createInsertSchema(campaignsTable);
export const insertContentPieceSchema = createInsertSchema(contentPiecesTable);
export const insertContentVariantSchema = createInsertSchema(contentVariantsTable);

export type MediaAsset = typeof mediaAssetsTable.$inferSelect;
export type NewMediaAsset = z.infer<typeof insertMediaAssetSchema>;
export type Campaign = typeof campaignsTable.$inferSelect;
export type NewCampaign = z.infer<typeof insertCampaignSchema>;
export type ContentPiece = typeof contentPiecesTable.$inferSelect;
export type NewContentPiece = z.infer<typeof insertContentPieceSchema>;
export type ContentVariant = typeof contentVariantsTable.$inferSelect;
export type NewContentVariant = z.infer<typeof insertContentVariantSchema>;
