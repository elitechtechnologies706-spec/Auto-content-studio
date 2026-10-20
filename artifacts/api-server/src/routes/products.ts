import { desc, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  ArchiveProductParams,
  ArchiveProductResponse,
  CreateProductBody,
  CreateProductResponse,
  ListProductsResponse,
  UpdateProductBody,
  UpdateProductParams,
  UpdateProductResponse,
} from "@workspace/api-zod";
import { clientsTable, db, productsTable } from "@workspace/db";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();

function serializeProduct(product: typeof productsTable.$inferSelect) {
  return {
    ...product,
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };
}

router.get("/products", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const products = await db
    .select()
    .from(productsTable)
    .where(eq(productsTable.userId, authUser.id))
    .orderBy(desc(productsTable.createdAt));

  res.json(ListProductsResponse.parse(products.map(serializeProduct)));
});

router.post("/products", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const parsed = CreateProductBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a product name and valid optional price details." });
    return;
  }
  if (parsed.data.clientId) {
    const [client] = await db
      .select({ userId: clientsTable.userId })
      .from(clientsTable)
      .where(eq(clientsTable.id, parsed.data.clientId))
      .limit(1);
    if (!client) {
      res.status(404).json({ error: "Client workspace not found." });
      return;
    }
    if (client.userId !== authUser.id) {
      res.status(403).json({ error: "You cannot add products to another workspace's client." });
      return;
    }
  }

  const [product] = await db
    .insert(productsTable)
    .values({
      userId: authUser.id,
      clientId: parsed.data.clientId,
      name: parsed.data.name.trim(),
      description: parsed.data.description?.trim() || null,
      price: parsed.data.price ?? null,
      stockQuantity: parsed.data.stockQuantity ?? null,
      currency: parsed.data.currency?.trim().toUpperCase() || null,
    })
    .returning();

  if (!product) {
    res.status(500).json({ error: "The product could not be saved." });
    return;
  }
  res.status(201).json(CreateProductResponse.parse(serializeProduct(product)));
});

router.patch("/products/:productId", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const params = UpdateProductParams.safeParse(req.params);
  const parsed = UpdateProductBody.safeParse(req.body);
  if (!params.success || !parsed.success) {
    res.status(400).json({ error: "The product update is invalid." });
    return;
  }

  const [existing] = await db
    .select({ userId: productsTable.userId })
    .from(productsTable)
    .where(eq(productsTable.id, params.data.productId))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Product not found." });
    return;
  }
  if (existing.userId !== authUser.id) {
    res.status(403).json({ error: "You cannot edit another workspace's product." });
    return;
  }

  const update = parsed.data;
  if (update.clientId) {
    const [client] = await db
      .select({ userId: clientsTable.userId })
      .from(clientsTable)
      .where(eq(clientsTable.id, update.clientId))
      .limit(1);
    if (!client) {
      res.status(404).json({ error: "Client workspace not found." });
      return;
    }
    if (client.userId !== authUser.id) {
      res.status(403).json({ error: "You cannot assign products to another workspace's client." });
      return;
    }
  }
  const [product] = await db
    .update(productsTable)
    .set({
      ...(update.name !== undefined ? { name: update.name.trim() } : {}),
      ...(update.clientId !== undefined ? { clientId: update.clientId } : {}),
      ...(update.description !== undefined ? { description: update.description?.trim() || null } : {}),
      ...(update.price !== undefined ? { price: update.price } : {}),
      ...(update.stockQuantity !== undefined ? { stockQuantity: update.stockQuantity } : {}),
      ...(update.currency !== undefined ? { currency: update.currency?.trim().toUpperCase() || null } : {}),
      ...(update.isActive !== undefined ? { isActive: update.isActive } : {}),
      updatedAt: new Date(),
    })
    .where(eq(productsTable.id, params.data.productId))
    .returning();

  if (!product) {
    res.status(404).json({ error: "Product not found." });
    return;
  }
  res.json(UpdateProductResponse.parse(serializeProduct(product)));
});

router.delete("/products/:productId", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const params = ArchiveProductParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: "The product ID is invalid." });
    return;
  }

  const [existing] = await db
    .select({ userId: productsTable.userId })
    .from(productsTable)
    .where(eq(productsTable.id, params.data.productId))
    .limit(1);
  if (!existing) {
    res.status(404).json({ error: "Product not found." });
    return;
  }
  if (existing.userId !== authUser.id) {
    res.status(403).json({ error: "You cannot archive another workspace's product." });
    return;
  }

  await db
    .update(productsTable)
    .set({ isActive: false, updatedAt: new Date() })
    .where(eq(productsTable.id, params.data.productId));
  res.json(ArchiveProductResponse.parse({ archived: true }));
});

export default router;
