import { SOCIAL_PLATFORMS, type SocialPlatform } from "@workspace/db";

const validPlatforms = new Set<string>(SOCIAL_PLATFORMS);

function uniquePlatforms(values: readonly string[] | null | undefined): SocialPlatform[] {
  if (!values) return [];
  return [...new Set(values.filter((value): value is SocialPlatform => validPlatforms.has(value)))];
}

export function selectPostPlatforms(
  requested: readonly string[] | undefined,
  savedPlatforms: readonly string[] | null | undefined,
  currentPlatforms: readonly string[] = [],
): SocialPlatform[] {
  const requestedOrCurrent = uniquePlatforms(requested === undefined ? currentPlatforms : requested);
  return requestedOrCurrent.length > 0
    ? requestedOrCurrent
    : uniquePlatforms(savedPlatforms);
}
