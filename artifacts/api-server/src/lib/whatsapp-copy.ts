export function removeWhatsAppContactDetails(text: string | null): string | null {
  if (text === null) return null;
  return text
    .replace(/https?:\/\/(?:www\.)?(?:wa\.me|api\.whatsapp\.com)\/[^\s)]+/gi, "")
    .replace(/\b(?:message|chat|contact)\s+(?:with\s+)?(?:us\s+)?(?:on|via)\s+whatsapp\b[^.\n]*[.!?]?/gi, "")
    .replace(/\bwhatsapp(?:\s+(?:number|contact))?\s*:?\s*\+?\d[\d\s().-]{6,}\d/gi, "")
    .replace(/\+?\d(?:[\s().-]*\d){8,}/g, "")
    .replace(/[ \t]*[:;,][ \t]*(?=\n|$)/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function whatsappEnquiryMessage(
  caption: string | null,
  context?: { businessName?: string | null; productName?: string | null; productPrice?: string | null },
): string {
  const safeCaption = removeWhatsAppContactDetails(caption);
  if (!safeCaption) return "Hello! Can I get more information about this post?";
  const lines = ["Hello! I want to order from this business."];
  if (context?.businessName?.trim()) lines.push(`Business: ${context.businessName.trim()}`);
  if (context?.productName?.trim()) lines.push(`Product: ${context.productName.trim()}`);
  if (context?.productPrice?.trim()) lines.push(`Saved price: ${context.productPrice.trim()}`);
  lines.push("Post caption:", safeCaption);
  return lines.join("\n");
}
