import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { z } from "zod/v4";
import {
  db,
  mediaAssetsTable,
  usersTable,
} from "@workspace/db";
import { getOwnedMediaFile, savePrivateDerivedMedia } from "../lib/app-storage";
import {
  loadBusinessLogo,
  getVideoDurationSeconds,
  renderImageMotionVideo,
  renderVideoClips,
  renderVoiceoverVideo,
} from "../lib/media-processing";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();
const privateMediaPrefix = (userId: string) => `/api/storage/objects/uploads/${userId}/`;
const voiceoverSchema = z.object({
  mediaUrl: z.string().min(1),
  text: z.string().trim().min(1).max(3000),
  voice: z.enum(["en-female", "en-male", "lg-female", "lg-male", "sw-female", "sw-male"]),
  addMusic: z.boolean().default(false),
});
const cutSchema = z.object({
  mediaUrl: z.string().min(1),
  segmentSeconds: z.union([z.literal(15), z.literal(30), z.literal(60)]),
});
const imageMotionSchema = z.object({
  mediaAssetIds: z.array(z.string().uuid()).min(1).max(5),
});

function privateObjectPath(userId: string, mediaUrl: string): string | null {
  const prefix = privateMediaPrefix(userId);
  return mediaUrl.startsWith(prefix) ? mediaUrl.slice("/api/storage".length) : null;
}

async function saveDerivedVideo(userId: string, bytes: Buffer): Promise<string> {
  const mediaUrl = await savePrivateDerivedMedia(userId, bytes, "video/mp4");
  await db.insert(mediaAssetsTable).values({
    userId,
    objectPath: mediaUrl.slice("/api/storage".length),
    mediaType: "video/mp4",
    provider: "replit-storage",
    metadata: { generatedBy: "video_studio" },
  });
  return mediaUrl;
}

async function downloadOwnedVideo(userId: string, mediaUrl: string): Promise<{ bytes: Buffer; contentType: string }> {
  const objectPath = privateObjectPath(userId, mediaUrl);
  if (!objectPath) throw new Error("Choose a video uploaded to your private media library.");
  const owned = await getOwnedMediaFile(userId, objectPath);
  if (!owned.contentType.startsWith("video/")) throw new Error("The selected media is not a video.");
  const [bytes] = await owned.file.download();
  if (bytes.length > 250 * 1024 * 1024) throw new Error("Video processing is limited to 250 MB per source file.");
  return { bytes, contentType: owned.contentType };
}

function pythonBinary(): string {
  const candidates = [
    resolve(process.cwd(), ".pythonlibs/bin/python"),
    resolve(process.cwd(), "../../.pythonlibs/bin/python"),
    resolve(process.cwd(), "../../../.pythonlibs/bin/python"),
  ];
  return candidates.find((candidate) => existsSync(candidate)) ?? "python3";
}

function generateEdgeTtsAudio(text: string, voice: string): Promise<Buffer> {
  const pythonScript = [
    "import asyncio, json, sys, edge_tts",
    "async def main():",
    "    data = json.loads(sys.stdin.read())",
    "    communicator = edge_tts.Communicate(text=data['text'], voice=data['voice'])",
    "    async for chunk in communicator.stream():",
    "        if chunk.get('type') == 'audio':",
    "            sys.stdout.buffer.write(chunk['data'])",
    "asyncio.run(main())",
  ].join("\n");
  return new Promise((resolvePromise, reject) => {
    const child = spawn(pythonBinary(), ["-c", pythonScript], { stdio: ["pipe", "pipe", "pipe"] });
    const output: Buffer[] = [];
    const errors: Buffer[] = [];
    let outputBytes = 0;
    let errorBytes = 0;
    let settled = false;
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new Error("Free voiceover generation timed out. Try a shorter script."));
    }, 60_000);
    const finish = (error?: Error, value?: Buffer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolvePromise(value ?? Buffer.alloc(0));
    };
    child.stdout.on("data", (chunk: Buffer) => {
      outputBytes += chunk.length;
      if (outputBytes > 25 * 1024 * 1024) {
        child.kill("SIGKILL");
        finish(new Error("Voiceover output exceeded the safe size limit."));
      } else output.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (errorBytes < 6000) {
        errors.push(chunk.subarray(0, 6000 - errorBytes));
        errorBytes += chunk.length;
      }
    });
    child.on("error", (error) => finish(error));
    child.on("close", (code) => {
      if (code !== 0) {
        finish(new Error(Buffer.concat(errors).toString("utf8").slice(0, 1000) || "Edge TTS could not create the voiceover."));
      } else {
        const audio = Buffer.concat(output);
        if (!audio.length) finish(new Error("Edge TTS returned no audio."));
        else finish(undefined, audio);
      }
    });
    child.stdin.end(JSON.stringify({ text, voice }));
  });
}

