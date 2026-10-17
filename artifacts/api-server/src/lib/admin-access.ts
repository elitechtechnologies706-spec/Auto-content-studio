export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;

  const allowedEmails = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  return allowedEmails.includes(email.trim().toLowerCase());
}

export type AdminWorkspaceScope =
  | { allowed: true; workspaceUserId: string; actorUserId: string; isAdmin: boolean }
  | { allowed: false; statusCode: 400 | 403; error: string; actorUserId: string; isAdmin: boolean };

export function resolveAdminWorkspaceScope(
  actorUserId: string,
  email: string | null | undefined,
  requestedWorkspaceId: string | undefined,
  ignoreScope = false,
): AdminWorkspaceScope {
  const admin = isAdminEmail(email);
  if (!requestedWorkspaceId || ignoreScope) {
    return {
      allowed: true,
      workspaceUserId: actorUserId,
      actorUserId,
      isAdmin: admin,
    };
  }
  if (!admin) {
    return {
      allowed: false,
      statusCode: 403,
      error: "Administrator access is required to switch client workspaces.",
      actorUserId,
      isAdmin: false,
    };
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestedWorkspaceId)) {
    return {
      allowed: false,
      statusCode: 400,
      error: "The selected client workspace is invalid.",
      actorUserId,
      isAdmin: true,
    };
  }
  return {
    allowed: true,
    workspaceUserId: requestedWorkspaceId,
    actorUserId,
    isAdmin: true,
  };
}
