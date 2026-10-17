import type { ContentPiece } from "@workspace/db";

export function toPostResponse(post: ContentPiece, publishedPlatforms: string[] = []) {
  return {
    id: post.id,
    clientId: post.clientId,
    title: post.title,
    caption: post.caption,
    hashtags: post.hashtags,
    platforms: post.platforms,
    socialAccountIds: post.socialAccountIds,
    publishedPlatforms,
    ctaText: post.ctaText,
    mediaUrl: post.mediaUrl,
    mediaType: post.mediaType,
    thumbnailUrl: post.thumbnailUrl,
    originalMediaUrl: post.originalMediaUrl,
    aiAnalysis: post.aiAnalysis,
    websiteLink: post.websiteLink,
    qualityScore: post.qualityScore,
    status: post.status === "REVIEW" ? "AWAITING_APPROVAL" : post.status,
    qualityStatus: post.qualityStatus,
    qualityReport: post.qualityReport,
    whatsappCtaUrl: post.whatsappCtaUrl,
    scheduledAt: post.scheduledAt,
    createdAt: post.createdAt,
  };
}
