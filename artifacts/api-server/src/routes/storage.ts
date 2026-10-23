import { randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod/v4";
import { clientsTable, db, mediaAssetsTable } from "@workspace/db";
import {
  CompleteMediaUploadBody,
  CompleteMediaUploadResponse,
  type MediaAssetItem,
  RequestMediaUploadUrlBody,
  RequestMediaUploadUrlResponse,
} from "@workspace/api-zod";
import { requireAuthenticatedUser } from "../lib/supabase-auth";
import {
  selectSupabaseRestRows,
  withSupabaseRestFallback,
  type DataReadDiagnostic,
} from "../lib/supabase-rest";
import {
  ALLOWED_MEDIA_TYPES,
  completePrivateUpload,
  createPrivateUpload,
  deleteOwnedMediaFile,
  getOwnedMediaFile,
  savePrivateDerivedMedia,
} from "../lib/app-storage";
import { prepareUploadedMedia } from "../lib/media-processing";
import {
  createClientCloudinaryFolders,
  cloudinaryClientFolder,
  cloudinaryMediaRoute,
  createCloudinaryDeliveryUrl,
  createCloudinaryUploadSignature,
  getCloudinaryConfig,
  verifyCloudinaryUpload,
  type CloudinaryResourceType,
} from "../lib/cloudinary";

const router: IRouter = Router();
const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024;

const mediaAssetItemSchema = z.object({
  id: z.string().uuid(),
  mediaUrl: z.string(),
  mediaType: z.string(),
  thumbnailUrl: z.string().nullable(),
  sizeBytes: z.number().int().nonnegative().nullable(),
  durationSeconds: z.number().nonnegative().nullable(),
  usedCount: z.number().int().nonnegative(),
  lastUsedAt: z.date().nullable(),
  createdAt: z.date(),
});

function toMediaAssetItem(asset: typeof mediaAssetsTable.$inferSelect, userId: string) {
  const thumbnail = asset.metadata.thumbnailUrl;
  const thumbnailUrl = asset.provider === "cloudinary"
    ? cloudinaryMediaRoute(asset.id, "thumbnail")
    : typeof thumbnail === "string" &&
    (thumbnail.startsWith(`/api/storage/objects/uploads/${userId}/`) ||
      /^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_-]+\//.test(thumbnail))
    ? thumbnail
    : null;
  const storedSize = asset.metadata.sizeBytes;
  const sizeBytes = typeof storedSize === "number" &&
    Number.isSafeInteger(storedSize) &&
    storedSize >= 0
    ? storedSize
    : null;
  const storedDuration = asset.metadata.durationSeconds;
  const durationSeconds = typeof storedDuration === "number" &&
    Number.isFinite(storedDuration) &&
    storedDuration >= 0
    ? storedDuration
    : null;

  return mediaAssetItemSchema.parse({
    id: asset.id,
    mediaUrl: asset.provider === "cloudinary"
      ? cloudinaryMediaRoute(asset.id)
      : asset.publicUrl || `/api/storage${asset.objectPath}`,
    mediaType: asset.mediaType,
    thumbnailUrl,
    sizeBytes,
    durationSeconds,
    usedCount: asset.usedCount,
    lastUsedAt: asset.lastUsedAt,
    createdAt: asset.createdAt,
  }) satisfies MediaAssetItem;
}

function mediaAssetFromSupabaseRest(row: Record<string, unknown>): typeof mediaAssetsTable.$inferSelect {
  const asNullableString = (value: unknown) => typeof value === "string" ? value : null;
  const asDate = (value: unknown) => {
    const date = new Date(String(value));
    if (Number.isNaN(date.getTime())) throw new Error("Invalid media timestamp");
    return date;
  };
  const metadata = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
    ? row.metadata as Record<string, unknown>
    : {};
  const lastUsedAt = row.last_used_at == null ? null : asDate(row.last_used_at);

  return {
    id: String(row.id),
    userId: String(row.user_id),
    clientId: asNullableString(row.client_id),
    objectPath: String(row.object_path),
    publicUrl: asNullableString(row.public_url),
    publicId: asNullableString(row.public_id),
    folder: asNullableString(row.folder),
    mediaType: String(row.media_type),
    provider: typeof row.provider === "string" ? row.provider : "cloudinary",
    usedCount: Number.isSafeInteger(row.used_count) ? Number(row.used_count) : 0,
    lastUsedAt,
    cropTemplate: asNullableString(row.crop_template),
    metadata,
    createdAt: asDate(row.created_at),
    updatedAt: asDate(row.updated_at ?? row.created_at),
  };
}

const createCloudinarySignature = async (req: Parameters<Parameters<typeof router.post>[1]>[0], res: Parameters<Parameters<typeof router.post>[1]>[1]): Promise<void> => {
  if (!getCloudinaryConfig()) {
    res.status(503).json({
      error: "Cloudinary keys missing in Netlify. Add CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.",
    });
    return;
  }
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return;
  const body = z.object({
    clientId: z.string().uuid(),
    mediaType: z.string().min(1).max(100),
  }).safeParse(req.body);
  if (!body.success || !ALLOWED_MEDIA_TYPES.has(body.data.mediaType)) {
    res.status(400).json({ error: "Choose a valid image or video and client." });
    return;
  }
  const [client] = await db.select({
    id: clientsTable.id,
    name: clientsTable.name,
    userId: clientsTable.userId,
    cloudinaryFolder: clientsTable.cloudinaryFolder,
  }).from(clientsTable).where(eq(clientsTable.id, body.data.clientId)).limit(1);
  if (!client) {
    res.status(404).json({ error: "Client not found." });
    return;
  }
  if (client.userId !== user.id) {
    res.status(403).json({ error: "You cannot upload media to another user's client." });
    return;
  }
  try {
    const resourceType: CloudinaryResourceType = body.data.mediaType.startsWith("video/") ? "video" : "image";
    const root = client.cloudinaryFolder || cloudinaryClientFolder(client.name, client.id);
    const folder = `${root}/${resourceType === "image" ? "images" : "videos"}`;
    try {
      await createClientCloudinaryFolders(client.name, client.id);
    } catch (error) {
      req.log.warn({ err: error, userId: user.id, clientId: client.id }, "Cloudinary folders could not be initialized");
    }
    res.json(createCloudinaryUploadSignature({ folder, resourceType }));
  } catch (error) {
    req.log.error({ err: error, userId: user.id, clientId: client.id }, "Could not sign Cloudinary upload");
    res.status(500).json({ error: "Could not prepare the Cloudinary upload." });
  }
};

router.post("/media-assets/cloudinary/signature", createCloudinarySignature);
router.post("/upload-signature", createCloudinarySignature);

router.post("/media-assets/cloudinary/complete", async (req, res): Promise<void> => {
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return;
  const body = z.object({
    clientId: z.string().uuid(),
    publicId: z.string().min(1).max(220),
    mediaType: z.string().min(1).max(100),
    businessPhoto: z.boolean().optional().default(false),
  }).safeParse(req.body);
  if (!body.success || !ALLOWED_MEDIA_TYPES.has(body.data.mediaType)) {
    res.status(400).json({ error: "The Cloudinary upload details are invalid." });
    return;
  }
  const [client] = await db.select({
    id: clientsTable.id,
    name: clientsTable.name,
    userId: clientsTable.userId,
    cloudinaryFolder: clientsTable.cloudinaryFolder,
  }).from(clientsTable).where(eq(clientsTable.id, body.data.clientId)).limit(1);
  if (!client) {
    res.status(404).json({ error: "Client not found." });
    return;
  }
  if (client.userId !== user.id) {
    res.status(403).json({ error: "You cannot save media to another user's client." });
    return;
  }
  const resourceType: CloudinaryResourceType = body.data.mediaType.startsWith("video/") ? "video" : "image";
  const root = client.cloudinaryFolder || cloudinaryClientFolder(client.name, client.id);
  const folder = `${root}/${resourceType === "image" ? "images" : "videos"}`;
  if (!body.data.publicId.startsWith(`${folder}/`)) {
    res.status(403).json({ error: "The uploaded media does not belong in this client's library." });
    return;
  }
  if (body.data.businessPhoto) {
    const existingPhotos = await db.select({ metadata: mediaAssetsTable.metadata })
      .from(mediaAssetsTable)
      .where(eq(mediaAssetsTable.userId, user.id));
    if (existingPhotos.filter((asset) => asset.metadata.businessPhoto === true).length >= 5) {
      res.status(409).json({ error: "Your five saved business photo slots are full." });
      return;
    }
  }
  try {
    const verified = await verifyCloudinaryUpload(body.data.publicId, resourceType, "authenticated");
    if (!verified || verified.resourceType !== resourceType || verified.deliveryType !== "authenticated") {
      res.status(400).json({ error: "Cloudinary could not verify this upload." });
      return;
    }
    if (verified.bytes <= 0 || verified.bytes > 100 * 1024 * 1024) {
      res.status(413).json({ error: "Cloudinary library uploads must be 100 MB or smaller." });
      return;
    }
    const mediaType = `${resourceType}/${verified.format === "jpg" ? "jpeg" : verified.format}`;
    const assetId = randomUUID();
    const mediaUrl = cloudinaryMediaRoute(assetId);
    const thumbnailUrl = cloudinaryMediaRoute(assetId, "thumbnail");
    const [asset] = await db.insert(mediaAssetsTable).values({
      id: assetId,
      userId: user.id,
      clientId: client.id,
      objectPath: `cloudinary://${body.data.publicId}`,
      publicUrl: mediaUrl,
      publicId: body.data.publicId,
      folder,
      mediaType,
      provider: "cloudinary",
      metadata: {
        sizeBytes: verified.bytes,
        thumbnailUrl,
        businessPhoto: body.data.businessPhoto,
        deliveryType: verified.deliveryType,
        version: verified.version,
      },
    }).returning();
    if (!asset) throw new Error("The media asset record could not be saved.");
    res.json({
      id: asset.id,
      mediaUrl,
      mediaType,
      thumbnailUrl,
      sizeBytes: verified.bytes,
      durationSeconds: null,
      usedCount: asset.usedCount,
      lastUsedAt: asset.lastUsedAt,
      createdAt: asset.createdAt,
    });
  } catch (error) {
    req.log.error({ err: error, userId: user.id, clientId: client.id }, "Could not verify the Cloudinary upload");
    res.status(500).json({ error: "Could not save the uploaded media to your library." });
  }
});

router.get("/media-assets/:assetId/signed-url", async (req, res): Promise<void> => {
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return;
  const id = z.string().uuid().safeParse(req.params.assetId);
  const variant = z.enum(["content", "thumbnail"]).default("content").safeParse(req.query.variant);
  if (!id.success || !variant.success) {
    res.status(404).json({ error: "Media not found." });
    return;
  }
  const [asset] = await db.select().from(mediaAssetsTable)
    .where(eq(mediaAssetsTable.id, id.data)).limit(1);
  if (!asset) {
    res.status(404).json({ error: "Media not found." });
    return;
  }
  if (asset.userId !== user.id) {
    res.status(403).json({ error: "You cannot access another user's media." });
    return;
  }
  if (asset.provider !== "cloudinary" || !asset.publicId) {
    res.status(409).json({ error: "A temporary media URL is not available for this upload." });
    return;
  }
  try {
    const deliveryType = asset.metadata.deliveryType === "authenticated" ? "authenticated" : "upload";
    const version = typeof asset.metadata.version === "number" ? asset.metadata.version : null;
    const signedUrl = createCloudinaryDeliveryUrl({
      publicId: asset.publicId,
      resourceType: asset.mediaType.startsWith("video/") ? "video" : "image",
      deliveryType,
      version,
      variant: variant.data,
    });
    if (!/^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_-]+\//.test(signedUrl)) {
      res.status(404).json({ error: "Private media delivery is unavailable." });
      return;
    }
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.json({ url: signedUrl });
  } catch (error) {
    req.log.error({ err: error, userId: user.id, assetId: asset.id }, "Could not create a signed Cloudinary media URL");
    res.status(503).json({ error: "Private media delivery is temporarily unavailable." });
  }
});

