import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { Router, type IRouter, type Request } from "express";
import {
  CompleteGoogleSignInBody,
  CompleteGoogleSignInResponse,
  SignInWithEmailBody,
  SignInWithEmailResponse,
  SignUpWithEmailBody,
  SignUpWithEmailResponse,
  GetAuthSessionResponse,
  LogoutResponse,
  RequestPhoneOtpBody,
  RequestPhoneOtpResponse,
  VerifyPhoneOtpBody,
  VerifyPhoneOtpResponse,
  DeleteAccountBody,
  DeleteAccountResponse,
} from "@workspace/api-zod";
import { db, usersTable } from "@workspace/db";
import {
  clearSessionCookies,
  getSupabaseConfig,
  requireAuthenticatedUser,
  revokeSession,
  setSessionCookies,
  type AuthTokens,
} from "../lib/supabase-auth";
import { upsertWorkspaceUser } from "../lib/workspace-user";

const router: IRouter = Router();
const otpRequestTimes = new Map<string, number[]>();
const OTP_WINDOW_MS = 60 * 60 * 1000;
const OTP_LIMIT = 5;
const GOOGLE_VERIFIER_COOKIE = "acs_google_verifier";
const GOOGLE_VERIFIER_COOKIE_PATH = "/api/auth/google";
const GOOGLE_VERIFIER_MAX_AGE = 5 * 60 * 1000;
const PUBLIC_APP_ORIGINS = new Set([
  "https://autocontentstudio.site",
  "https://www.autocontentstudio.site",
]);

function validTokens(
  value: unknown,
): value is AuthTokens & {
  user: { id: string; phone?: string | null; email?: string | null };
} {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<AuthTokens>;
  return (
    typeof candidate.access_token === "string" &&
    typeof candidate.refresh_token === "string" &&
    typeof candidate.expires_in === "number" &&
    typeof candidate.user?.id === "string" &&
    (typeof candidate.user.phone === "string" ||
      typeof candidate.user.email === "string")
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function googleProviderEnabled(
  settings: { url: string; key: string },
): Promise<boolean> {
  try {
    const response = await fetch(`${settings.url}/auth/v1/settings`, {
      headers: { apikey: settings.key },
    });
    if (!response.ok) return false;
    const value: unknown = await response.json();
    return (
      isRecord(value) &&
      isRecord(value.external) &&
      value.external.google === true
    );
  } catch {
    return false;
  }
}

function clearGoogleVerifierCookie(res: Parameters<typeof clearSessionCookies>[0]): void {
  res.clearCookie(GOOGLE_VERIFIER_COOKIE, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: GOOGLE_VERIFIER_COOKIE_PATH,
  });
}

function appOriginFromRequest(req: Request, host: string): string {
  for (const candidate of [req.get("origin"), req.get("referer")]) {
    if (!candidate) continue;
    try {
      const candidateUrl = new URL(candidate);
      if (PUBLIC_APP_ORIGINS.has(candidateUrl.origin)) {
        return candidateUrl.origin;
      }
    } catch {
      // Ignore malformed forwarded browser metadata.
    }
  }
  return `${req.protocol}://${host}`;
}

function appBasePathFromReferer(req: Request, origin: string): string {
  let appBasePath = "";
  const referer = req.get("referer");
  if (referer) {
    try {
      const refererUrl = new URL(referer);
      const routeMatch = refererUrl.pathname.match(/^(.*)\/(?:login|signup)\/?$/);
      if (
        refererUrl.origin === origin &&
        PUBLIC_APP_ORIGINS.has(refererUrl.origin) &&
        routeMatch
      ) {
        appBasePath = routeMatch[1].replace(/\/+$/, "");
      }
    } catch {
      // Fall back to the root-mounted app if the browser omits an invalid referrer.
    }
  }
  return appBasePath;
}

function googleCallbackUrl(req: Request, origin: string): string {
  const basePath = appBasePathFromReferer(req, origin);
  return new URL(`${basePath}/auth/google/callback`, origin).toString();
}

function googleStartErrorPath(req: Request, origin: string, error: string): string {
  const basePath = appBasePathFromReferer(req, origin);
  return `${basePath}/login?authError=${encodeURIComponent(error)}`;
}

router.post("/auth/otp/request", async (req, res): Promise<void> => {
  const parsed = RequestPhoneOtpBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a valid international phone number." });
    return;
  }
  const phone = parsed.data.phone.trim();
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
    res.status(400).json({ error: "Use an international number, for example +256…" });
    return;
  }

  const settings = getSupabaseConfig();
  if (!settings) {
    res.status(503).json({ error: "Phone authentication is not configured." });
    return;
  }

  const now = Date.now();
  const ip = req.ip || "unknown";
  const rateLimitKey = `${ip}:${phone}`;
  const previous = (otpRequestTimes.get(rateLimitKey) ?? []).filter(
    (timestamp) => now - timestamp < OTP_WINDOW_MS,
  );
  if (previous.length >= OTP_LIMIT) {
    res.status(429).json({ error: "Too many code requests. Try again later." });
    return;
  }
  previous.push(now);
  otpRequestTimes.set(rateLimitKey, previous);

  const upstream = await fetch(`${settings.url}/auth/v1/otp`, {
    method: "POST",
    headers: {
      apikey: settings.key,
      "content-type": "application/json",
    },
    body: JSON.stringify({ phone, create_user: true }),
  });

  if (!upstream.ok) {
    const safeStatus = upstream.status === 429 ? 429 : 400;
    req.log.warn({ statusCode: upstream.status }, "Supabase rejected OTP request");
    res
      .status(safeStatus)
      .json({ error: "Could not send a verification code. Check the number and try again." });
    return;
  }

  res.json(RequestPhoneOtpResponse.parse({ sent: true, expiresIn: 60 }));
});

