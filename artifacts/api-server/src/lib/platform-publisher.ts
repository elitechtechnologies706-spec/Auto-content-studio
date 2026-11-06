import type { ContentPiece, SocialAccount, SocialPlatform } from "@workspace/db";
import { db, mediaAssetsTable, socialAccountsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { accountWithUsableToken } from "./social-account-tokens";
import { createCloudinaryDeliveryUrl } from "./cloudinary";

export type PlatformPublishResult =
  | { platform: SocialPlatform; success: true; externalId: string | null; note: string }
  | { platform: SocialPlatform; success: false; externalId: null; note: string };

type PublishInput = {
  account: SocialAccount;
  post: ContentPiece;
  mediaReadUrl: string | null;
};

function postText(post: ContentPiece): string {
  const hashtags = post.hashtags.join(" ");
  const parts = [post.caption?.trim(), hashtags, post.ctaText?.trim()];
  const text = parts.filter(Boolean).join("\n\n");
  return post.whatsappCtaUrl && !text.includes(post.whatsappCtaUrl)
    ? `${text}\n\n${post.whatsappCtaUrl}`
    : text;
}

function getMessage(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const object = payload as Record<string, unknown>;
  const error = object.error;
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const detail = error as Record<string, unknown>;
    if (typeof detail.message === "string") return detail.message;
    if (typeof detail.code === "string") return detail.code;
  }
  if (typeof object.message === "string") return object.message;
  return "";
}

async function requestJson(
  url: string,
  init: RequestInit,
  secrets: string[] = [],
): Promise<{ data: Record<string, unknown>; response: Response }> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(30_000),
  });
  const raw = await response.text();
  let data: Record<string, unknown> = {};
  try {
    data = raw ? JSON.parse(raw) as Record<string, unknown> : {};
  } catch {
    data = { message: raw };
  }
  const message = getMessage(data);
  const appError = data.error && typeof data.error === "object"
    ? (data.error as Record<string, unknown>).code
    : null;
  if (!response.ok || (appError && appError !== "ok" && appError !== 0)) {
    let safeMessage = message || `Platform API returned HTTP ${response.status}.`;
    for (const secret of secrets) {
      if (secret) safeMessage = safeMessage.replaceAll(secret, "[redacted]");
    }
    throw new Error(safeMessage.slice(0, 350));
  }
  return { data, response };
}

function accountTarget(account: SocialAccount): string {
  return account.pageId?.trim() || account.accountId?.trim() || "";
}

