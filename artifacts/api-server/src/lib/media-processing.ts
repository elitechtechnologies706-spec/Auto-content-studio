import { lookup } from "node:dns/promises";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isIP } from "node:net";
import { request as httpsRequest } from "node:https";
import { spawn } from "node:child_process";
import { getOwnedMediaFile, savePrivateDerivedMedia } from "./app-storage";

type EndCardBranding = {
  logoUrl?: string | null;
  brandColors?: string[];
  logoAsset?: DownloadedLogo | null;
};

export type DownloadedLogo = {
  bytes: Buffer;
  extension: "png" | "jpg" | "webp";
};

function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) {
    const parts = address.split(".").map(Number);
    const [first, second, third] = parts;
    if (parts.length !== 4 || parts.some((part) => part < 0 || part > 255)) return false;
    return !(
      first === 0 ||
      first === 10 ||
      first === 127 ||
      first >= 224 ||
      (first === 100 && second! >= 64 && second! <= 127) ||
      (first === 169 && second === 254) ||
      (first === 172 && second! >= 16 && second! <= 31) ||
      (first === 192 && (second === 0 || second === 168)) ||
      (first === 192 && second === 0 && third === 2) ||
      (first === 198 && (second === 18 || second === 19 || second === 51)) ||
      (first === 203 && second === 0 && third === 113)
    );
  }
  if (family !== 6) return false;
  const normalized = address.toLowerCase().split("%")[0]!;
  if (normalized.startsWith("::ffff:")) {
    const mappedIpv4 = normalized.slice("::ffff:".length);
    return isIP(mappedIpv4) === 4 && isPublicAddress(mappedIpv4);
  }
  const firstBlock = Number.parseInt(normalized.split(":")[0] || "0", 16);
  return firstBlock >= 0x2000 && firstBlock <= 0x3fff &&
    !normalized.startsWith("2001:db8:");
}

function getLogoFormat(bytes: Buffer): DownloadedLogo["extension"] | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return "png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpg";
  }
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }
  return null;
}

async function downloadBusinessLogo(logoUrl: string | null | undefined): Promise<DownloadedLogo | null> {
  if (!logoUrl?.trim()) return null;
  let url: URL;
  try {
    url = new URL(logoUrl);
  } catch {
    return null;
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443") ||
    url.hostname.endsWith(".localhost") ||
    url.hostname.endsWith(".local") ||
    url.hostname.endsWith(".internal")
  ) {
    return null;
  }
  try {
    const addresses = await lookup(url.hostname, { all: true, verbatim: true });
    if (addresses.length === 0 || addresses.some(({ address }) => !isPublicAddress(address))) return null;
    const address = addresses[0]!;
    const result = await new Promise<DownloadedLogo | null>((resolve) => {
      const request = httpsRequest(
        {
          hostname: url.hostname,
          port: 443,
          path: `${url.pathname}${url.search}`,
          method: "GET",
          headers: { accept: "image/png,image/jpeg,image/webp" },
          lookup: (_hostname, _options, callback) => {
            callback(null, address.address, address.family);
          },
        },
        (response) => {
          const contentType = response.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
          if (response.statusCode !== 200 || !["image/png", "image/jpeg", "image/webp"].includes(contentType ?? "")) {
            response.resume();
            resolve(null);
            return;
          }
          const contentLength = Number(response.headers["content-length"]);
          if (Number.isFinite(contentLength) && contentLength > 5 * 1024 * 1024) {
            response.destroy();
            resolve(null);
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          response.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > 5 * 1024 * 1024) {
              response.destroy();
              resolve(null);
              return;
            }
            chunks.push(chunk);
          });
          response.on("end", () => {
            const bytes = Buffer.concat(chunks);
            const extension = getLogoFormat(bytes);
            resolve(extension ? { bytes, extension } : null);
          });
          response.on("error", () => resolve(null));
        },
      );
      request.setTimeout(8_000, () => request.destroy(new Error("Logo request timed out.")));
      request.on("error", () => resolve(null));
      request.end();
    });
    return result;
  } catch {
    return null;
  }
}

function parseBrandColor(color: string | undefined): string | null {
  if (!color || !/^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color.trim())) return null;
  const hex = color.trim().replace(/^#/, "");
  return hex.length === 3
    ? hex.split("").map((digit) => digit + digit).join("").toUpperCase()
    : hex.toUpperCase();
}

