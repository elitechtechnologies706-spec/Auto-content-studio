import type { Request, Response } from "express";
import { resolveAdminWorkspaceScope } from "./admin-access";
import { upsertWorkspaceUser } from "./workspace-user";

const ACCESS_COOKIE = "acs_access";
const REFRESH_COOKIE = "acs_refresh";
const COOKIE_MAX_AGE = 30 * 24 * 60 * 60 * 1000;

export interface AuthenticatedUser {
  id: string;
  phone: string | null;
  email: string | null;
  fullName?: string | null;
  actorId?: string;
  isAdmin?: boolean;
}

interface AuthTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user?: {
    id: string;
    phone?: string | null;
    email?: string | null;
    user_metadata?: Record<string, unknown>;
  };
}

interface SupabaseConfig {
  url: string;
  key: string;
}

function config(): SupabaseConfig | null {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL
  )
    ?.trim()
    .replace(/\/+$/, "");
  const key =
    process.env.SUPABASE_ANON_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.SUPABASE_KEY?.trim() ||
    process.env.VITE_SUPABASE_ANON_KEY?.trim();
  if (!url || !key) return null;
  try {
    if (new URL(url).protocol !== "https:") return null;
  } catch {
    return null;
  }
  return { url, key };
}

function cookieOptions(maxAge = COOKIE_MAX_AGE) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
    signed: true,
  };
}

export function setSessionCookies(response: Response, tokens: AuthTokens): void {
  const accessMaxAge = Math.max(60, tokens.expires_in) * 1000;
  response.cookie(ACCESS_COOKIE, tokens.access_token, cookieOptions(accessMaxAge));
  response.cookie(REFRESH_COOKIE, tokens.refresh_token, cookieOptions());
}

export function clearSessionCookies(response: Response): void {
  response.clearCookie(ACCESS_COOKIE, cookieOptions());
  response.clearCookie(REFRESH_COOKIE, cookieOptions());
}

async function fetchSupabaseUser(
  settings: SupabaseConfig,
  accessToken: string,
): Promise<AuthenticatedUser | null> {
  const response = await fetch(`${settings.url}/auth/v1/user`, {
    headers: {
      apikey: settings.key,
      authorization: `Bearer ${accessToken}`,
    },
  });
  if (!response.ok) return null;
  const value: unknown = await response.json();
  if (
    typeof value !== "object" ||
    value === null ||
    !("id" in value) ||
    typeof value.id !== "string"
  ) {
    return null;
  }
  const phone = "phone" in value && typeof value.phone === "string" ? value.phone : null;
  const email = "email" in value && typeof value.email === "string" ? value.email : null;
  const metadata =
    "user_metadata" in value &&
    typeof value.user_metadata === "object" &&
    value.user_metadata !== null
      ? value.user_metadata as Record<string, unknown>
      : null;
  const fullName =
    typeof metadata?.full_name === "string" ? metadata.full_name.slice(0, 100) : null;
  if (!phone && !email) return null;
  return { id: value.id, phone, email, fullName };
}

async function refreshSession(
  settings: SupabaseConfig,
  refreshToken: string,
): Promise<AuthTokens | null> {
  const response = await fetch(
    `${settings.url}/auth/v1/token?grant_type=refresh_token`,
    {
      method: "POST",
      headers: {
        apikey: settings.key,
        "content-type": "application/json",
      },
      body: JSON.stringify({ refresh_token: refreshToken }),
    },
  );
  if (!response.ok) return null;
  const value: unknown = await response.json();
  if (
    typeof value !== "object" ||
    value === null ||
    !("access_token" in value) ||
    !("refresh_token" in value) ||
    !("expires_in" in value) ||
    typeof value.access_token !== "string" ||
    typeof value.refresh_token !== "string" ||
    typeof value.expires_in !== "number"
  ) {
    return null;
  }
  return value as AuthTokens;
}

