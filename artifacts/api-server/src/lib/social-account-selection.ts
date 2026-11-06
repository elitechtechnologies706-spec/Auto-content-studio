import { and, eq, inArray } from "drizzle-orm";
import {
  db,
  socialAccountsTable,
  type ContentPiece,
  type SocialAccount,
  type SocialPlatform,
} from "@workspace/db";

function publishingPlatform(platform: string): string {
  return platform === "twitter" ? "x" : platform;
}

export async function validateSocialAccountIds(
  userId: string,
  accountIds: string[],
  platforms?: SocialPlatform[],
): Promise<string | null> {
  const uniqueIds = [...new Set(accountIds)];
  if (uniqueIds.length !== accountIds.length) {
    return "Choose each social account only once.";
  }
  if (uniqueIds.length === 0) return null;

  const ownedAccounts = await db
    .select({ id: socialAccountsTable.id, platform: socialAccountsTable.platform })
    .from(socialAccountsTable)
    .where(
      and(
        eq(socialAccountsTable.userId, userId),
        inArray(socialAccountsTable.id, uniqueIds),
      ),
    );
  if (ownedAccounts.length !== uniqueIds.length) {
    return "Choose only social accounts connected to this business.";
  }
  if (platforms && ownedAccounts.some((account) => !platforms.includes(publishingPlatform(account.platform) as SocialPlatform))) {
    return "Each selected account must match a platform selected for this post.";
  }
  return null;
}

export function selectPublishAccounts({
  postAccountIds,
  defaultAccountIds,
  platforms,
  accounts,
}: {
  postAccountIds: ContentPiece["socialAccountIds"];
  defaultAccountIds: string[];
  platforms: SocialPlatform[];
  accounts: SocialAccount[];
}): SocialAccount[] {
  const selectedIds =
    postAccountIds !== null
      ? postAccountIds
      : defaultAccountIds.length > 0
        ? defaultAccountIds
        : null;

  return accounts.filter(
    (account) =>
      platforms.includes(publishingPlatform(account.platform) as SocialPlatform) &&
      account.status !== "disconnected" &&
      (selectedIds === null || selectedIds.includes(account.id)),
  );
}
