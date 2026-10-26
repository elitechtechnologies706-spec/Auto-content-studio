import { and, count, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  InitializeClientsResponse,
  CreateClientBody,
  CreateClientResponse,
  GenerateClientWeekParams,
  GenerateClientWeekResponse,
  ListClientPostsParams,
  ListClientPostsResponse,
  ListClientsResponse,
} from "@workspace/api-zod";
import {
  analyticsTable,
  brandProfilesTable,
  clientsTable,
  contentPiecesTable,
  db,
  subscriptionsTable,
  usersTable,
  type BrandBrainDocument,
} from "@workspace/db";
import { toPostResponse } from "../lib/content-response";
import { requireAuthenticatedUser } from "../lib/supabase-auth";
import { generateClientBrandBrain, generatePost } from "../lib/content-generation";
import { createClientCloudinaryFolders, cloudinaryClientFolder, getCloudinaryConfig } from "../lib/cloudinary";
import { getContentAccess, TRIAL_DURATION_MS, monthlyPostLimit, kampalaMonthStart } from "../lib/subscription-access";
import { isAdminEmail } from "../lib/admin-access";
import { selectPostPlatforms } from "../lib/platforms";
import { logger } from "../lib/logger";
import {
  selectSupabaseRestRows,
  withSupabaseRestFallback,
  type DataReadDiagnostic,
} from "../lib/supabase-rest";

const router: IRouter = Router();
const STARTER_CLIENT_NAMES = [
  "Nile Eats",
  "Kampala Coffee Co",
  "Pearl Logistics",
  "Safari Goods",
] as const;

function normalizeClientResponse(clients: Array<typeof clientsTable.$inferSelect>) {
  return clients.map((client) => ({
    ...client,
    niche: client.niche ?? null,
    services: client.services ?? [],
    brandBrain: client.brandBrain ?? {
      summary: "",
      voice: "",
      audience: "",
      contentPillars: [],
      guardrails: [],
    },
    cloudinaryFolder: client.cloudinaryFolder ?? null,
  }));
}

function clientFromSupabaseRest(row: Record<string, unknown>): typeof clientsTable.$inferSelect {
  const defaultBrandBrain: BrandBrainDocument = {
    summary: "",
    voice: "",
    audience: "",
    contentPillars: [],
    guardrails: [],
  };
  const brandBrain = row.brand_brain && typeof row.brand_brain === "object" && !Array.isArray(row.brand_brain)
    ? row.brand_brain as BrandBrainDocument
    : defaultBrandBrain;
  const createdAt = new Date(String(row.created_at));
  const updatedAt = new Date(String(row.updated_at ?? row.created_at));
  if (Number.isNaN(createdAt.getTime()) || Number.isNaN(updatedAt.getTime())) {
    throw new Error("Invalid client timestamp");
  }

  return {
    id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name),
    niche: typeof row.niche === "string" ? row.niche : null,
    services: Array.isArray(row.services)
      ? row.services.filter((service): service is string => typeof service === "string")
      : [],
    brandBrain,
    cloudinaryFolder: typeof row.cloudinary_folder === "string" ? row.cloudinary_folder : null,
    createdAt,
    updatedAt,
  };
}

router.get(["/clients", "/workspaces"], async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const diagnostics: DataReadDiagnostic[] = [];
  const clients = await withSupabaseRestFallback(
    async () => {
      const rows = await selectSupabaseRestRows(
        "clients",
        { user_id: `eq.${authUser.id}`, order: "created_at.asc" },
        req.log,
        fetch,
        process.env,
        diagnostics,
      );
      if (!rows) return null;
      return ListClientsResponse.parse(
        normalizeClientResponse(rows.map(clientFromSupabaseRest)),
      );
    },
    async () => {
      const rows = await db
        .select()
        .from(clientsTable)
        .where(eq(clientsTable.userId, authUser.id))
        .orderBy(clientsTable.createdAt);
      return ListClientsResponse.parse(normalizeClientResponse(rows));
    },
    req.log,
    diagnostics,
  );

  if (!clients) {
    res.status(503).json({
      error: "Client workspaces could not be loaded.",
      diagnostics,
    });
    return;
  }
  res.json(clients);
});

