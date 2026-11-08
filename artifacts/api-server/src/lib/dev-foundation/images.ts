import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { logDevEvent, retry } from "./utils";

const POLLINATIONS_IMAGE_ENDPOINT = "https://gen.pollinations.ai/image/";
const HUGGINGFACE_IMAGE_ENDPOINT =
  "https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-schnell";
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

const IMAGE_VARIANTS = [
  { aspect_ratio: "9:16", width: 576, height: 1024 },
  { aspect_ratio: "1:1", width: 1024, height: 1024 },
  { aspect_ratio: "16:9", width: 1024, height: 576 },
] as const;
const STYLE_VARIANTS = [
  { style: "Bold", instruction: "bold cinematic composition, vivid colors, strong lighting, clear focal subject" },
  { style: "Minimal", instruction: "minimal editorial composition, soft natural light, clean negative space, restrained palette" },
] as const;

export type GeneratedImage = {
  id: string;
  aspect_ratio: string;
  style: string;
  url: string;
  alt_text: string;
  provider: "pollinations" | "huggingface" | "placeholder";
  status: "generated" | "placeholder";
  width: number;
  height: number;
  fileName: string;
  mimeType: string;
};

export type GeneratedImagePack = {
  images: GeneratedImage[];
  provider_used: string;
  status: "success" | "partial" | "fallback";
};

type GenerateImageOptions = {
  env?: Record<string, string | undefined>;
  fetcher?: typeof fetch;
  retryDelayMs?: number;
};

function safeImageMimeType(value: string | null): string | null {
  const mime = value?.split(";")[0]?.trim().toLowerCase();
  return mime && ["image/png", "image/jpeg", "image/webp"].includes(mime) ? mime : null;
}

function imageExtension(mimeType: string): string {
  if (mimeType === "image/jpeg") return "jpg";
  if (mimeType === "image/webp") return "webp";
  if (mimeType === "image/svg+xml") return "svg";
  return "png";
}

function sniffImageMimeType(buffer: Buffer, contentType: string | null): string | null {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return "image/png";
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    return "image/webp";
  }
  return safeImageMimeType(contentType);
}

async function imageResponse(
  response: Response,
): Promise<{ buffer: Buffer; mimeType: string }> {
  if (!response.ok) throw new Error(`Image provider returned ${response.status}.`);
  const contentLength = Number(response.headers.get("content-length") || 0);
  if (contentLength > MAX_IMAGE_BYTES) throw new Error("Generated image exceeded the size limit.");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) throw new Error("Generated image was empty or too large.");
  const mimeType = sniffImageMimeType(buffer, response.headers.get("content-type"));
  if (!mimeType) throw new Error("Image provider did not return an image.");
  return { buffer, mimeType };
}

async function requestPollinations(
  prompt: string,
  width: number,
  height: number,
  seed: number,
  apiKey: string,
  fetcher: typeof fetch,
): Promise<{ buffer: Buffer; mimeType: string }> {
  const url = new URL(encodeURIComponent(prompt), POLLINATIONS_IMAGE_ENDPOINT);
  url.searchParams.set("model", "flux");
  url.searchParams.set("width", String(width));
  url.searchParams.set("height", String(height));
  url.searchParams.set("seed", String(seed));
  const response = await fetcher(url, {
    method: "GET",
    headers: { authorization: `Bearer ${apiKey}`, accept: "image/png,image/jpeg,image/webp" },
    signal: AbortSignal.timeout(30_000),
  });
  return imageResponse(response);
}

async function requestHuggingFace(
  prompt: string,
  width: number,
  height: number,
  apiKey: string,
  fetcher: typeof fetch,
): Promise<{ buffer: Buffer; mimeType: string }> {
  const response = await fetcher(HUGGINGFACE_IMAGE_ENDPOINT, {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json", accept: "image/png" },
    signal: AbortSignal.timeout(30_000),
    body: JSON.stringify({
      inputs: prompt,
      parameters: {
        width,
        height,
        num_inference_steps: 4,
      },
    }),
  });
  return imageResponse(response);
}

function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (character) => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    "'": "&apos;",
    '"': "&quot;",
  })[character] || character);
}

