import { Router, type IRouter } from "express";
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
} from "../lib/app-storage";

const router: IRouter = Router();
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_VIDEO_BYTES = 30 * 1024 * 1024;

router.post("/storage/uploads/request-url", async (req, res): Promise<void> => {
  const user = await requireAuthenticatedUser(req, res);
  if (!user) return;

  const body = RequestMediaUploadUrlBody.safeParse(req.body);
  if (!body.success || !ALLOWED_MEDIA_TYPES.has(body.data.contentType)) {
    res.status(400).json({ error: "Choose a supported image or video file." });
    return;
  }
  const maxBytes = body.data.contentType.startsWith("video/")
    ? MAX_VIDEO_BYTES
    : MAX_IMAGE_BYTES;
  if (body.data.size > maxBytes) {
    res.status(400).json({
      error: body.data.contentType.startsWith("video/")
        ? "Videos must be 30 MB or smaller."
        : "Images must be 12 MB or smaller.",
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
  try {
    const result = await completePrivateUpload(user.id, body.data.objectPath);
    res.json(CompleteMediaUploadResponse.parse(result));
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
