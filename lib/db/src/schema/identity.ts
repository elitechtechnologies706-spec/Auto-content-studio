import { createInsertSchema } from "drizzle-zod";
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { z } from "zod/v4";

export type BrandBrainDocument = {
  summary: string;
  voice: string;
  audience: string;
  contentPillars: string[];
  guardrails: string[];
};

export const SOCIAL_PLATFORMS = [
  "instagram",
  "facebook",
  "tiktok",
  "linkedin",
  "x",
] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const subscriptionPlanEnum = pgEnum("subscription_plan", [
  "STARTER",
  "GROWTH",
  "PRO",
]);

export const usersTable = pgTable("users", {
  id: uuid("id").primaryKey(),
  phone: text("phone").unique(),
  email: text("email").unique(),
  fullName: text("full_name"),
  role: text("role").notNull().default("client"),
  googleFlowEmail: text("google_flow_email"),
  googleFlowConnected: boolean("google_flow_connected").notNull().default(false),
  postingStreak: integer("posting_streak").notNull().default(0),
  lastPostingDay: text("last_posting_day"),
  whatsappNumber: text("whatsapp_number"),
  approvalWhatsappNumber: text("approval_whatsapp_number"),
  businessName: text("business_name"),
  location: text("location"),
  website1: text("website1"),
  website2: text("website2"),
  logoUrl: text("logo_url"),
  brandColors: jsonb("brand_colors").$type<string[]>().notNull().default([]),
  platforms: jsonb("platforms").$type<SocialPlatform[]>().notNull().default([]),
  defaultSocialAccountIds: uuid("default_social_account_ids").array().notNull().default([]),
  timezone: text("timezone").notNull().default("Africa/Kampala"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const clientsTable = pgTable(
  "clients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    niche: text("niche"),
    services: jsonb("services").$type<string[]>().notNull().default([]),
    brandBrain: jsonb("brand_brain")
      .$type<BrandBrainDocument>()
      .notNull()
      .default({
        summary: "",
        voice: "",
        audience: "",
        contentPillars: [],
        guardrails: [],
      }),
    cloudinaryFolder: text("cloudinary_folder"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("clients_user_name_unique").on(table.userId, table.name),
    index("clients_user_id_idx").on(table.userId),
  ],
);

export const subscriptionsTable = pgTable(
  "subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    plan: subscriptionPlanEnum("plan"),
    status: text("status").notNull().default("free_demo"),
    priceUsdCents: integer("price_usd_cents"),
    demosUsed: integer("demos_used").notNull().default(0),
    demoUnlocked: boolean("demo_unlocked").notNull().default(false),
    referralPostCredits: integer("referral_post_credits").notNull().default(0),
    lifetimeAccess: boolean("lifetime_access").notNull().default(false),
    lifetimeGrantedAt: timestamp("lifetime_granted_at", { withTimezone: true }),
    lifetimeGrantedBy: uuid("lifetime_granted_by").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    currentPeriodStart: timestamp("current_period_start", {
      withTimezone: true,
    }),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [uniqueIndex("subscriptions_user_id_unique").on(table.userId)],
);

export const brandProfilesTable = pgTable(
  "brand_profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    industry: text("industry"),
    tone: text("tone"),
    audience: text("audience"),
    businessDescription: text("business_description"),
    locationDetails: text("location_details"),
    brandBrain: jsonb("brand_brain")
      .$type<BrandBrainDocument>()
      .notNull()
      .default({
        summary: "",
        voice: "",
        audience: "",
        contentPillars: [],
        guardrails: [],
      }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [uniqueIndex("brand_profiles_user_id_unique").on(table.userId)],
);

export const productsTable = pgTable("products", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").references(() => clientsTable.id, {
    onDelete: "set null",
  }),
  name: text("name").notNull(),
  description: text("description"),
  price: numeric("price", { precision: 12, scale: 2 }),
  currency: text("currency"),
  stockQuantity: integer("stock_quantity"),
  imageUrl: text("image_url"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const insertUserSchema = createInsertSchema(usersTable);
export const insertClientSchema = createInsertSchema(clientsTable);
export const insertSubscriptionSchema = createInsertSchema(subscriptionsTable);
export const insertBrandProfileSchema = createInsertSchema(brandProfilesTable);
export const insertProductSchema = createInsertSchema(productsTable);

export type User = typeof usersTable.$inferSelect;
export type NewUser = z.infer<typeof insertUserSchema>;
export type Client = typeof clientsTable.$inferSelect;
export type NewClient = z.infer<typeof insertClientSchema>;
export type Subscription = typeof subscriptionsTable.$inferSelect;
export type NewSubscription = z.infer<typeof insertSubscriptionSchema>;
export type BrandProfile = typeof brandProfilesTable.$inferSelect;
export type NewBrandProfile = z.infer<typeof insertBrandProfileSchema>;
export type Product = typeof productsTable.$inferSelect;
export type NewProduct = z.infer<typeof insertProductSchema>;
