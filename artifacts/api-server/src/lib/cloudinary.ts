import { createHash, randomUUID } from "node:crypto";

export type CloudinaryResourceType = "image" | "video";

export type CloudinaryConfig = {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
};

export function getCloudinaryConfig(): CloudinaryConfig | null {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = (process.env.CLOUDINARY_API_KEY || process.env.CLOUDINARY_CLOUD_KEY)?.trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || process.env.CLOUDINARY_CLOUD_SECRET)?.trim();
  return cloudName && apiKey && apiSecret ? { cloudName, apiKey, apiSecret } : null;
}

export function cloudinaryClientFolder(clientName: string, clientId: string): string {
  const slug = clientName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "client";
  return `autocontentstudio/${slug}-${clientId.replaceAll("-", "").slice(0, 8)}`;
}

export async function createClientCloudinaryFolders(
  clientName: string,
  clientId: string,
): Promise<string | null> {
  const config = getCloudinaryConfig();
  if (!config) return null;
  const root = cloudinaryClientFolder(clientName, clientId);
  const folders = [`${root}/images`, `${root}/videos`, `${root}/audio`, `${root}/videos/branded`];
  const authorization = Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString("base64");

  for (const folder of folders) {
    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/folders/${folder.split("/").map(encodeURIComponent).join("/")}`,
      {
        method: "POST",
        headers: {
          authorization: `Basic ${authorization}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (response.ok || response.status === 409) continue;
    const detail = (await response.text()).slice(0, 300);
    throw new Error(`Cloudinary could not create a client media folder (HTTP ${response.status}): ${detail}`);
  }
  return root;
}

export function createCloudinaryUploadSignature(input: {
  folder: string;
  resourceType: CloudinaryResourceType;
}) {
  const config = getCloudinaryConfig();
  if (!config) throw new Error("Cloudinary upload is not configured.");
  const timestamp = Math.floor(Date.now() / 1000);
  const publicId = `${input.folder}/${randomUUID()}`;
  const parameters = {
    overwrite: "false",
    public_id: publicId,
    timestamp: String(timestamp),
  };
  const payload = Object.keys(parameters)
    .sort()
    .map((key) => `${key}=${parameters[key as keyof typeof parameters]}`)
    .join("&");
  const signature = createHash("sha1")
    .update(`${payload}${config.apiSecret}`)
    .digest("hex");
  return {
    cloudName: config.cloudName,
    apiKey: config.apiKey,
    timestamp,
    signature,
    folder: input.folder,
    publicId,
    resourceType: input.resourceType,
    uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/${input.resourceType}/upload`,
  };
}

export async function verifyCloudinaryUpload(
  publicId: string,
  resourceType: CloudinaryResourceType,
): Promise<{ secureUrl: string; bytes: number; format: string; resourceType: string } | null> {
  const config = getCloudinaryConfig();
  if (!config) return null;
  if (!/^[a-zA-Z0-9/_-]{1,220}$/.test(publicId)) return null;
  const authorization = Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString("base64");
  const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/resources/${resourceType}/upload/${publicId.split("/").map(encodeURIComponent).join("/")}`;
  const response = await fetch(url, {
    headers: { authorization: `Basic ${authorization}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) return null;
  const result = await response.json() as Record<string, unknown>;
  if (
    typeof result.secure_url !== "string" ||
    typeof result.public_id !== "string" ||
    result.public_id !== publicId ||
    typeof result.bytes !== "number" ||
    typeof result.format !== "string" ||
    typeof result.resource_type !== "string" ||
    !result.secure_url.startsWith(`https://res.cloudinary.com/${config.cloudName}/`)
  ) return null;
  return {
    secureUrl: result.secure_url,
    bytes: result.bytes,
    format: result.format,
    resourceType: result.resource_type,
  };
}