router.get("/media-assets/:assetId/:variant", async (req, res): Promise<void> => {
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return;
  const id = z.string().uuid().safeParse(req.params.assetId);
  const variant = z.enum(["content", "thumbnail"]).safeParse(req.params.variant);
  if (!id.success || !variant.success) {
    res.status(404).json({ error: "Media not found." });
    return;
  }
  const [asset] = await db.select().from(mediaAssetsTable)
    .where(eq(mediaAssetsTable.id, id.data)).limit(1);
  if (!asset) {
    res.status(404).json({ error: "Media not found." });
    return;
  }
  if (asset.userId !== user.id) {
    res.status(403).json({ error: "You cannot access another user's media." });
    return;
  }
  if (asset.provider !== "cloudinary") {
    res.status(409).json({ error: "This media item must be uploaded again to use Netlify media delivery." });
    return;
  }
  try {
    const deliveryType = asset.metadata.deliveryType === "authenticated" ? "authenticated" : "upload";
    const version = typeof asset.metadata.version === "number" ? asset.metadata.version : null;
    const signedUrl = deliveryType === "authenticated" && asset.publicId
      ? createCloudinaryDeliveryUrl({
          publicId: asset.publicId,
          resourceType: asset.mediaType.startsWith("video/") ? "video" : "image",
          deliveryType,
          version,
          variant: variant.data,
        })
      : asset.publicUrl;
    if (!signedUrl || !/^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_-]+\//.test(signedUrl)) {
      res.status(404).json({ error: "Cloudinary media delivery is unavailable." });
      return;
    }
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.redirect(302, signedUrl);
  } catch (error) {
    req.log.error({ err: error, userId: user.id, assetId: asset.id }, "Could not create a signed Cloudinary media URL");
    res.status(503).json({ error: "Private media delivery is temporarily unavailable." });
  }
});