function relativeLuminance(hex: string): number {
  const channels = [0, 2, 4].map((index) => {
    const value = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
}

function contrastRatio(first: string, second: string): number {
  const values = [relativeLuminance(first), relativeLuminance(second)].sort((a, b) => b - a);
  return (values[0]! + 0.05) / (values[1]! + 0.05);
}

function contrastingTextColor(background: string): string {
  return contrastRatio(background, "FFFFFF") >= contrastRatio(background, "000000")
    ? "FFFFFF"
    : "000000";
}

export function runWithInput(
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
    let stderrBytes = 0;
    let inputError: Error | null = null;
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
      if (stderrBytes < 8192) {
        const remaining = 8192 - stderrBytes;
        errors.push(chunk.subarray(0, remaining));
        stderrBytes += chunk.length;
      }
    });
    child.on("error", (error) => finish(error));
    child.on("close", (code) => {
      if (code !== 0) {
        finish(
          new Error(
            Buffer.concat(errors).toString("utf8").slice(0, 1200) ||
              inputError?.message ||
              `${command} failed.`,
          ),
        );
        return;
      }
      finish(undefined, Buffer.concat(output));
    });
    child.stdin.on("error", (error: NodeJS.ErrnoException) => {
      // FFmpeg may stop reading once it has emitted the requested frame. That
      // closes stdin early and produces EPIPE even when the child succeeded.
      // Wait for "close" so we can use its exit code and captured output.
      if (error.code !== "EPIPE") inputError = error;
    });
    child.stdin.end(input);
  });
}

function runProcess(command: string, args: string[], timeoutMs = 120_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "ignore", "pipe"] });
    const errors: Buffer[] = [];
    let errorBytes = 0;
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new Error(`${command} exceeded its processing time limit.`));
    }, timeoutMs);
    child.stderr.on("data", (chunk: Buffer) => {
      if (errorBytes >= 8192) return;
      errors.push(chunk.subarray(0, 8192 - errorBytes));
      errorBytes += chunk.length;
    });
    child.on("error", (error) => finish(error));
    child.on("close", (code) => {
      if (code !== 0) {
        finish(new Error(Buffer.concat(errors).toString("utf8").slice(0, 1200) || `${command} failed.`));
      } else {
        finish();
      }
    });
  });
}

export async function loadBusinessLogo(
  userId: string,
  logoUrl: string | null | undefined,
): Promise<DownloadedLogo | null> {
  if (!logoUrl?.trim()) return null;
  const privatePrefix = `/api/storage/objects/uploads/${userId}/`;
  if (logoUrl.startsWith(privatePrefix)) {
    const file = await getOwnedMediaFile(userId, logoUrl.slice("/api/storage".length));
    const [bytes] = await file.file.download();
    const extension = getLogoFormat(bytes);
    return extension ? { bytes, extension } : null;
  }
  return downloadBusinessLogo(logoUrl);
}

