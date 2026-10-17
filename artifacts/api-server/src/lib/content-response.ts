import type { ContentPiece } from "@workspace/db";
import { removeWhatsAppContactDetails } from "./whatsapp-copy";

export function toPostResponse(post: ContentPiece, publishedPlatforms: string[] = []) {
  return {
    id: post.id,
    clientId: post.clientId,
    title: removeWhatsAppContactDetails(post.title) || post.title,
    caption: removeWhatsAppContactDetails(post.caption),
    hashtags: post.hashtags.filter((tag) => !/\d{8,}/.test(tag)),
    platforms: post.platforms,
    socialAccountIds: post.socialAccountIds,
    publishedPlatforms,
    ctaText: post.whatsappCtaUrl
      ? "Chat on WhatsApp"
      : post.ctaText ? removeWhatsAppContactDetails(post.ctaText) : null,
    mediaUrl: post.mediaUrl,
    mediaType: post.mediaType,
    thumbnailUrl: post.thumbnailUrl,
    originalMediaUrl: post.originalMediaUrl,
    aiAnalysis: removeWhatsAppContactDetails(post.aiAnalysis),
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
