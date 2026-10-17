import { randomUUID } from "node:crypto";
import { Storage } from "@google-cloud/storage";

const SIDECAR_URL = "http://127.0.0.1:1106";
const storage = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${SIDECAR_URL}/token`,
    type: "external_account",
    credential_source: {
      url: `${SIDECAR_URL}/credential`,
      format: { type: "json", subject_token_field_name: "access_token" },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});

export const ALLOWED_MEDIA_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
]);

function privateObjectPath(userId: string, objectName: string): string {
  const privateDir = process.env.PRIVATE_OBJECT_DIR;
  if (!privateDir) throw new Error("Private App Storage is not configured.");
  const fullPath = `${privateDir.replace(/\/+$/, "")}/${objectName}`;
  const parts = fullPath.split("/").filter(Boolean);
  const bucketName = parts.shift();
  const fileName = parts.join("/");
  if (!bucketName || !fileName) throw new Error("Invalid private storage path.");
  void userId;
  return `/${bucketName}/${fileName}`;
}

function getOwnedFile(userId: string, objectPath: string) {
  if (!objectPath.startsWith("/objects/")) throw new Error("Invalid media path.");
  const objectName = objectPath.slice("/objects/".length);
  const prefix = `uploads/${userId}/`;
  const objectId = objectName.startsWith(prefix)
    ? objectName.slice(prefix.length)
    : "";
  if (!/^[0-9a-f-]{36}$/i.test(objectId)) {
    throw new Error("You cannot access this media file.");
  }

  const storagePath = privateObjectPath(userId, objectName);
  const [bucketName, ...pathParts] = storagePath.slice(1).split("/");
  if (!bucketName || pathParts.length === 0) throw new Error("Invalid media path.");
  return storage.bucket(bucketName).file(pathParts.join("/"));
}

export async function createPrivateUpload(userId: string) {
  const objectName = `uploads/${userId}/${randomUUID()}`;
  const storagePath = privateObjectPath(userId, objectName);
  const [bucketName, ...pathParts] = storagePath.slice(1).split("/");
  if (!bucketName || pathParts.length === 0) throw new Error("Invalid media path.");

  const response = await fetch(`${SIDECAR_URL}/object-storage/signed-object-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bucket_name: bucketName,
      object_name: pathParts.join("/"),
      method: "PUT",
      expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(`Could not create an upload link (storage returned ${response.status}).`);
  }
  const result = (await response.json()) as { signed_url?: unknown };
  if (typeof result.signed_url !== "string") {
    throw new Error("Storage did not return an upload link.");
  }
  return {
    uploadURL: result.signed_url,
    objectPath: `/objects/${objectName}`,
  };
}

export async function savePrivateDerivedMedia(
  userId: string,
  bytes: Buffer,
  contentType: string,
): Promise<string> {
  const objectName = `uploads/${userId}/${randomUUID()}`;
  const storagePath = privateObjectPath(userId, objectName);
  const [bucketName, ...pathParts] = storagePath.slice(1).split("/");
  if (!bucketName || pathParts.length === 0) throw new Error("Invalid private storage path.");
  const file = storage.bucket(bucketName).file(pathParts.join("/"));
  await file.save(bytes, {
    resumable: false,
    metadata: {
      contentType,
      metadata: { ownerUserId: userId },
    },
  });
  return `/api/storage/objects/${objectName}`;
}

export async function getOwnedMediaFile(userId: string, objectPath: string) {
  const file = getOwnedFile(userId, objectPath);
  const [exists] = await file.exists();
  if (!exists) throw new Error("Media file was not found.");
  const [metadata] = await file.getMetadata();
  return {
    file,
    contentType: typeof metadata.contentType === "string"
      ? metadata.contentType
      : "application/octet-stream",
    size: Number(metadata.size ?? 0),
  };
}

export async function deleteOwnedMediaFile(userId: string, objectPath: string): Promise<void> {
  const file = getOwnedFile(userId, objectPath);
  await file.delete({ ignoreNotFound: true });
}

export async function completePrivateUpload(userId: string, objectPath: string) {
  const media = await getOwnedMediaFile(userId, objectPath);
  if (!ALLOWED_MEDIA_TYPES.has(media.contentType)) {
    throw new Error("This file type is not supported.");
  }
  const maxBytes = 1024 * 1024 * 1024;
  if (media.size <= 0 || media.size > maxBytes) {
    throw new Error("The uploaded file has an invalid size.");
  }
  await media.file.setMetadata({ metadata: { ownerUserId: userId } });
  return {
    mediaUrl: `/api/storage${objectPath}`,
    mediaType: media.contentType,
    sizeBytes: media.size,
  };
}

export async function createTemporaryMediaReadUrl(
  userId: string,
  mediaUrl: string | null,
): Promise<string | null> {
  if (!mediaUrl || mediaUrl.startsWith("data:")) return null;
  const prefix = `/api/storage/objects/uploads/${userId}/`;
  if (!mediaUrl.startsWith(prefix)) {
    throw new Error("Media does not belong to the authenticated account.");
  }
  const objectPath = mediaUrl.slice("/api/storage".length);
  const media = await getOwnedMediaFile(userId, objectPath);
  const [signedUrl] = await media.file.getSignedUrl({
    action: "read",
    expires: Date.now() + 15 * 60 * 1000,
  });
  return signedUrl;
}