export async function renderVoiceoverVideo(
  input: Buffer,
  voiceover: Buffer,
  addMusic: boolean,
): Promise<Buffer> {
  const probe = await probeVideo(input);
  if (probe.durationSeconds > 600) {
    throw new Error("Videos longer than 10 minutes must be cut before adding a voiceover.");
  }
  const directory = await mkdtemp(join(tmpdir(), "acs-voiceover-"));
  const inputPath = join(directory, "source.mp4");
  const voicePath = join(directory, "voice.mp3");
  const musicPath = join(directory, "original-ambient.mp3");
  const outputPath = join(directory, "rendered.mp4");
  try {
    await Promise.all([writeFile(inputPath, input), writeFile(voicePath, voiceover)]);
    const duration = Math.round(probe.durationSeconds * 1000) / 1000;
    if (addMusic) {
      const fadeStart = Math.max(0, duration - 2);
      await runProcess("ffmpeg", [
        "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", `sine=frequency=174.61:sample_rate=48000:duration=${duration}`,
        "-f", "lavfi", "-i", `sine=frequency=220:sample_rate=48000:duration=${duration}`,
        "-filter_complex",
        `[0:a]volume=0.07[low];[1:a]volume=0.045[high];[low][high]amix=inputs=2:normalize=0,lowpass=f=700,afade=t=in:st=0:d=1,afade=t=out:st=${fadeStart}:d=2[bed]`,
        "-map", "[bed]", "-c:a", "libmp3lame", "-q:a", "8", musicPath,
      ], 45_000);
    }

    const args = ["-hide_banner", "-loglevel", "error", "-i", inputPath, "-i", voicePath];
    let nextInput = 2;
    let musicIndex: number | null = null;
    let silenceIndex: number | null = null;
    if (addMusic) {
      musicIndex = nextInput;
      args.push("-i", musicPath);
      nextInput += 1;
    }
    if (!probe.hasAudio) {
      silenceIndex = nextInput;
      args.push("-f", "lavfi", "-t", String(duration), "-i", "anullsrc=channel_layout=stereo:sample_rate=48000");
    }
    const baseIndex = probe.hasAudio ? 0 : silenceIndex!;
    const graphs = [
      `[${baseIndex}:a:0]volume=${probe.hasAudio ? "0.42" : "0.0"},apad,atrim=duration=${duration}[base]`,
      `[1:a:0]volume=1.15,apad,atrim=duration=${duration}[voice]`,
    ];
    const audioLabels = ["[base]", "[voice]"];
    if (musicIndex !== null) {
      graphs.push(`[${musicIndex}:a:0]volume=0.10,apad,atrim=duration=${duration}[music]`);
      audioLabels.push("[music]");
    }
    graphs.push(`${audioLabels.join("")}amix=inputs=${audioLabels.length}:duration=longest:normalize=0,alimiter=limit=0.93,atrim=duration=${duration}[outa]`);
    args.push(
      "-filter_complex", graphs.join(";"),
      "-map", "0:v:0",
      "-map", "[outa]",
      "-c:v", "copy",
      "-c:a", "aac",
      "-b:a", "128k",
      "-t", String(duration),
      "-movflags", "+frag_keyframe+empty_moov",
      "-f", "mp4",
      outputPath,
    );
    await runProcess("ffmpeg", args, 120_000);
    return await readFile(outputPath);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function renderVideoClips(input: Buffer, segmentSeconds: 15 | 30 | 60): Promise<Array<{ bytes: Buffer; startSeconds: number; durationSeconds: number }>> {
  const probe = await probeVideo(input);
  if (probe.durationSeconds > 3600) throw new Error("Videos longer than one hour cannot be cut in the studio.");
  const clipCount = Math.max(1, Math.ceil(probe.durationSeconds / segmentSeconds));
  if (clipCount > 24) throw new Error("This cut would create more than 24 clips. Choose a longer clip duration.");
  const directory = await mkdtemp(join(tmpdir(), "acs-video-cuts-"));
  const inputPath = join(directory, "source.mp4");
  try {
    await writeFile(inputPath, input);
    const clips: Array<{ bytes: Buffer; startSeconds: number; durationSeconds: number }> = [];
    for (let index = 0; index < clipCount; index += 1) {
      const startSeconds = index * segmentSeconds;
      const durationSeconds = Math.min(segmentSeconds, probe.durationSeconds - startSeconds);
      const outputPath = join(directory, `clip-${index + 1}.mp4`);
      await runProcess("ffmpeg", [
        "-hide_banner", "-loglevel", "error",
        "-ss", String(startSeconds),
        "-i", inputPath,
        "-t", String(durationSeconds),
        "-map", "0:v:0",
        "-map", "0:a?",
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "25",
        "-c:a", "aac",
        "-b:a", "128k",
        "-movflags", "+faststart",
        outputPath,
      ], 120_000);
      clips.push({ bytes: await readFile(outputPath), startSeconds, durationSeconds });
    }
    return clips;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function escapeDrawtext(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'").replace(/%/g, "\\%");
}

export async function renderImageMotionVideo(
  images: Buffer[],
  businessName: string,
  logo: DownloadedLogo | null,
): Promise<Buffer> {
  if (images.length < 1 || images.length > 5) throw new Error("Select between one and five images.");
  const directory = await mkdtemp(join(tmpdir(), "acs-image-motion-"));
  try {
    const imagePaths = images.map((_, index) => join(directory, `image-${index + 1}.bin`));
    await Promise.all(images.map((bytes, index) => writeFile(imagePaths[index]!, bytes)));
    const logoPath = logo ? join(directory, `brand-logo.${logo.extension}`) : null;
    if (logoPath && logo) await writeFile(logoPath, logo.bytes);
    const transitionSeconds = 0.55;
    const sceneSeconds = 30 / images.length;
    const args = ["-hide_banner", "-loglevel", "error"];
    for (const imagePath of imagePaths) {
      args.push("-loop", "1", "-framerate", "25", "-t", String(sceneSeconds), "-i", imagePath);
    }
    if (logoPath) args.push("-loop", "1", "-framerate", "25", "-t", "30", "-i", logoPath);

    const graphs: string[] = [];
    for (let index = 0; index < images.length; index += 1) {
      const panX = index % 2 === 0 ? "iw/2-(iw/zoom/2)" : "iw/2-(iw/zoom/2)+on/6";
      const panY = index % 2 === 0 ? "ih/2-(ih/zoom/2)+on/8" : "ih/2-(ih/zoom/2)";
      const fadeIn = index > 0 ? `,fade=t=in:st=0:d=${transitionSeconds}` : "";
      const fadeOut = index < images.length - 1
        ? `,fade=t=out:st=${sceneSeconds - transitionSeconds}:d=${transitionSeconds}`
        : "";
      graphs.push(
        `[${index}:v:0]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,zoompan=z='min(zoom+0.00055,1.10)':x='${panX}':y='${panY}':d=1:s=1080x1920:fps=25,trim=duration=${sceneSeconds},fps=25,setpts=PTS-STARTPTS,setsar=1,format=yuv420p${fadeIn}${fadeOut}[scene${index}]`,
      );
    }
    let sceneVideo = "scene0";
    if (images.length > 1) {
      const labels = images.map((_, index) => `[scene${index}]`).join("");
      graphs.push(`${labels}concat=n=${images.length}:v=1:a=0[scenes]`);
      sceneVideo = "scenes";
    }
    if (logoPath) {
      const logoIndex = images.length;
      graphs.push(`[${logoIndex}:v:0]scale=220:-1:force_original_aspect_ratio=decrease,format=rgba[brand]`);
      graphs.push(`[${sceneVideo}][brand]overlay=W-w-40:H-h-55:format=auto[outv]`);
    } else {
      const safeName = escapeDrawtext(businessName.trim().slice(0, 55) || "Your business");
      graphs.push(`[${sceneVideo}]drawtext=text='${safeName}':fontcolor=white:fontsize=30:box=1:boxcolor=black@0.42:boxborderw=16:x=w-text_w-36:y=h-text_h-42[outv]`);
    }
    const outputPath = join(directory, "motion.mp4");
    args.push(
      "-filter_complex", graphs.join(";"),
      "-map", "[outv]",
      "-t", "30",
      "-an",
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-crf", "24",
      "-pix_fmt", "yuv420p",
      "-movflags", "+faststart",
      outputPath,
    );
    await runProcess("ffmpeg", args, 180_000);
    return await readFile(outputPath);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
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
  branding: EndCardBranding = {},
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
  const safeBusinessName = businessName
    .trim()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .slice(0, 60) || "Your business";
  const titleSize = Math.max(22, Math.round(Math.min(width, height) * 0.065));
  const colors = (branding.brandColors ?? [])
    .map(parseBrandColor)
    .filter((color): color is string => Boolean(color));
  const backgroundColor = colors[0] ?? "111923";
  const textColor = contrastingTextColor(backgroundColor);
  const accentColor = colors[1] && contrastRatio(backgroundColor, colors[1]) >= 3
    ? colors[1]
    : textColor;
  const titleColor = contrastRatio(backgroundColor, accentColor) >= 4.5 ? accentColor : textColor;
  const logo = branding.logoAsset ?? await downloadBusinessLogo(branding.logoUrl);
  let logoPath: string | null = null;
  let logoDirectory: string | null = null;
  if (logo) {
    logoDirectory = await mkdtemp(join(tmpdir(), "whatsapp-end-card-logo-"));
    logoPath = join(logoDirectory, `business-logo.${logo.extension}`);
    await writeFile(logoPath, logo.bytes);
  }
  const cardInputIndex = logoPath ? 2 : 1;
  const silenceInputIndex = logoPath ? 3 : 2;
  const cardHeadingY = logoPath ? "h*0.44" : "h*0.36";
  const businessNameY = logoPath ? "h*0.53" : "h*0.45";
  const logoFilter = logoPath
    ? `[1:v:0]scale=${Math.round(width * 0.38)}:${Math.round(height * 0.2)}:force_original_aspect_ratio=decrease,format=rgba[brandlogo];[cardbase][brandlogo]overlay=(W-w)/2:y=H*0.16:shortest=1,`
    : "";
  const audioGraph = probe.hasAudio
    ? [
        `[0:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=duration=${duration},asetpts=PTS-STARTPTS[a0]`,
        `[${silenceInputIndex}:a:0]atrim=start=${duration}:duration=${cardDuration},asetpts=PTS-STARTPTS[a1]`,
      ]
    : [
        `[${silenceInputIndex}:a:0]asplit=2[silenceOriginal][silenceCard]`,
        `[silenceOriginal]atrim=duration=${duration},asetpts=PTS-STARTPTS[a0]`,
        `[silenceCard]atrim=start=${duration}:duration=${cardDuration},asetpts=PTS-STARTPTS[a1]`,
      ];
  const filter = [
    `[0:v:0]fps=30,trim=duration=${duration},setpts=PTS-STARTPTS,scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p[v0]`,
    `[${cardInputIndex}:v:0]drawbox=x=0:y=0:w=iw:h=ih:color=0x${backgroundColor}:t=fill,drawbox=x=0:y=0:w=iw:h=ih*0.035:color=0x${accentColor}:t=fill[cardbase]`,
    `${logoPath ? logoFilter : "[cardbase]"}drawtext=text='CHAT ON WHATSAPP':fontcolor=0x${titleColor}:fontsize=${Math.max(18, Math.round(titleSize * 0.58))}:x=(w-text_w)/2:y=${cardHeadingY},drawtext=text='${safeBusinessName}':fontcolor=0x${textColor}:fontsize=${titleSize}:x=(w-text_w)/2:y=${businessNameY},format=yuv420p[v1]`,
    ...audioGraph,
    "[v0][a0][v1][a1]concat=n=2:v=1:a=1[outv][outa]",
  ].join(";");
  const silentDuration = Math.ceil(duration + cardDuration + 1);
  const args = [
    "-hide_banner",
    "-loglevel", "error",
    "-i", "pipe:0",
    ...(logoPath ? ["-loop", "1", "-framerate", "30", "-i", logoPath] : []),
    "-f", "lavfi",
    "-i", `color=c=0x${backgroundColor}:s=${width}x${height}:r=30:d=${cardDuration}`,
    "-f", "lavfi",
    "-i", `anullsrc=channel_layout=stereo:sample_rate=48000:d=${silentDuration}`,
    "-filter_complex",
    filter,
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
  try {
    return await runWithInput("ffmpeg", args, input, 250 * 1024 * 1024, 120_000);
  } finally {
    if (logoDirectory) await rm(logoDirectory, { recursive: true, force: true });
  }
}

export async function appendWhatsAppEndCard(
  userId: string,
  mediaUrl: string,
  mediaType: string,
  businessName: string,
  normalizedPhone: string,
  branding: EndCardBranding = {},
): Promise<{ mediaUrl: string; mediaType: string }> {
  if (!mediaType.startsWith("video/")) return { mediaUrl, mediaType };
  const prefix = `/api/storage/objects/uploads/${userId}/`;
  if (!mediaUrl.startsWith(prefix)) {
    throw new Error("A WhatsApp end card can only be added to your private uploaded video.");
  }
  const source = await getOwnedMediaFile(userId, mediaUrl.slice("/api/storage".length));
  const [input] = await source.file.download();
  const output = await renderWhatsAppEndCard(input, businessName, normalizedPhone, branding);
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

export async function getVideoDurationSeconds(input: Buffer): Promise<number> {
  const duration = await readVideoDuration(input);
  if (duration === null) throw new Error("FFprobe could not read the video duration.");
  return duration;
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
