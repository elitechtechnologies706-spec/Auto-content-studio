import { Router, type IRouter } from "express";
import { db, mediaAssetsTable } from "@workspace/db";
import {
  CompleteMediaUploadBody,
  CompleteMediaUploadResponse,
  RequestMediaUploadUrlBody,
  RequestMediaUploadUrlResponse,
} from "@workspace/api-zod";
import { requireAuthenticatedUser } from "../lib/supabase-auth";
import {
  ALLOWED_MEDIA_TYPES,
  completePrivateUpload,
  createPrivateUpload,
  getOwnedMediaFile,
  savePrivateDerivedMedia,
} from "../lib/app-storage";
import { prepareUploadedMedia } from "../lib/media-processing";

const router: IRouter = Router();
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024 - 1;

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
      error: "Media files must be smaller than 100 MB.",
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
