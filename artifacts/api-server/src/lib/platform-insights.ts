import type { SocialPlatform } from "@workspace/db";

export type InsightMetric = "reach" | "views" | "likes" | "comments";
export type PlatformInsights = Record<InsightMetric, number | null> & {
  unsupportedMetrics: InsightMetric[];
};

export class PlatformInsightsError extends Error {
  constructor(readonly statusCode: number) {
    super("The platform could not return post insights.");
  }
}

const METRICS: InsightMetric[] = ["reach", "views", "likes", "comments"];

function nonNegativeInteger(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return null;
}

function totalFromSummary(value: unknown): number | null {
  if (!value || typeof value !== "object") return null;
  const object = value as Record<string, unknown>;
  const summary = object.summary && typeof object.summary === "object"
    ? object.summary as Record<string, unknown>
    : object;
  return nonNegativeInteger(summary.total_count ?? summary.totalLikes ?? summary.totalFirstLevelComments);
}

function valueFromMetaInsights(payload: Record<string, unknown>, name: string): number | null {
  if (!Array.isArray(payload.data)) return null;
  const metric = payload.data.find((item) =>
    item && typeof item === "object" && (item as Record<string, unknown>).name === name,
  ) as Record<string, unknown> | undefined;
  if (!metric || !Array.isArray(metric.values) || !metric.values[0]) return null;
  const first = metric.values[0] as Record<string, unknown>;
  const value = nonNegativeInteger(first.value);
  if (value !== null) return value;
  if (first.value && typeof first.value === "object") {
    return Object.values(first.value as Record<string, unknown>)
      .reduce<number>((sum, count) => sum + (nonNegativeInteger(count) ?? 0), 0);
  }
  return null;
}

async function requestJson(
  url: string,
  token: string,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
  });
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  const envelope = payload.data && typeof payload.data === "object" && !Array.isArray(payload.data)
    ? payload.data as Record<string, unknown>
    : payload;
  const error = payload.error && typeof payload.error === "object"
    ? payload.error as Record<string, unknown>
    : null;
  const errorCode = error?.code;
  if (!response.ok || (errorCode && errorCode !== "ok" && errorCode !== 0)) {
    throw new PlatformInsightsError(response.status || 400);
  }
  return envelope;
}

async function metaInsights(
  platform: "facebook" | "instagram",
  externalPostId: string,
  token: string,
): Promise<PlatformInsights> {
  const version = process.env.META_GRAPH_API_VERSION || "v26.0";
  const postId = encodeURIComponent(externalPostId);
  if (platform === "instagram") {
    const url = new URL(`https://graph.facebook.com/${version}/${postId}/insights`);
    url.searchParams.set("metric", "views,reach,likes,comments");
    const payload = await requestJson(url.toString(), token);
    const values = {
      reach: valueFromMetaInsights(payload, "reach"),
      views: valueFromMetaInsights(payload, "views"),
      likes: valueFromMetaInsights(payload, "likes"),
      comments: valueFromMetaInsights(payload, "comments"),
    };
    return {
      ...values,
      unsupportedMetrics: METRICS.filter((metric) => values[metric] === null),
    };
  }

  const [insights, post] = await Promise.all([
    requestJson(
      `https://graph.facebook.com/${version}/${postId}/insights?metric=post_impressions_unique`,
      token,
    ),
    requestJson(
      `https://graph.facebook.com/${version}/${postId}?fields=likes.summary(true),comments.summary(true)`,
      token,
    ),
  ]);
  const values = {
    reach: valueFromMetaInsights(insights, "post_impressions_unique"),
    views: null,
    likes: totalFromSummary(post.likes),
    comments: totalFromSummary(post.comments),
  };
  return {
    ...values,
    unsupportedMetrics: METRICS.filter((metric) => values[metric] === null),
  };
}

async function tiktokInsights(externalPostId: string, token: string): Promise<PlatformInsights> {
  const status = await requestJson(
    "https://open.tiktokapis.com/v2/post/publish/status/fetch/",
    token,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ publish_id: externalPostId }) },
  );
  const publishedIds = status.publicly_available_post_id ?? status.publicaly_available_post_id;
  const publicIds = Array.isArray(publishedIds)
    ? publishedIds.filter((value): value is string => typeof value === "string")
    : [];
  const videoId = publicIds[0];
  if (!videoId) {
    throw new PlatformInsightsError(404);
  }
  const url = new URL("https://open.tiktokapis.com/v2/video/query/");
  url.searchParams.set("fields", "id,view_count,like_count,comment_count");
  const result = await requestJson(url.toString(), token, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filters: { video_ids: [videoId] } }),
  });
  const videos = Array.isArray(result.videos) ? result.videos : [];
  const video = videos[0] && typeof videos[0] === "object"
    ? videos[0] as Record<string, unknown>
    : {};
  const values = {
    reach: null,
    views: nonNegativeInteger(video.view_count),
    likes: nonNegativeInteger(video.like_count),
    comments: nonNegativeInteger(video.comment_count),
  };
  return {
    ...values,
    unsupportedMetrics: METRICS.filter((metric) => values[metric] === null),
  };
}

async function linkedInInsights(externalPostId: string, token: string): Promise<PlatformInsights> {
  const url = `https://api.linkedin.com/rest/socialActions/${encodeURIComponent(externalPostId)}`;
  const payload = await requestJson(url, token, {
    headers: {
      "LinkedIn-Version": process.env.LINKEDIN_API_VERSION || "202606",
      "X-Restli-Protocol-Version": "2.0.0",
    },
  });
  const likes = payload.likesSummary && typeof payload.likesSummary === "object"
    ? payload.likesSummary as Record<string, unknown>
    : {};
  const comments = payload.commentsSummary && typeof payload.commentsSummary === "object"
    ? payload.commentsSummary as Record<string, unknown>
    : {};
  const values = {
    reach: null,
    views: null,
    likes: nonNegativeInteger(likes.totalLikes),
    comments: nonNegativeInteger(comments.totalFirstLevelComments),
  };
  return {
    ...values,
    unsupportedMetrics: METRICS.filter((metric) => values[metric] === null),
  };
}

async function xInsights(externalPostId: string, token: string): Promise<PlatformInsights> {
  const url = new URL(`https://api.x.com/2/tweets/${encodeURIComponent(externalPostId)}`);
  url.searchParams.set("tweet.fields", "public_metrics");
  const payload = await requestJson(url.toString(), token);
  const tweet = payload;
  const metrics = tweet.public_metrics && typeof tweet.public_metrics === "object"
    ? tweet.public_metrics as Record<string, unknown>
    : {};
  const values = {
    reach: null,
    views: nonNegativeInteger(metrics.impression_count),
    likes: nonNegativeInteger(metrics.like_count),
    comments: nonNegativeInteger(metrics.reply_count),
  };
  return {
    ...values,
    unsupportedMetrics: METRICS.filter((metric) => values[metric] === null),
  };
}

export async function fetchPlatformInsights(input: {
  platform: SocialPlatform;
  externalPostId: string;
  accessToken: string;
}): Promise<PlatformInsights> {
  switch (input.platform) {
    case "facebook":
    case "instagram":
      return metaInsights(input.platform, input.externalPostId, input.accessToken);
    case "tiktok":
      return tiktokInsights(input.externalPostId, input.accessToken);
    case "linkedin":
      return linkedInInsights(input.externalPostId, input.accessToken);
    case "x":
      return xInsights(input.externalPostId, input.accessToken);
  }
}