router.post("/video/voiceover", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const parsed = voiceoverSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Provide a private video, narration, a supported voice, and a music preference." });
    return;
  }
  try {
    const source = await downloadOwnedVideo(authUser.id, parsed.data.mediaUrl);
    const edgeVoiceByChoice = {
      "en-female": "en-KE-AsiliaNeural",
      "en-male": "en-KE-ChilembaNeural",
      "lg-female": "en-KE-AsiliaNeural",
      "lg-male": "en-KE-ChilembaNeural",
      "sw-female": "sw-KE-ZuriNeural",
      "sw-male": "sw-KE-RafikiNeural",
    } as const;
    const edgeVoice = edgeVoiceByChoice[parsed.data.voice];
    const audio = await generateEdgeTtsAudio(parsed.data.text, edgeVoice);
    const durationSeconds = await getVideoDurationSeconds(source.bytes);
    const output = await renderVoiceoverVideo(source.bytes, audio, parsed.data.addMusic);
    const mediaUrl = await saveDerivedVideo(authUser.id, output);
    res.json({
      mediaUrl,
      mediaType: "video/mp4",
      voice: parsed.data.voice,
      musicAdded: parsed.data.addMusic,
      durationSeconds,
    });
  } catch (error) {
    req.log.error({ err: error, userId: authUser.id }, "Video voiceover processing failed");
    res.status(400).json({
      error: error instanceof Error ? error.message : "Voiceover processing failed. The original video is unchanged.",
    });
  }
});

router.post("/video/cut", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const parsed = cutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Choose a private video and a 15, 30, or 60 second clip length." });
    return;
  }
  try {
    const source = await downloadOwnedVideo(authUser.id, parsed.data.mediaUrl);
    const clips = await renderVideoClips(source.bytes, parsed.data.segmentSeconds);
    const savedClips = await Promise.all(clips.map(async (clip) => ({
      mediaUrl: await saveDerivedVideo(authUser.id, clip.bytes),
      startSeconds: clip.startSeconds,
      durationSeconds: Math.round(clip.durationSeconds * 10) / 10,
    })));
    res.json({ clips: savedClips });
  } catch (error) {
    req.log.error({ err: error, userId: authUser.id }, "Video clip cutting failed");
    res.status(400).json({
      error: error instanceof Error ? error.message : "Video cutting failed. The original video is unchanged.",
    });
  }
});

router.post("/video/image-motion", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const parsed = imageMotionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Select between one and five image assets from your private library." });
    return;
  }
  try {
    const assets = await db
      .select()
      .from(mediaAssetsTable)
      .where(and(eq(mediaAssetsTable.userId, authUser.id), inArray(mediaAssetsTable.id, parsed.data.mediaAssetIds)));
    if (assets.length !== parsed.data.mediaAssetIds.length || assets.some((asset) => !asset.mediaType.startsWith("image/"))) {
      res.status(400).json({ error: "Every selected item must be an image in your own media library." });
      return;
    }
    const images: Buffer[] = [];
    for (const assetId of parsed.data.mediaAssetIds) {
      const asset = assets.find((item) => item.id === assetId);
      if (!asset) continue;
      const owned = await getOwnedMediaFile(authUser.id, asset.objectPath);
      const [bytes] = await owned.file.download();
      if (bytes.length > 20 * 1024 * 1024) throw new Error("Each image must be 20 MB or smaller for motion-video rendering.");
      images.push(bytes);
    }
    const [user] = await db
      .select({ businessName: usersTable.businessName, logoUrl: usersTable.logoUrl })
      .from(usersTable)
      .where(eq(usersTable.id, authUser.id))
      .limit(1);
    const businessName = user?.businessName?.trim() || "Your business";
    const logo = await loadBusinessLogo(authUser.id, user?.logoUrl);
    const output = await renderImageMotionVideo(images, businessName, logo);
    const mediaUrl = await saveDerivedVideo(authUser.id, output);
    res.json({
      mediaUrl,
      mediaType: "video/mp4",
      durationSeconds: 30,
      watermarkType: logo ? "logo" : "business_name",
    });
  } catch (error) {
    req.log.error({ err: error, userId: authUser.id }, "Image-motion video generation failed");
    res.status(400).json({
      error: error instanceof Error ? error.message : "Image-motion video could not be rendered. Original images are unchanged.",
    });
  }
});

export default router;