router.post("/auth/otp/verify", async (req, res): Promise<void> => {
  const parsed = VerifyPhoneOtpBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter your phone number and verification code." });
    return;
  }
  const phone = parsed.data.phone.trim();
  const settings = getSupabaseConfig();
  if (!settings) {
    res.status(503).json({ error: "Phone authentication is not configured." });
    return;
  }

  const upstream = await fetch(`${settings.url}/auth/v1/verify`, {
    method: "POST",
    headers: {
      apikey: settings.key,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      phone,
      token: parsed.data.token.trim(),
      type: "sms",
    }),
  });
  if (!upstream.ok) {
    req.log.warn({ statusCode: upstream.status }, "Supabase rejected OTP verification");
    res.status(400).json({ error: "That code is invalid or has expired." });
    return;
  }

  const tokens: unknown = await upstream.json();
  if (!validTokens(tokens) || typeof tokens.user.phone !== "string") {
    req.log.error("Supabase OTP verification returned an incomplete session");
    res.status(502).json({ error: "The sign-in service returned an invalid session." });
    return;
  }

  await upsertWorkspaceUser(tokens.user.id, {
    phone: tokens.user.phone,
    email: tokens.user.email,
  });
  setSessionCookies(res, tokens);
  res.json(
    VerifyPhoneOtpResponse.parse({
      user: {
        id: tokens.user.id,
        phone: tokens.user.phone,
        email: tokens.user.email ?? null,
        whatsappNumber: null,
        businessName: null,
        location: null,
        logoUrl: null,
        brandColors: [],
        timezone: "Africa/Kampala",
        createdAt: new Date(),
      },
    }),
  );
});