async function downloadMedia(
  mediaUrl: string,
  maxBytes: number,
  secrets: string[],
): Promise<{ bytes: Uint8Array; contentType: string }> {
  const response = await fetch(mediaUrl, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Private media download failed with HTTP ${response.status}.`);
  const contentLength = Number(response.headers.get("content-length") ?? 0);
  if (contentLength > maxBytes) throw new Error("Media is larger than this platform allows.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw new Error("Media is larger than this platform allows.");
  const contentType = response.headers.get("content-type")?.split(";")[0] || "application/octet-stream";
  const error = (message: string) => {
    let safe = message;
    for (const secret of secrets) if (secret) safe = safe.replaceAll(secret, "[redacted]");
    return new Error(safe);
  };
  if (bytes.byteLength === 0) throw error("The selected media file is empty.");
  return { bytes, contentType };
}

async function publishMeta(
  account: SocialAccount,
  post: ContentPiece,
  mediaReadUrl: string | null,
  token: string,
): Promise<string> {
  const target = accountTarget(account);
  if (!target) throw new Error("Meta account is missing its Page or Instagram account ID.");
  const version = process.env.META_GRAPH_API_VERSION || "v26.0";
  const text = postText(post);
  const isInstagram = account.platform === "instagram";
  const isVideo = post.mediaType?.startsWith("video/") ?? false;

  if (isInstagram) {
    if (!mediaReadUrl) throw new Error("Instagram publishing requires an uploaded image or video.");
    const fields = new URLSearchParams({ caption: text });
    if (isVideo) {
      fields.set("media_type", "REELS");
      fields.set("video_url", mediaReadUrl);
    } else {
      fields.set("image_url", mediaReadUrl);
    }
    const created = await requestJson(
      `https://graph.facebook.com/${version}/${encodeURIComponent(target)}/media`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: fields,
      },
      [token, mediaReadUrl],
    );
    const containerId = typeof created.data.id === "string" ? created.data.id : "";
    if (!containerId) throw new Error("Instagram did not return a media container ID.");

    if (isVideo) {
      let ready = false;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        const status = await requestJson(
          `https://graph.facebook.com/${version}/${encodeURIComponent(containerId)}?fields=status_code`,
          { headers: { Authorization: `Bearer ${token}` } },
          [token],
        );
        const code = status.data.status_code;
        if (code === "ERROR") throw new Error("Instagram could not process the uploaded video.");
        if (code === "FINISHED") {
          ready = true;
          break;
        }
      }
      if (!ready) throw new Error("Instagram video processing did not finish before the publish window.");
    }
    const publishFields = new URLSearchParams({ creation_id: containerId });
    const published = await requestJson(
      `https://graph.facebook.com/${version}/${encodeURIComponent(target)}/media_publish`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: publishFields,
      },
      [token],
    );
    return typeof published.data.id === "string" ? published.data.id : containerId;
  }

  const path = mediaReadUrl
    ? isVideo
      ? `/${encodeURIComponent(target)}/videos`
      : `/${encodeURIComponent(target)}/photos`
    : `/${encodeURIComponent(target)}/feed`;
  const fields = new URLSearchParams();
  if (mediaReadUrl) {
    fields.set(isVideo ? "file_url" : "url", mediaReadUrl);
    fields.set(isVideo ? "description" : "caption", text);
  } else {
    fields.set("message", text);
  }
  const published = await requestJson(
    `https://graph.facebook.com/${version}${path}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: fields,
    },
    [token, mediaReadUrl ?? ""],
  );
  const id = typeof published.data.id === "string" ? published.data.id : null;
  if (!id) throw new Error("Meta did not return a published post ID.");
  return id;
}

async function publishTikTok(
  post: ContentPiece,
  mediaReadUrl: string | null,
  token: string,
): Promise<string> {
  if (!mediaReadUrl) throw new Error("TikTok publishing requires an uploaded image or video.");
  const text = postText(post);
  const isVideo = post.mediaType?.startsWith("video/") ?? false;
  const sourceInfo = isVideo
    ? await (async () => {
        const file = await downloadMedia(mediaReadUrl, 30 * 1024 * 1024, [token, mediaReadUrl]);
        const init = await requestJson(
          "https://open.tiktokapis.com/v2/post/publish/video/init/",
          {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
            body: JSON.stringify({
              post_info: {
                title: text.slice(0, 90),
                privacy_level: "PUBLIC_TO_EVERYONE",
                disable_comment: false,
                disable_duet: false,
                disable_stitch: false,
              },
              source_info: {
                source: "FILE_UPLOAD",
                video_size: file.bytes.byteLength,
                chunk_size: file.bytes.byteLength,
                total_chunk_count: 1,
              },
            }),
          },
          [token, mediaReadUrl],
        );
        const initData = init.data.data as Record<string, unknown> | undefined;
        const uploadUrl = typeof initData?.upload_url === "string" ? initData.upload_url : "";
        const publishId = typeof initData?.publish_id === "string" ? initData.publish_id : "";
        if (!uploadUrl || !publishId) throw new Error("TikTok did not provide a video upload session.");
        const upload = await fetch(uploadUrl, {
          method: "PUT",
          headers: {
            "Content-Type": file.contentType,
            "Content-Range": `bytes 0-${file.bytes.byteLength - 1}/${file.bytes.byteLength}`,
          },
          body: file.bytes,
          signal: AbortSignal.timeout(60_000),
        });
        if (!upload.ok) throw new Error(`TikTok video upload failed with HTTP ${upload.status}.`);
        return { publish_id: publishId };
      })()
    : null;
  const url = isVideo
    ? null
    : "https://open.tiktokapis.com/v2/post/publish/content/init/";
  const body = {
        post_info: {
          title: text.slice(0, 90),
          description: text,
          privacy_level: "PUBLIC_TO_EVERYONE",
          disable_comment: false,
          auto_add_music: true,
        },
        source_info: {
          source: "PULL_FROM_URL",
          photo_images: [mediaReadUrl],
          photo_cover_index: 0,
        },
        post_mode: "DIRECT_POST",
        media_type: "PHOTO",
      };
  const result = url
    ? await requestJson(
        url,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
          body: JSON.stringify(body),
        },
        [token, mediaReadUrl],
      )
    : null;
  const data = (sourceInfo?.publish_id ? sourceInfo : result?.data.data) as Record<string, unknown> | undefined;
  const publishId = typeof data?.publish_id === "string" ? data.publish_id : "";
  if (!publishId) throw new Error("TikTok did not return a publish request ID.");
  return publishId;
}

async function publishLinkedIn(account: SocialAccount, post: ContentPiece, token: string, mediaReadUrl: string | null): Promise<string | null> {
  const target = accountTarget(account);
  if (!target) throw new Error("LinkedIn account is missing its member or organization ID.");
  const author = target.startsWith("urn:li:")
    ? target
    : `urn:li:organization:${target}`;
  let imageUrn: string | null = null;
  if (mediaReadUrl && post.mediaType?.startsWith("image/") && post.mediaType !== "image/svg+xml") {
    const init = await requestJson(
      "https://api.linkedin.com/rest/images?action=initializeUpload",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "LinkedIn-Version": process.env.LINKEDIN_API_VERSION || "202606",
          "X-Restli-Protocol-Version": "2.0.0",
        },
        body: JSON.stringify({ initializeUploadRequest: { owner: author } }),
      },
      [token],
    );
    const uploadData = init.data.value as Record<string, unknown> | undefined;
    const uploadUrl = typeof uploadData?.uploadUrl === "string" ? uploadData.uploadUrl : "";
    imageUrn = typeof uploadData?.image === "string" ? uploadData.image : null;
    if (!uploadUrl || !imageUrn) throw new Error("LinkedIn did not return an image upload session.");
    const image = await downloadMedia(mediaReadUrl, 50 * 1024 * 1024, [token, mediaReadUrl]);
    const uploaded = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": image.contentType },
      body: image.bytes,
      signal: AbortSignal.timeout(60_000),
    });
    if (!uploaded.ok) throw new Error(`LinkedIn image upload failed with HTTP ${uploaded.status}.`);
  }

  const result = await requestJson(
    "https://api.linkedin.com/rest/posts",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "LinkedIn-Version": process.env.LINKEDIN_API_VERSION || "202606",
        "X-Restli-Protocol-Version": "2.0.0",
      },
      body: JSON.stringify({
        author,
        commentary: postText(post),
        visibility: "PUBLIC",
        distribution: {
          feedDistribution: "MAIN_FEED",
          targetEntities: [],
          thirdPartyDistributionChannels: [],
        },
        lifecycleState: "PUBLISHED",
        isReshareDisabledByAuthor: false,
        ...(imageUrn
          ? { content: { media: { title: { text: post.title.slice(0, 200) }, id: imageUrn } } }
          : {}),
      }),
    },
    [token],
  );
  return result.response.headers.get("x-restli-id") ||
    (typeof result.data.id === "string" ? result.data.id : null);
}

async function publishX(post: ContentPiece, token: string, mediaReadUrl: string | null): Promise<string | null> {
  let mediaId: string | null = null;
  if (mediaReadUrl && post.mediaType?.startsWith("image/") && post.mediaType !== "image/svg+xml") {
    const maxBytes = post.mediaType === "image/gif" ? 15 * 1024 * 1024 : 5 * 1024 * 1024;
    const media = await downloadMedia(mediaReadUrl, maxBytes, [token, mediaReadUrl]);
    const upload = await requestJson(
      "https://api.x.com/2/media/upload",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          media_data: Buffer.from(media.bytes).toString("base64"),
          media_category: post.mediaType === "image/gif" ? "tweet_gif" : "tweet_image",
        }),
      },
      [token, mediaReadUrl],
    );
    const mediaData = upload.data.data as Record<string, unknown> | undefined;
    mediaId = typeof mediaData?.id === "string"
      ? mediaData.id
      : typeof mediaData?.media_id === "string" ? mediaData.media_id : null;
    if (!mediaId) throw new Error("X did not return an uploaded media ID.");
  }
  const result = await requestJson(
    "https://api.x.com/2/tweets",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        text: postText(post).slice(0, 280),
        ...(mediaId ? { media: { media_ids: [mediaId] } } : {}),
      }),
    },
    [token],
  );
  const data = result.data.data as Record<string, unknown> | undefined;
  return typeof data?.id === "string" ? data.id : null;
}

import { removeWhatsAppContactDetails } from "./whatsapp-copy";

export async function publishToPlatform(input: PublishInput): Promise<PlatformPublishResult> {
  const platform = (input.account.platform === "twitter" ? "x" : input.account.platform) as SocialPlatform;
  const post = {
    ...input.post,
    caption: removeWhatsAppContactDetails(input.post.caption) ?? "",
  };
  let statusAccount = input.account;
  try {
    const account = await accountWithUsableToken(input.account);
    statusAccount = account;
    const token = account.accessToken?.trim();
    if (!token) throw new Error(`${platform} has no usable access token. Reconnect this account to publish.`);
    let mediaReadUrl: string | null = null;
    if (post.mediaUrl && !post.mediaUrl.startsWith("data:")) {
      const cloudinaryRoute = post.mediaUrl.match(/^\/api\/media-assets\/([0-9a-f-]{36})\/content$/i);
      if (cloudinaryRoute) {
        const [asset] = await db.select().from(mediaAssetsTable)
          .where(eq(mediaAssetsTable.id, cloudinaryRoute[1])).limit(1);
        if (!asset || asset.userId !== post.userId || asset.provider !== "cloudinary" ||
          (post.clientId && asset.clientId !== post.clientId) || !asset.publicId) {
          throw new Error("The post media is not available to this account.");
        }
        const deliveryType = asset.metadata.deliveryType === "authenticated" ? "authenticated" : "upload";
        mediaReadUrl = deliveryType === "authenticated"
          ? createCloudinaryDeliveryUrl({
              publicId: asset.publicId,
              resourceType: asset.mediaType.startsWith("video/") ? "video" : "image",
              deliveryType,
              version: typeof asset.metadata.version === "number" ? asset.metadata.version : null,
            })
          : asset.publicUrl;
        if (!mediaReadUrl) throw new Error("The Cloudinary media URL is unavailable.");
      } else if (post.mediaUrl.startsWith("https://res.cloudinary.com/")) {
        mediaReadUrl = post.mediaUrl;
      } else {
        const { createTemporaryMediaReadUrl } = await import("./app-storage");
        mediaReadUrl = await createTemporaryMediaReadUrl(post.userId, post.mediaUrl);
      }
    }

    let externalId: string | null;
    switch (platform) {
      case "facebook":
      case "instagram":
        externalId = await publishMeta(account, post, mediaReadUrl, token);
        break;
      case "tiktok":
        externalId = await publishTikTok(post, mediaReadUrl, token);
        break;
      case "linkedin":
        externalId = await publishLinkedIn(account, post, token, mediaReadUrl);
        break;
      case "x":
        externalId = await publishX(post, token, mediaReadUrl);
        break;
      default:
        throw new Error(`Unsupported platform: ${platform}.`);
    }
    const videoWasNotAttached =
      (platform === "linkedin" || platform === "x") &&
      Boolean(post.mediaType?.startsWith("video/"));
    const processingNote = platform === "tiktok"
      ? " TikTok may still be processing the accepted request."
      : "";
    return {
      platform,
      success: true,
      externalId,
      note: `${platform}: platform accepted the post${externalId ? ` (${externalId})` : ""}.${videoWasNotAttached ? " Video media was not attached; the post contains text only." : ""}${processingNote}`,
    };
  } catch (error) {
    const note = error instanceof Error ? error.message : `${platform} API request failed.`;
    const lowerNote = note.toLowerCase();
    const nextStatus =
      /permission|scope|http 403/.test(lowerNote)
        ? "needs_permissions"
        : /expired|http 401|invalid token|unauthorized/.test(lowerNote)
          ? "expired"
          : null;
    if (nextStatus) {
      await db.update(socialAccountsTable)
        .set({
          status: nextStatus,
          metadata: { ...(statusAccount.metadata ?? {}), lastError: note.slice(0, 350) },
          updatedAt: new Date(),
        })
        .where(eq(socialAccountsTable.id, statusAccount.id));
    }
    return { platform, success: false, externalId: null, note: `${platform}: ${note}`.slice(0, 500) };
  }
}