router.post("/clients/initialize", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const existing = await db
    .select()
    .from(clientsTable)
    .where(eq(clientsTable.userId, authUser.id))
    .orderBy(clientsTable.createdAt);
  const existingNames = new Set(existing.map((client) => client.name));
  const missingNames = STARTER_CLIENT_NAMES.filter((name) => !existingNames.has(name));
  if (missingNames.length > 0) {
    await db
      .insert(clientsTable)
      .values(missingNames.map((name) => ({ userId: authUser.id, name })))
      .onConflictDoNothing();
  }

  let clients = await db
    .select()
    .from(clientsTable)
    .where(eq(clientsTable.userId, authUser.id))
    .orderBy(clientsTable.createdAt);
  for (const client of clients) {
    if (client.cloudinaryFolder) continue;
    const folder = cloudinaryClientFolder(client.name, client.id);
    if (getCloudinaryConfig()) {
      try {
        await createClientCloudinaryFolders(client.name, client.id);
      } catch (error) {
        logger.warn({ err: error, userId: authUser.id, clientId: client.id }, "Starter client media folders could not be created");
      }
    }
    await db.update(clientsTable)
      .set({ cloudinaryFolder: folder })
      .where(and(eq(clientsTable.id, client.id), eq(clientsTable.userId, authUser.id)));
  }
  clients = await db.select().from(clientsTable)
    .where(eq(clientsTable.userId, authUser.id))
    .orderBy(clientsTable.createdAt);
  res.json(InitializeClientsResponse.parse(normalizeClientResponse(clients)));
});

router.post("/clients", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  if (!authUser.isAdmin) {
    res.status(403).json({ error: "Only administrators can add client workspaces." });
    return;
  }
  const parsed = CreateClientBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter the business name, niche, and at least one service." });
    return;
  }
  const name = parsed.data.name.trim();
  const niche = parsed.data.niche.trim();
  const services = [...new Set(parsed.data.services.map((service) => service.trim()).filter(Boolean))];
  if (!name || !niche || services.length === 0) {
    res.status(400).json({ error: "Enter the business name, niche, and at least one service." });
    return;
  }
  const generated = await generateClientBrandBrain({ businessName: name, niche, services });
  try {
    const [client] = await db.insert(clientsTable).values({
      userId: authUser.id,
      name,
      niche,
      services,
      brandBrain: generated.brandBrain,
    }).returning();
    if (!client) throw new Error("The client could not be saved.");
    const folder = cloudinaryClientFolder(client.name, client.id);
    if (getCloudinaryConfig()) {
      try {
        await createClientCloudinaryFolders(client.name, client.id);
      } catch (error) {
        logger.warn({ err: error, userId: authUser.id, clientId: client.id }, "Client media folders could not be created");
      }
    }
    await db.update(clientsTable).set({ cloudinaryFolder: folder })
      .where(and(eq(clientsTable.id, client.id), eq(clientsTable.userId, authUser.id)));
    res.status(201).json(CreateClientResponse.parse({
      id: client.id,
      name: client.name,
      niche: client.niche,
      services: client.services,
      brandBrain: client.brandBrain,
      createdAt: client.createdAt,
    }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/unique|duplicate/i.test(message)) {
      res.status(409).json({ error: "A client with this business name already exists." });
      return;
    }
    req.log.error({ err: error, userId: authUser.id }, "Client could not be created");
    res.status(500).json({ error: "The client could not be saved." });
  }
});