router.post("/auth/email/signup", async (req, res): Promise<void> => {
  const parsed = SignUpWithEmailBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a valid email and a password of at least 8 characters." });
    return;
  }
  const settings = getSupabaseConfig();
  if (!settings) {
    res.status(503).json({ error: "Email sign-up is not configured." });
    return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  const upstream = await fetch(`${settings.url}/auth/v1/signup`, {
    method: "POST",
    headers: {
      apikey: settings.key,
      "content-type": "application/json",
    },
    body: JSON.stringify({ email, password: parsed.data.password }),
  });
  if (!upstream.ok) {
    req.log.warn({ statusCode: upstream.status }, "Supabase rejected email sign-up");
    res.status(400).json({ error: "Could not create the account. Check your email and password." });
    return;
  }

  const result: unknown = await upstream.json();
  if (validTokens(result)) {
    await upsertWorkspaceUser(result.user.id, {
      phone: result.user.phone,
      email: result.user.email ?? email,
    });
    setSessionCookies(res, result);
    res.json(
      SignUpWithEmailResponse.parse({
        authenticated: true,
        confirmationRequired: false,
      }),
    );
    return;
  }

  if (
    isRecord(result) &&
    isRecord(result.user) &&
    typeof result.user.id === "string"
  ) {
    res.json(
      SignUpWithEmailResponse.parse({
        authenticated: false,
        confirmationRequired: true,
      }),
    );
    return;
  }

  req.log.error("Supabase email sign-up returned an incomplete response");
  res.status(502).json({ error: "The sign-up service returned an invalid response." });
});

router.post("/auth/email/login", async (req, res): Promise<void> => {
  const parsed = SignInWithEmailBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Enter a valid email and password." });
    return;
  }
  const settings = getSupabaseConfig();
  if (!settings) {
    res.status(503).json({ error: "Email sign-in is not configured." });
    return;
  }
  const email = parsed.data.email.trim().toLowerCase();
  const upstream = await fetch(
    `${settings.url}/auth/v1/token?grant_type=password`,
    {
      method: "POST",
      headers: {
        apikey: settings.key,
        "content-type": "application/json",
      },
      body: JSON.stringify({ email, password: parsed.data.password }),
    },
  );
  if (!upstream.ok) {
    req.log.warn({ statusCode: upstream.status }, "Supabase rejected email sign-in");
    res.status(401).json({ error: "Email or password is incorrect." });
    return;
  }

  const tokens: unknown = await upstream.json();
  if (!validTokens(tokens)) {
    req.log.error("Supabase email sign-in returned an incomplete session");
    res.status(502).json({ error: "The sign-in service returned an invalid session." });
    return;
  }
  await upsertWorkspaceUser(tokens.user.id, {
    phone: tokens.user.phone,
    email: tokens.user.email ?? email,
  });
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, tokens.user.id))
    .limit(1);
  if (!user) {
    res.status(500).json({ error: "User profile could not be loaded." });
    return;
  }
  setSessionCookies(res, tokens);
  res.json(SignInWithEmailResponse.parse({ user }));
});

router.get("/auth/google/start", async (req, res): Promise<void> => {
  const host = req.get("host");
  if (
    !host ||
    !/^(?:[a-zA-Z0-9.-]+|\[[a-fA-F0-9:.]+\])(?::\d{1,5})?$/.test(host)
  ) {
    res.status(400).json({ error: "Could not determine the application callback URL." });
    return;
  }
  const appOrigin = appOriginFromRequest(req, host);
  const settings = getSupabaseConfig();
  if (!settings) {
    res.redirect(302, googleStartErrorPath(req, appOrigin, "auth_unavailable"));
    return;
  }
  if (!(await googleProviderEnabled(settings))) {
    res.redirect(302, googleStartErrorPath(req, appOrigin, "google_not_configured"));
    return;
  }
  const callbackUrl = googleCallbackUrl(req, appOrigin);
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  res.cookie(GOOGLE_VERIFIER_COOKIE, verifier, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: GOOGLE_VERIFIER_COOKIE_PATH,
    maxAge: GOOGLE_VERIFIER_MAX_AGE,
    signed: true,
  });

  const authorizeUrl = new URL("/auth/v1/authorize", settings.url);
  authorizeUrl.searchParams.set("provider", "google");
  authorizeUrl.searchParams.set("redirect_to", callbackUrl);
  authorizeUrl.searchParams.set("code_challenge", challenge);
  authorizeUrl.searchParams.set("code_challenge_method", "s256");
  res.redirect(302, authorizeUrl.toString());
});

