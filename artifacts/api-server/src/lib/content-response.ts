import type { ContentPiece } from "@workspace/db";

export function toPostResponse(post: ContentPiece) {
  return {
    id: post.id,
    title: post.title,
    caption: post.caption,
    hashtags: post.hashtags,
    ctaText: post.ctaText,
    mediaUrl: post.mediaUrl,
    mediaType: post.mediaType,
    qualityScore: post.qualityScore,
    status: post.status === "REVIEW" ? "AWAITING_APPROVAL" : post.status,
    qualityStatus: post.qualityStatus,
    qualityReport: post.qualityReport,
    whatsappCtaUrl: post.whatsappCtaUrl,
    scheduledAt: post.scheduledAt,
    createdAt: post.createdAt,
  };
}