router.post("/clients/:clientId/generate-week", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const params = GenerateClientWeekParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "The client ID is invalid." });
    return;
  }
  const [client] = await db.select().from(clientsTable)
    .where(eq(clientsTable.id, params.data.clientId)).limit(1);
  if (!client) {
    res.status(404).json({ error: "Client not found." });
    return;
  }
  if (client.userId !== authUser.id) {
    res.status(403).json({ error: "You cannot generate posts for another workspace's client." });
    return;
  }
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, authUser.id)).limit(1);
  if (!user) {
    res.status(404).json({ error: "Profile not found." });
    return;
  }
  const [subscription] = await db.select().from(subscriptionsTable)
    .where(eq(subscriptionsTable.userId, authUser.id)).limit(1);
  const adminOwnAccount = authUser.isAdmin === true && authUser.actorId === authUser.id;
  const access = getContentAccess(subscription, new Date(), adminOwnAccount);
  if (!access.allowed) {
    res.status(402).json({ error: "Your current plan does not allow new posts. Review Billing to continue." });
    return;
  }

  let allowedCount = 7;
  let demoReserved = false;
  if (!adminOwnAccount && !subscription?.lifetimeAccess) {
    const isActivePaid = ["active", "paid", "trialing"].includes(subscription?.status ?? "") &&
      Boolean(subscription?.currentPeriodEnd && subscription.currentPeriodEnd > new Date());
    const trialActive = subscription?.status === "free_demo" &&
      new Date().getTime() - (subscription.createdAt?.getTime() ?? 0) <= TRIAL_DURATION_MS;
    if (trialActive) {
      const [reservation] = await db.update(subscriptionsTable)
        .set({ demosUsed: sql`${subscriptionsTable.demosUsed} + 1`, updatedAt: new Date() })
        .where(and(
          eq(subscriptionsTable.userId, authUser.id),
          eq(subscriptionsTable.status, "free_demo"),
          lt(subscriptionsTable.demosUsed, 1),
        )).returning({ userId: subscriptionsTable.userId });
      if (!reservation) {
        res.status(402).json({ error: "Your free post has already been used. Choose a plan to create more content." });
        return;
      }
      demoReserved = true;
      allowedCount = 1;
    } else if (!isActivePaid) {
      res.status(402).json({ error: "Your access has expired. Review Billing to continue creating content." });
      return;
    } else {
      const planLimit = monthlyPostLimit(subscription?.plan);
      if (planLimit !== null) {
        const [monthly] = await db.select({ value: count() }).from(contentPiecesTable)
          .where(and(
            eq(contentPiecesTable.userId, authUser.id),
            gte(contentPiecesTable.createdAt, kampalaMonthStart()),
          ));
        allowedCount = Math.max(0, Math.min(7, planLimit - Number(monthly?.value ?? 0)));
      }
      if (allowedCount === 0) {
        res.status(402).json({ error: "This plan's monthly post limit has been reached." });
        return;
      }
    }
  }

  const categories = [
    "Educational", "Promotional", "Behind the scenes", "Engagement",
    "Product", "Tips", "Call to action",
  ];
  const topics = categories.map((category, index) => {
    const service = client.services[index % Math.max(client.services.length, 1)] || client.niche || "your service";
    return `${category}: ${service}`;
  });
  const [brand] = await db.select().from(brandProfilesTable)
    .where(eq(brandProfilesTable.userId, authUser.id)).limit(1);
  const created = [];
  let configured = true;
  try {
    for (let index = 0; index < allowedCount; index += 1) {
      const category = categories[index]!;
      const result = await generatePost({
        userId: authUser.id,
        clientId: client.id,
        brandBrain: client.brandBrain,
        brandProfile: {
          industry: client.niche,
          tone: null,
          audience: null,
          businessDescription: client.services.join(", "),
          locationDetails: user.location,
        },
        businessName: client.name,
        logoUrl: user.logoUrl,
        brandColors: user.brandColors,
        location: user.location,
        whatsappNumber: user.whatsappNumber || user.phone,
        website1: user.website1,
        website2: user.website2,
        topic: topics[index]!,
        categoryHint: category,
        platforms: selectPostPlatforms(undefined, user.platforms ?? []),
        ...(brand ? { brandProfile: {
          industry: client.niche || brand.industry,
          tone: brand.tone,
          audience: brand.audience,
          businessDescription: client.services.join(", ") || brand.businessDescription,
          locationDetails: brand.locationDetails || user.location,
        } } : {}),
      });
      if (result.generationWarning) configured = false;
      created.push(toPostResponse(result.post));
    }
  } catch (error) {
    if (demoReserved && created.length === 0) {
      await db.update(subscriptionsTable)
        .set({ demosUsed: sql`greatest(${subscriptionsTable.demosUsed} - 1, 0)`, updatedAt: new Date() })
        .where(eq(subscriptionsTable.userId, authUser.id));
    }
    req.log.error({ err: error, userId: authUser.id, clientId: client.id }, "Weekly content generation stopped");
  }
  res.status(created.length ? 201 : 500).json(GenerateClientWeekResponse.parse({
    configured: created.length > 0 && configured,
    postsCreated: created.length,
    posts: created,
  }));
});

router.get("/clients/:clientId/posts", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const params = ListClientPostsParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "The client ID is invalid." });
    return;
  }
  const [client] = await db
    .select({ userId: clientsTable.userId })
    .from(clientsTable)
    .where(eq(clientsTable.id, params.data.clientId))
    .limit(1);
  if (!client) {
    res.status(404).json({ error: "Client not found." });
    return;
  }
  if (client.userId !== authUser.id) {
    res.status(403).json({ error: "You cannot view another workspace's client posts." });
    return;
  }

  const posts = await db
    .select()
    .from(contentPiecesTable)
    .where(
      and(
        eq(contentPiecesTable.userId, authUser.id),
        eq(contentPiecesTable.clientId, params.data.clientId),
      ),
    )
    .orderBy(desc(contentPiecesTable.createdAt))
    .limit(500);

  const publishedByPost = new Map<string, string[]>();
  if (posts.length > 0) {
    const platformResults = await db
      .select({
        contentPieceId: analyticsTable.contentPieceId,
        platform: analyticsTable.platform,
      })
      .from(analyticsTable)
      .where(
        and(
          eq(analyticsTable.userId, authUser.id),
          inArray(analyticsTable.contentPieceId, posts.map((post) => post.id)),
          inArray(analyticsTable.status, ["PUBLISHED", "PUBLISHED_SIMULATED"]),
        ),
      );
    for (const result of platformResults) {
      if (!result.contentPieceId || !result.platform) continue;
      const platforms = publishedByPost.get(result.contentPieceId) ?? [];
      if (!platforms.includes(result.platform)) platforms.push(result.platform);
      publishedByPost.set(result.contentPieceId, platforms);
    }
  }

  res.json(
    ListClientPostsResponse.parse(
      posts.map((post) => toPostResponse(post, publishedByPost.get(post.id) ?? [])),
    ),
  );
});

export default router;