router.post("/auth/google/complete", async (req, res): Promise<void> => {
  const parsed = CompleteGoogleSignInBody.safeParse(req.body);
  if (!parsed.success) {
    clearGoogleVerifierCookie(res);
    res.status(400).json({ error: "Google sign-in could not be completed." });
    return;
  }
  const cookies = req.signedCookies as Record<string, unknown> | undefined;
  const verifier = cookies?.[GOOGLE_VERIFIER_COOKIE];
  if (typeof verifier !== "string") {
    clearGoogleVerifierCookie(res);
    res.status(400).json({ error: "Google sign-in expired. Start again." });
    return;
  }
  const settings = getSupabaseConfig();
  if (!settings) {
    clearGoogleVerifierCookie(res);
    res.status(503).json({ error: "Google sign-in is not configured." });
    return;
  }
  const upstream = await fetch(
    `${settings.url}/auth/v1/token?grant_type=pkce`,
    {
      method: "POST",
      headers: {
        apikey: settings.key,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        auth_code: parsed.data.code,
        code_verifier: verifier,
      }),
    },
  );
  if (!upstream.ok) {
    req.log.warn({ statusCode: upstream.status }, "Supabase rejected Google sign-in");
    clearGoogleVerifierCookie(res);
    res.status(400).json({ error: "Google sign-in failed or expired. Try again." });
    return;
  }
  const tokens: unknown = await upstream.json();
  if (!validTokens(tokens)) {
    req.log.error("Supabase Google sign-in returned an incomplete session");
    clearGoogleVerifierCookie(res);
    res.status(502).json({ error: "The sign-in service returned an invalid session." });
    return;
  }
  await upsertWorkspaceUser(tokens.user.id, {
    phone: tokens.user.phone,
    email: tokens.user.email,
  });
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, tokens.user.id))
    .limit(1);
  if (!user) {
    clearGoogleVerifierCookie(res);
    res.status(500).json({ error: "User profile could not be loaded." });
    return;
  }
  setSessionCookies(res, tokens);
  clearGoogleVerifierCookie(res);
  res.json(CompleteGoogleSignInResponse.parse({ user }));
});

router.get("/auth/session", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  await upsertWorkspaceUser(authUser.id, authUser);

  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, authUser.id))
    .limit(1);
  if (!user) {
    res.status(500).json({ error: "User profile could not be loaded." });
    return;
  }
  res.json(GetAuthSessionResponse.parse({ user }));
});

router.post("/auth/logout", async (req, res): Promise<void> => {
  const cookies = req.signedCookies as Record<string, unknown> | undefined;
  const accessToken =
    typeof cookies?.acs_access === "string" ? cookies.acs_access : undefined;
  await revokeSession(accessToken);
  clearSessionCookies(res);
  res.json(LogoutResponse.parse({ loggedOut: true }));
});

router.delete("/auth/account", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;

  const parsed = DeleteAccountBody.safeParse(req.body);
  if (!parsed.success || parsed.data.confirmation !== "DELETE") {
    res.status(400).json({ error: "Type DELETE to confirm account removal." });
    return;
  }

  const settings = getSupabaseConfig();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!settings || !serviceRoleKey) {
    res.status(503).json({ error: "Account deletion is not configured." });
    return;
  }

  let upstream: Response;
  try {
    upstream = await fetch(
      `${settings.url}/auth/v1/admin/users/${encodeURIComponent(authUser.id)}`,
      {
        method: "DELETE",
        headers: {
          apikey: serviceRoleKey,
          authorization: `Bearer ${serviceRoleKey}`,
        },
        signal: AbortSignal.timeout(15_000),
      },
    );
  } catch {
    res.status(502).json({ error: "Account deletion could not reach the identity service. Try again." });
    return;
  }

  if (!upstream.ok) {
    req.log.warn({ statusCode: upstream.status }, "Supabase rejected account deletion");
    res.status(502).json({ error: "Account deletion failed. Please try again." });
    return;
  }

  try {
    await db.delete(usersTable).where(eq(usersTable.id, authUser.id));
  } catch {
    req.log.error({ userId: authUser.id }, "Workspace data cleanup failed after auth deletion");
    res.status(500).json({ error: "The login was removed, but some workspace data still needs cleanup." });
    return;
  }

  clearSessionCookies(res);
  res.json(DeleteAccountResponse.parse({ deleted: true }));
});

export default router;