router.post("/storage/uploads/request-url", async (req, res): Promise<void> => {
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return;

  const body = RequestMediaUploadUrlBody.safeParse(req.body);
  if (!body.success || !ALLOWED_MEDIA_TYPES.has(body.data.contentType)) {
    res.status(400).json({ error: "Choose a supported image or video file." });
    return;
  }
  const maxBytes = MAX_UPLOAD_BYTES;
  if (body.data.size > maxBytes) {
    res.status(400).json({
      error: "Each media file must be 1 GB or smaller.",
    });
    return;
  }

  try {
    const upload = await createPrivateUpload(user.id);
    res.json(RequestMediaUploadUrlResponse.parse(upload));
  } catch (error) {
    req.log.error({ err: error, userId: user.id }, "Could not request private media upload");
    res.status(500).json({ error: "Could not prepare the media upload." });
  }
});

router.post("/storage/uploads/complete", async (req, res): Promise<void> => {
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return;

  const body = CompleteMediaUploadBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ error: "The uploaded media path is invalid." });
    return;
  }
  const uploadPath = body.data.objectPath.match(/^\/objects\/uploads\/([^/]+)\/[0-9a-f-]{36}$/i);
  if (!uploadPath) {
    res.status(400).json({ error: "The uploaded media path is invalid." });
    return;
  }
  if (uploadPath[1] !== user.id) {
    res.status(403).json({ error: "You cannot complete another user's upload." });
    return;
  }
  try {
    const result = await completePrivateUpload(user.id, body.data.objectPath);
    if (result.sizeBytes > MAX_UPLOAD_BYTES) {
      await deleteOwnedMediaFile(user.id, body.data.objectPath);
      res.status(413).json({ error: "Each media file must be 1 GB or smaller." });
      return;
    }
    let thumbnailUrl: string | null = null;
    let durationSeconds: number | null = null;
    let sizeBytes = result.sizeBytes;
    try {
      const prepared = await prepareUploadedMedia(user.id, body.data.objectPath, result.mediaType);
      thumbnailUrl = await savePrivateDerivedMedia(user.id, prepared.thumbnailBytes, "image/jpeg");
      durationSeconds = prepared.durationSeconds;
      sizeBytes = prepared.sizeBytes;
    } catch (previewError) {
      req.log.warn(
        { err: previewError, userId: user.id, objectPath: body.data.objectPath },
        "Media was saved, but its thumbnail or duration could not be prepared",
      );
    }
    await db.insert(mediaAssetsTable).values({
      userId: user.id,
      objectPath: body.data.objectPath,
      mediaType: result.mediaType,
      provider: "app_storage",
      metadata: { thumbnailUrl, durationSeconds, sizeBytes },
    });
    res.json(CompleteMediaUploadResponse.parse({
      mediaUrl: result.mediaUrl,
      mediaType: result.mediaType,
      thumbnailUrl,
      durationSeconds,
      sizeBytes,
    }));
  } catch (error) {
    req.log.warn({ err: error, userId: user.id }, "Media upload could not be verified");
    res.status(400).json({ error: "The upload could not be verified. Please try again." });
  }
});

