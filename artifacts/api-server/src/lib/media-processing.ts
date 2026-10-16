import { spawn } from "node:child_process";
import { getOwnedMediaFile } from "./app-storage";

function runWithInput(
  command: string,
  args: string[],
  input: Buffer,
  maxOutputBytes: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"] });
    const output: Buffer[] = [];
    const errors: Buffer[] = [];
    let outputBytes = 0;
    let settled = false;
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new Error(`${command} exceeded its processing time limit.`));
    }, 30_000);

    const finish = (error?: Error, result?: Buffer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(result ?? Buffer.alloc(0));
    };

    child.stdout.on("data", (chunk: Buffer) => {
      outputBytes += chunk.length;
      if (outputBytes > maxOutputBytes) {
        child.kill("SIGKILL");
        finish(new Error(`${command} generated an unexpectedly large output.`));
        return;
      }
      output.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (Buffer.concat(errors).length < 8192) errors.push(chunk);
    });
    child.on("error", (error) => finish(error));
    child.on("close", (code) => {
      if (code !== 0) {
        finish(new Error(Buffer.concat(errors).toString("utf8").slice(0, 1200) || `${command} failed.`));
        return;
      }
      finish(undefined, Buffer.concat(output));
    });
    child.stdin.on("error", (error) => finish(error));
    child.stdin.end(input);
  });
}

async function extractFrame(input: Buffer, video: boolean): Promise<Buffer> {
  const baseArgs = [
    "-hide_banner",
    "-loglevel", "error",
    "-i", "pipe:0",
  ];
  if (video) baseArgs.push("-ss", "1");
  baseArgs.push(
    "-frames:v", "1",
    "-vf", "scale=1024:-2:force_original_aspect_ratio=decrease",
    "-f", "image2pipe",
    "-vcodec", "mjpeg",
    "pipe:1",
  );
  try {
    const frame = await runWithInput("ffmpeg", baseArgs, input, 8 * 1024 * 1024);
    if (frame.length > 0) return frame;
  } catch (error) {
    if (!video) throw error;
  }

  if (video) {
    const firstFrameArgs = [
      "-hide_banner",
      "-loglevel", "error",
      "-i", "pipe:0",
      "-frames:v", "1",
      "-vf", "scale=1024:-2:force_original_aspect_ratio=decrease",
      "-f", "image2pipe",
      "-vcodec", "mjpeg",
      "pipe:1",
    ];
    const frame = await runWithInput("ffmpeg", firstFrameArgs, input, 8 * 1024 * 1024);
    if (frame.length > 0) return frame;
  }
  throw new Error("FFmpeg could not extract a media preview frame.");
}

async function readVideoDuration(input: Buffer): Promise<number | null> {
  try {
    const output = await runWithInput(
      "ffprobe",
      [
        "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        "pipe:0",
      ],
      input,
      1024,
    );
    const duration = Number(output.toString("utf8").trim());
    return Number.isFinite(duration) && duration > 0 ? Math.round(duration * 10) / 10 : null;
  } catch {
    return null;
  }
}

export async function prepareUploadedMedia(
  userId: string,
  objectPath: string,
  mediaType: string,
): Promise<{
  sizeBytes: number;
  durationSeconds: number | null;
  thumbnailBytes: Buffer;
  visionImageDataUrl: string;
}> {
  const media = await getOwnedMediaFile(userId, objectPath);
  const [input] = await media.file.download();
  const isVideo = mediaType.startsWith("video/");
  const thumbnailBytes = await extractFrame(input, isVideo);
  const durationSeconds = isVideo ? await readVideoDuration(input) : null;
  return {
    sizeBytes: media.size,
    durationSeconds,
    thumbnailBytes,
    visionImageDataUrl: `data:image/jpeg;base64,${thumbnailBytes.toString("base64")}`,
  };
}

export async function createVisionImageFromPrivateMedia(
  userId: string,
  mediaUrl: string,
  mediaType: string,
): Promise<string> {
  const prefix = `/api/storage/objects/uploads/${userId}/`;
  if (!mediaUrl.startsWith(prefix)) {
    throw new Error("You cannot analyze another user's media.");
  }
  const objectPath = mediaUrl.slice("/api/storage".length);
  const prepared = await prepareUploadedMedia(userId, objectPath, mediaType);
  return prepared.visionImageDataUrl;
}

export async function createVisionImageFromPrivateThumbnail(
  userId: string,
  thumbnailUrl: string,
): Promise<string> {
  const prefix = `/api/storage/objects/uploads/${userId}/`;
  if (!thumbnailUrl.startsWith(prefix)) {
    throw new Error("You cannot analyze another user's thumbnail.");
  }
  const objectPath = thumbnailUrl.slice("/api/storage".length);
  const thumbnail = await getOwnedMediaFile(userId, objectPath);
  const [bytes] = await thumbnail.file.download();
  return `data:${thumbnail.contentType};base64,${bytes.toString("base64")}`;
}