function placeholderSvg(topic: string, ratio: string, style: string, width: number, height: number): Buffer {
  const label = escapeXml(topic.slice(0, 48));
  const bold = style === "Bold";
  const background = bold ? "#173c34" : "#edf3e8";
  const foreground = bold ? "#ffffff" : "#24342f";
  const accent = bold ? "#e86a2c" : "#286b58";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${background}"/><circle cx="${Math.round(width * .82)}" cy="${Math.round(height * .18)}" r="${Math.round(Math.min(width,height) * .16)}" fill="${accent}" opacity=".9"/><text x="8%" y="43%" fill="${foreground}" font-family="Arial,sans-serif" font-size="${Math.round(Math.min(width,height) * .09)}" font-weight="700">${label}</text><text x="8%" y="55%" fill="${foreground}" font-family="Arial,sans-serif" font-size="${Math.round(Math.min(width,height) * .045)}">Local ${style} preview · ${ratio}</text><text x="8%" y="92%" fill="${foreground}" font-family="Arial,sans-serif" font-size="${Math.round(Math.min(width,height) * .032)}">Connect an image provider for generated artwork</text></svg>`;
  return Buffer.from(svg);
}

function seedFrom(id: string, ratio: string, style: string): number {
  const value = createHash("sha256").update(`${id}:${ratio}:${style}`).digest("hex").slice(0, 8);
  return Number.parseInt(value, 16);
}

export async function generateThumbnail(
  prompt: string,
  generationId: string,
  workspaceId: string,
  outputDirectory: string,
  options: GenerateImageOptions = {},
): Promise<GeneratedImagePack> {
  const env = options.env || process.env;
  const fetcher = options.fetcher || fetch;
  const pollinationsKey = env.POLLINATIONS_KEY?.trim();
  const huggingFaceToken = env.HF_TOKEN?.trim();
  const retryDelayMs = options.retryDelayMs ?? 150;
  mkdirSync(outputDirectory, { recursive: true });

  const variants = IMAGE_VARIANTS.flatMap((ratio) =>
    STYLE_VARIANTS.map((style) => ({ ...ratio, ...style })),
  );
  const images = await Promise.all(variants.map(async (variant): Promise<GeneratedImage> => {
    const fullPrompt = `${prompt}. ${variant.instruction}. No text, watermark, logo, or invented product claims.`;
    let generated: { buffer: Buffer; mimeType: string; provider: GeneratedImage["provider"] } | null = null;
    if (pollinationsKey) {
      try {
        const result = await retry(
          () => requestPollinations(
            fullPrompt,
            variant.width,
            variant.height,
            seedFrom(generationId, variant.aspect_ratio, variant.style),
            pollinationsKey,
            fetcher,
          ),
          2,
          retryDelayMs,
        );
        generated = { ...result, provider: "pollinations" };
      } catch {
        logDevEvent("images_pollinations_failed");
      }
    }
    if (!generated && huggingFaceToken) {
      try {
        const result = await retry(
          () => requestHuggingFace(fullPrompt, variant.width, variant.height, huggingFaceToken, fetcher),
          2,
          retryDelayMs,
        );
        generated = { ...result, provider: "huggingface" };
      } catch {
        logDevEvent("images_huggingface_failed");
      }
    }

    const provider = generated?.provider || "placeholder";
    const mimeType = generated?.mimeType || "image/svg+xml";
    const extension = imageExtension(mimeType);
    const aspectSlug = variant.aspect_ratio.replace(":", "x");
    const styleSlug = variant.style.toLowerCase();
    const fileName = `${generationId}-${aspectSlug}-${styleSlug}.${extension}`;
    const filePath = resolve(outputDirectory, fileName);
    if (!filePath.startsWith(`${resolve(outputDirectory)}/`)) {
      throw new Error("Invalid generated image path.");
    }
    writeFileSync(filePath, generated?.buffer || placeholderSvg(prompt, variant.aspect_ratio, variant.style, variant.width, variant.height), {
      mode: 0o600,
    });
    return {
      id: `${aspectSlug}-${styleSlug}`,
      aspect_ratio: variant.aspect_ratio,
      style: variant.style,
      url: `/api/dev-sandbox/generation-images/${encodeURIComponent(generationId)}/${encodeURIComponent(fileName)}?workspace=${encodeURIComponent(workspaceId)}`,
      alt_text: `${variant.style} ${variant.aspect_ratio} visual concept for ${prompt.slice(0, 120)}`,
      provider,
      status: generated ? "generated" : "placeholder",
      width: variant.width,
      height: variant.height,
      fileName,
      mimeType,
    };
  }));

  const providers = [...new Set(images.map((image) => image.provider))];
  const generatedCount = images.filter((image) => image.status === "generated").length;
  return {
    images,
    provider_used: providers.length === 1 ? providers[0] : "mixed",
    status: generatedCount === images.length ? "success" : generatedCount > 0 ? "partial" : "fallback",
  };
}
