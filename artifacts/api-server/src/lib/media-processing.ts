import { spawn } from "node:child_process";
import { getOwnedMediaFile, savePrivateDerivedMedia } from "./app-storage";

function runWithInput(
  command: string,
  args: string[],
  input: Buffer,
  maxOutputBytes: number,
  timeoutMs = 30_000,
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
    }, timeoutMs);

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

type VideoProbe = {
  width: number;
  height: number;
  durationSeconds: number;
  hasAudio: boolean;
  comment: string | null;
};

async function probeVideo(input: Buffer): Promise<VideoProbe> {
  const output = await runWithInput(
    "ffprobe",
    [
      "-v", "error",
      "-show_entries", "format=duration:format_tags=comment:stream=codec_type,width,height",
      "-of", "json",
      "pipe:0",
    ],
    input,
    64 * 1024,
  );
  const result = JSON.parse(output.toString("utf8")) as {
    streams?: Array<{ codec_type?: string; width?: number; height?: number }>;
    format?: { duration?: string; tags?: { comment?: string } };
  };
  const video = result.streams?.find((stream) => stream.codec_type === "video");
  const durationSeconds = Number(result.format?.duration);
  if (
    !video ||
    !Number.isFinite(video.width) ||
    !Number.isFinite(video.height) ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0
  ) {
    throw new Error("FFprobe could not read the uploaded video.");
  }
  return {
    width: video.width!,
    height: video.height!,
    durationSeconds,
    hasAudio: Boolean(result.streams?.some((stream) => stream.codec_type === "audio")),
    comment: result.format?.tags?.comment ?? null,
  };
}

function evenDimension(value: number): number {
  return Math.max(2, Math.floor(value / 2) * 2);
}

export async function renderWhatsAppEndCard(
  input: Buffer,
  businessName: string,
  normalizedPhone: string,
): Promise<Buffer> {
  if (!/^\d{8,15}$/.test(normalizedPhone)) {
    throw new Error("A valid normalized WhatsApp number is required to add the video end card.");
  }
  const probe = await probeVideo(input);
  const comment = `Auto Content Studio WhatsApp end card ${normalizedPhone}`;
  if (probe.comment === comment) return input;
  if (probe.durationSeconds > 600) {
    throw new Error("Videos longer than 10 minutes cannot be prepared for publishing.");
  }

  const scale = Math.min(1, 1080 / Math.max(probe.width, probe.height));
  const width = evenDimension(probe.width * scale);
  const height = evenDimension(probe.height * scale);
  const duration = Math.round(probe.durationSeconds * 1000) / 1000;
  const cardDuration = 3;
  const audioInputs = probe.hasAudio
    ? ["[0:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=duration=" + duration + ",asetpts=PTS-STARTPTS[a0]"]
    : ["[2:a:0]asplit=2[silenceOriginal][silenceCard]", "[silenceOriginal]atrim=duration=" + duration + ",asetpts=PTS-STARTPTS[a0]"];
  const cardAudio = probe.hasAudio
    ? "[2:a:0]atrim=start=" + duration + ":duration=" + cardDuration + ",asetpts=PTS-STARTPTS[a1]"
    : "[silenceCard]atrim=start=" + duration + ":duration=" + cardDuration + ",asetpts=PTS-STARTPTS[a1]";
  const safeBusinessName = businessName
    .trim()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .slice(0, 60) || "Your business";
  const titleSize = Math.max(22, Math.round(Math.min(width, height) * 0.065));
  const phoneSize = Math.max(20, Math.round(Math.min(width, height) * 0.052));
  const filter = [
    `[0:v:0]fps=30,trim=duration=${duration},setpts=PTS-STARTPTS,scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p[v0]`,
    `[1:v:0]drawbox=x=0:y=0:w=iw:h=ih:color=0x111923:t=fill,drawbox=x=0:y=0:w=iw:h=ih*0.035:color=0x25D366:t=fill,drawtext=text='MESSAGE US ON WHATSAPP':fontcolor=0x25D366:fontsize=${Math.max(18, Math.round(titleSize * 0.58))}:x=(w-text_w)/2:y=h*0.36,drawtext=text='${safeBusinessName}':fontcolor=white:fontsize=${titleSize}:x=(w-text_w)/2:y=h*0.45,drawtext=text='+${normalizedPhone}':fontcolor=white:fontsize=${phoneSize}:x=(w-text_w)/2:y=h*0.55,format=yuv420p[v1]`,
    ...audioInputs,
    cardAudio,
    "[v0][a0][v1][a1]concat=n=2:v=1:a=1[outv][outa]",
  ].join(";");
  const silentDuration = Math.ceil(duration + cardDuration + 1);
  const args = [
    "-hide_banner",
    "-loglevel", "error",
    "-i", "pipe:0",
    "-f", "lavfi",
    "-i", `color=c=0x111923:s=${width}x${height}:r=30:d=${cardDuration}`,
    "-f", "lavfi",
    "-i", `anullsrc=channel_layout=stereo:sample_rate=48000:d=${silentDuration}`,
    "-filter_complex", filter,
    "-map", "[outv]",
    "-map", "[outa]",
    "-c:v", "libx264",
    "-preset", "veryfast",
    "-crf", "24",
    "-pix_fmt", "yuv420p",
    "-c:a", "aac",
    "-b:a", "128k",
    "-metadata", `comment=${comment}`,
    "-movflags", "+frag_keyframe+empty_moov",
    "-f", "mp4",
    "pipe:1",
  ];
  return runWithInput("ffmpeg", args, input, 250 * 1024 * 1024, 120_000);
}

export async function appendWhatsAppEndCard(
  userId: string,
  mediaUrl: string,
  mediaType: string,
  businessName: string,
  normalizedPhone: string,
): Promise<{ mediaUrl: string; mediaType: string }> {
  if (!mediaType.startsWith("video/")) return { mediaUrl, mediaType };
  const prefix = `/api/storage/objects/uploads/${userId}/`;
  if (!mediaUrl.startsWith(prefix)) {
    throw new Error("A WhatsApp end card can only be added to your private uploaded video.");
  }
  const source = await getOwnedMediaFile(userId, mediaUrl.slice("/api/storage".length));
  const [input] = await source.file.download();
  const output = await renderWhatsAppEndCard(input, businessName, normalizedPhone);
  if (output === input) return { mediaUrl, mediaType: source.contentType };
  const derivedUrl = await savePrivateDerivedMedia(userId, output, "video/mp4");
  return { mediaUrl: derivedUrl, mediaType: "video/mp4" };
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
