type ReviewFlag = "PASS" | "REVIEW";

export function evaluatePostQuality(
  caption: string,
  hashtags: string[],
  brandTone: ReviewFlag,
) {
  const captionLengthPass = caption.trim().length >= 20 && caption.trim().length <= 2200;
  const hashtagCountPass = hashtags.length >= 5 && hashtags.length <= 10;
  const brandTonePass = brandTone === "PASS";
  const score =
    (captionLengthPass ? 30 : 0) +
    (hashtagCountPass ? 30 : 0) +
    (brandTonePass ? 40 : 0);
  const notes: string[] = [];
  if (!captionLengthPass) notes.push("Caption should be between 20 and 2,200 characters.");
  if (!hashtagCountPass) notes.push("Use 5 to 10 unique hashtags.");
  if (!brandTonePass) notes.push("Review the caption against the saved brand tone.");

  return {
    score,
    checks: {
      captionLength: { status: captionLengthPass ? "PASS" : "REVIEW", characters: caption.length },
      hashtags: { status: hashtagCountPass ? "PASS" : "REVIEW", count: hashtags.length },
      brandTone: { status: brandTonePass ? "PASS" : "REVIEW" },
    },
    notes,
  };
}
