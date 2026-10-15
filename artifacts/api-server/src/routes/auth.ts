import { and, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  GetAuthSessionResponse,
  LogoutResponse,
  RequestPhoneOtpBody,
  RequestPhoneOtpResponse,
  VerifyPhoneOtpBody,
  VerifyPhoneOtpResponse,
} from "@workspace/api-zod";
import { db, activityLogsTable, subscriptionsTable, usersTable } from "@workspace/db";
import {
  clearSessionCookies,
  getSupabaseConfig,
  requireAuthenticatedUser,
  revokeSession,
  setSessionCookies,
  type AuthTokens,
} from "../lib/supabase-auth";

const router: IRouter = Router();
const otpRequestTimes = new Map<string, number[]>();
const OTP_WINDOW_MS = 60 * 60 * 1000;
const OTP_LIMIT = 5;

function validTokens(
  value: unknown,
): value is AuthTokens & { user: { id: string; phone: string } } {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<AuthTokens>;
  return (
    typeof candidate.access_token === "string" &&
    typeof candidate.refresh_token === "string" &&
    typeof candidate.expires_in === "number" &&
    typeof candidate.user?.id === "string" &&
    typeof candidate.user.phone === "string"
  );
}

async function upsertWorkspaceUser(userId: string, phone: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .insert(usersTable)
      .values({ id: userId, phone })
      .onConflictDoUpdate({
        target: usersTable.id,
        set: { phone, updatedAt: new Date() },
      })
      .returning({ id: usersTable.id });

    const [subscription] = await tx
      .select({ id: subscriptionsTable.id })
      .from(subscriptionsTable)
      .where(eq(subscriptionsTable.userId, userId))
      .limit(1);

    if (!subscription) {
      await tx.insert(subscriptionsTable).values({ userId });
    }

    if (existing) {
      const [log] = await tx
        .select({ id: activityLogsTable.id })
        .from(activityLogsTable)
        .where(
          and(
            eq(activityLogsTable.userId, userId),
            eq(activityLogsTable.action, "account_created"),
          ),
        )
        .limit(1);
      if (!log) {
        await tx.insert(activityLogsTable).values({
          userId,
          action: "account_created",
          message: "Your Auto Content Studio account is ready.",
        });
      }
    }
  });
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
  if (!validTokens(tokens)) {
    req.log.error("Supabase OTP verification returned an incomplete session");
    res.status(502).json({ error: "The sign-in service returned an invalid session." });
    return;
  }

  await upsertWorkspaceUser(tokens.user.id, tokens.user.phone);
  setSessionCookies(res, tokens);
  res.json(
    VerifyPhoneOtpResponse.parse({
      user: {
        id: tokens.user.id,
        phone: tokens.user.phone,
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

router.get("/auth/session", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  await upsertWorkspaceUser(authUser.id, authUser.phone);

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

export default router;