router.get(["/media-assets", "/media"], async (req, res): Promise<void> => {
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return;

  const requestedClient = z.string().uuid().optional().safeParse(req.query.clientId);
  if (!requestedClient.success) {
    res.status(400).json({ error: "The selected client ID is invalid." });
    return;
  }
  const clientScope = requestedClient.data
    ? and(eq(mediaAssetsTable.userId, user.id), eq(mediaAssetsTable.clientId, requestedClient.data))
    : eq(mediaAssetsTable.userId, user.id);
  const diagnostics: DataReadDiagnostic[] = [];
  const assets = await withSupabaseRestFallback(
    async () => {
      const parameters: Record<string, string> = {
        user_id: `eq.${user.id}`,
        order: "used_count.asc,created_at.desc",
        limit: "200",
      };
      if (requestedClient.data) {
        parameters.client_id = `eq.${requestedClient.data}`;
      }
      const rows = await selectSupabaseRestRows(
        "media_assets",
        parameters,
        req.log,
        fetch,
        process.env,
        diagnostics,
      );
      if (!rows) return null;
      return rows
        .map(mediaAssetFromSupabaseRest)
        .map((asset) => toMediaAssetItem(asset, user.id));
    },
    async () => {
      const rows = await db
        .select()
        .from(mediaAssetsTable)
        .where(clientScope)
        .orderBy(asc(mediaAssetsTable.usedCount), desc(mediaAssetsTable.createdAt))
        .limit(200);
      return rows.map((asset) => toMediaAssetItem(asset, user.id));
    },
    req.log,
    diagnostics,
  );

  if (!assets) {
    res.status(503).json({
      error: "The media library could not be loaded.",
      diagnostics,
    });
    return;
  }
  res.json(assets);
});

router.get(
  "/storage/objects/uploads/:ownerId/:objectId",
  async (req, res): Promise<void> => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;
    if (req.params.ownerId !== user.id) {
      res.status(403).json({ error: "You cannot access this media file." });
      return;
    }

    try {
      const objectPath = `/objects/uploads/${req.params.ownerId}/${req.params.objectId}`;
      const media = await getOwnedMediaFile(user.id, objectPath);
      res.setHeader("Content-Type", media.contentType);
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.setHeader("Content-Disposition", "inline");
      if (media.size > 0) res.setHeader("Content-Length", String(media.size));
      const stream = media.file.createReadStream();
      stream.on("error", (error) => {
        req.log.error({ err: error, userId: user.id }, "Could not serve private media");
        if (!res.headersSent) res.status(404).json({ error: "Media not found." });
        else res.destroy(error);
      });
      stream.pipe(res);
    } catch (error) {
      req.log.warn({ err: error, userId: user.id }, "Private media was not found");
      res.status(404).json({ error: "Media not found." });
    }
  },
);

export default router;
