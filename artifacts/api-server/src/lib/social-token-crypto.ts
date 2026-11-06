import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

function encryptionKey(): Buffer {
  const secret = process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) {
    throw new Error(
      "Social token encryption is unavailable; configure SESSION_SECRET or a server-side Supabase service key.",
    );
  }
  return createHmac("sha256", secret).update("social-token-encryption-v1").digest();
}

export function encryptSocialToken(token: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return `enc:v1:${iv.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptSocialToken(stored: string): { token: string; wasEncrypted: boolean } {
  if (!stored.startsWith("enc:v1:")) return { token: stored, wasEncrypted: false };
  const [, , ivText, tagText, encryptedText] = stored.split(":");
  if (!ivText || !tagText || !encryptedText) throw new Error("The saved social account token is invalid.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  const token = Buffer.concat([
    decipher.update(Buffer.from(encryptedText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
  return { token, wasEncrypted: true };
}

export function encryptMetadataTokens(metadata: Record<string, unknown>): Record<string, unknown> {
  const result = { ...metadata };
  for (const key of ["refreshToken", "instagramUserToken", "metaUserToken"] as const) {
    const value = result[key];
    if (typeof value === "string" && value && !value.startsWith("enc:v1:")) {
      result[key] = encryptSocialToken(value);
    }
  }
  return result;
}

export function decryptMetadataToken(metadata: Record<string, unknown>, key: string): string | null {
  const value = metadata[key];
  if (typeof value !== "string" || !value) return null;
  return decryptSocialToken(value).token;
}
