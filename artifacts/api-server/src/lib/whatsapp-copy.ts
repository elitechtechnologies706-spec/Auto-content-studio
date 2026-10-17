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

export function whatsappEnquiryMessage(caption: string | null): string {
  const safeCaption = removeWhatsAppContactDetails(caption);
  return safeCaption
    ? `Hello! I'm interested in this post:\n${safeCaption}`
    : "Hello! Can I get more information about this post?";
}
