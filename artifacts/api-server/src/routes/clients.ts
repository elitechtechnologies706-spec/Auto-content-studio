import { and, desc, eq, inArray } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  InitializeClientsResponse,
  ListClientPostsParams,
  ListClientPostsResponse,
  ListClientsResponse,
} from "@workspace/api-zod";
import {
  analyticsTable,
  clientsTable,
  contentPiecesTable,
  db,
} from "@workspace/db";
import { toPostResponse } from "../lib/content-response";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();
const STARTER_CLIENT_NAMES = [
  "Nile Eats",
  "Kampala Coffee Co",
  "Pearl Logistics",
  "Safari Goods",
] as const;

router.get("/clients", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const clients = await db
    .select()
    .from(clientsTable)
    .where(eq(clientsTable.userId, authUser.id))
    .orderBy(clientsTable.createdAt);
  res.json(ListClientsResponse.parse(clients));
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

  const clients = await db
    .select()
    .from(clientsTable)
    .where(eq(clientsTable.userId, authUser.id))
    .orderBy(clientsTable.createdAt);
  res.json(InitializeClientsResponse.parse(clients));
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
