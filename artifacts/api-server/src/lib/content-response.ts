import type { ContentPiece } from "@workspace/db";
import { removeWhatsAppContactDetails, whatsappEnquiryMessage } from "./whatsapp-copy";

export function whatsappCaptionUrl(url: string | null, caption: string | null): string | null {
  if (!url || !caption?.trim()) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.hostname !== "wa.me") return url;
    const existing = parsed.searchParams.get("text") || "";
    const marker = "Post caption:\n";
    const prefix = existing.includes(marker) ? existing.slice(0, existing.indexOf(marker) + marker.length) : "Hello! I'm interested in this post:\n";
    parsed.searchParams.set("text", `${prefix}${removeWhatsAppContactDetails(caption) || ""}`);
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
    viralScore: post.viralScore ?? null,
    viralScoreFactors: post.viralScoreFactors ?? null,
    status: post.status === "REVIEW" ? "AWAITING_APPROVAL" : post.status,
    qualityStatus: post.qualityStatus,
    qualityReport: post.qualityReport,
    whatsappCtaUrl: whatsappCaptionUrl(post.whatsappCtaUrl, caption),
    scheduledAt: post.scheduledAt,
    createdAt: post.createdAt,
  };
}