export async function requireAuthenticatedUser(
  request: Request,
  response: Response,
): Promise<AuthenticatedUser | null> {
  const settings = config();
  if (!settings) {
    response.status(503).json({ error: "Authentication is not configured." });
    return null;
  }

  const authorization = request.get("authorization");
  const bearerToken = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (bearerToken) {
    const user = await fetchSupabaseUser(settings, bearerToken);
    if (!user) {
      response.status(401).json({ error: "Authentication required." });
      return null;
    }
    const authenticatedUser = {
      id: user.id,
      phone: user.phone ?? null,
      email: user.email ?? null,
      fullName: user.fullName ?? null,
    };
    await upsertWorkspaceUser(authenticatedUser.id, authenticatedUser);
    return applyAdminWorkspaceScope(request, response, authenticatedUser);
  }

  const cookies = request.signedCookies as Record<string, unknown> | undefined;
  const accessToken = cookies?.[ACCESS_COOKIE];
  const refreshToken = cookies?.[REFRESH_COOKIE];
  if (typeof accessToken === "string") {
    const user = await fetchSupabaseUser(settings, accessToken);
    if (user) {
      await upsertWorkspaceUser(user.id, user);
      return applyAdminWorkspaceScope(request, response, user);
    }
  }

  if (typeof refreshToken === "string") {
    const tokens = await refreshSession(settings, refreshToken);
    if (tokens) {
      setSessionCookies(response, tokens);
      const user =
        tokens.user ??
        (await fetchSupabaseUser(settings, tokens.access_token));
      if (user && (user.phone || user.email)) {
        const userIdentity = user as AuthenticatedUser & {
          user_metadata?: Record<string, unknown>;
        };
        const fullName =
          typeof userIdentity.fullName === "string"
            ? userIdentity.fullName.slice(0, 100)
            : typeof userIdentity.user_metadata?.full_name === "string"
              ? userIdentity.user_metadata.full_name.slice(0, 100)
              : null;
        await upsertWorkspaceUser(user.id, {
          phone: user.phone ?? null,
          email: user.email ?? null,
          fullName,
        });
        return applyAdminWorkspaceScope(request, response, {
          id: user.id,
          phone: user.phone ?? null,
          email: user.email ?? null,
          fullName,
        });
      }
    }
  }

  clearSessionCookies(response);
  response.status(401).json({ error: "Authentication required." });
  return null;
}

export async function isDemoAccountRequest(request: Request): Promise<boolean> {
  const authorization = request.get("authorization");
  const bearerToken = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
  const cookies = request.signedCookies as Record<string, unknown> | undefined;
  const accessToken =
    bearerToken ??
    (typeof cookies?.[ACCESS_COOKIE] === "string"
      ? cookies[ACCESS_COOKIE]
      : undefined);
  if (typeof accessToken !== "string") return false;
  const settings = config();
  if (!settings) return false;
  const user = await fetchSupabaseUser(settings, accessToken);
  return user?.email?.trim().toLowerCase() === "demo@autocontentstudio.site";
}

function applyAdminWorkspaceScope(
  request: Request,
  response: Response,
  user: AuthenticatedUser,
): AuthenticatedUser | null {
  const requestedWorkspaceId = request.get("x-admin-workspace-id")?.trim();
  const pathname = request.originalUrl
    .split("?", 1)[0]
    .replace(/^\/api(?:\/|$)/, "/");
  const identityOrAdminRoute =
    pathname.startsWith("/auth") || pathname.startsWith("/admin");
  const scope = resolveAdminWorkspaceScope(
    user.id,
    user.email,
    requestedWorkspaceId,
    identityOrAdminRoute,
  );
  if (!scope.allowed) {
    response.status(scope.statusCode).json({ error: scope.error });
    return null;
  }

  if (scope.workspaceUserId !== scope.actorUserId) {
    request.log.info(
      {
        adminUserId: scope.actorUserId,
        workspaceUserId: scope.workspaceUserId,
        method: request.method,
        path: pathname,
      },
      "Administrator accessed a client workspace",
    );
  }
  return {
    ...user,
    id: scope.workspaceUserId,
    actorId: scope.actorUserId,
    isAdmin: scope.isAdmin,
  };
}

export function getSupabaseConfig(): SupabaseConfig | null {
  return config();
}

export async function revokeSession(
  accessToken: string | undefined,
): Promise<void> {
  const settings = config();
  if (!settings || !accessToken) return;
  await fetch(`${settings.url}/auth/v1/logout`, {
    method: "POST",
    headers: {
      apikey: settings.key,
      authorization: `Bearer ${accessToken}`,
    },
  });
}

export type { AuthTokens };
