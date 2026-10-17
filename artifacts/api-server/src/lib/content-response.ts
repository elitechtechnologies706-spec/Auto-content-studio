import type { ContentPiece } from "@workspace/db";
import { removeWhatsAppContactDetails, whatsappEnquiryMessage } from "./whatsapp-copy";

export function whatsappCaptionUrl(url: string | null, caption: string | null): string | null {
  if (!url || !caption?.trim()) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.hostname !== "wa.me") return url;
    parsed.searchParams.set("text", whatsappEnquiryMessage(caption));
    return parsed.toString();
  } catch {
    return url;
  }
}

export function toPostResponse(post: ContentPiece, publishedPlatforms: string[] = []) {
  const caption = removeWhatsAppContactDetails(post.caption);
  return {
    id: post.id,
    clientId: post.clientId,
    title: removeWhatsAppContactDetails(post.title) || post.title,
    caption,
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
    whatsappCtaUrl: whatsappCaptionUrl(post.whatsappCtaUrl, caption),
    scheduledAt: post.scheduledAt,
    createdAt: post.createdAt,
  };
}
