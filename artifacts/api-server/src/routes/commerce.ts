import { randomBytes } from "node:crypto";
import { and, count, desc, eq } from "drizzle-orm";
import { Router, type IRouter } from "express";
import { z } from "zod/v4";
import {
  activityLogsTable,
  agentReferralsTable,
  agentsTable,
  db,
  paymentsTable,
  referralCodesTable,
  referralsTable,
  subscriptionsTable,
  usersTable,
} from "@workspace/db";
import { requireAuthenticatedUser } from "../lib/supabase-auth";

const router: IRouter = Router();
const PLAN_OPTIONS = {
  STARTER: { name: "Basic", amountUsdCents: 8200, monthlyPostLimit: 15, unlimited: false },
  GROWTH: { name: "Gold", amountUsdCents: 19100, monthlyPostLimit: 30, unlimited: false },
  PRO: { name: "Platinum", amountUsdCents: 54600, monthlyPostLimit: 30, unlimited: true },
} as const;
const checkoutSchema = z.object({ plan: z.enum(["STARTER", "GROWTH", "PRO"]) });
const claimSchema = z.object({ code: z.string().trim().min(4).max(40) });
const RECEIPT_ICON_JPEG = Buffer.from(
  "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",
  "base64",
);

function isMissingCommerceSchema(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: string }).code === "42P01",
  );
}

function missingSchema(res: Parameters<IRouter["get"]>[1] extends never ? never : any): void {
  res.status(503).json({
    error: "Billing and referral tables are not installed in Supabase yet. Apply the included demo billing migration, then retry.",
    code: "COMMERCE_SCHEMA_REQUIRED",
  });
}

function pdfEscape(value: string): string {
  return value
    .replace(/[^\x20-\x7e]/g, "?")
    .replaceAll("\\", "\\\\")
    .replaceAll("(", "\\(")
    .replaceAll(")", "\\)");
}

function createReceiptPdf(lines: string[]): Buffer {
  const textCommands = lines
    .map((line, index) => `${index === 0 ? "" : "0 -24 Td "}/F1 ${index === 0 ? 18 : 11} Tf (${pdfEscape(line)}) Tj`)
    .join("\n");
  const stream = `q\n48 0 0 48 282 724 cm\n/Im1 Do\nQ\nBT\n50 690 Td\n${textCommands}\nET`;
  const objects: Array<string | Buffer> = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> /XObject << /Im1 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width 72 /Height 72 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${RECEIPT_ICON_JPEG.length} >>\nstream\n`, "ascii"),
      RECEIPT_ICON_JPEG,
      Buffer.from("\nendstream", "ascii"),
    ]),
    `<< /Length ${Buffer.byteLength(stream, "ascii")} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = Buffer.from("%PDF-1.4\n", "ascii");
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    const body = typeof object === "string" ? Buffer.from(object, "ascii") : object;
    pdf = Buffer.concat([pdf, Buffer.from(`${index + 1} 0 obj\n`, "ascii"), body, Buffer.from("\nendobj\n", "ascii")]);
  });
  const xrefOffset = pdf.length;
  let tail = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    tail += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  tail += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.concat([pdf, Buffer.from(tail, "ascii")]);
}

async function grantReferralReward(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], referredUserId: string, now: Date): Promise<void> {
  const [referral] = await tx
    .select()
    .from(referralsTable)
    .where(and(eq(referralsTable.referredUserId, referredUserId), eq(referralsTable.status, "pending")))
    .limit(1);
  if (!referral) return;

  const [referrerSubscription] = await tx
    .select()
    .from(subscriptionsTable)
    .where(eq(subscriptionsTable.userId, referral.referrerUserId))
    .limit(1);
  if (referrerSubscription?.lifetimeAccess) {
    await tx
      .update(referralsTable)
      .set({ status: "rewarded", rewardGrantedAt: now })
      .where(eq(referralsTable.id, referral.id));
    return;
  }
  const currentEnd = referrerSubscription?.currentPeriodEnd;
  const startsAt = currentEnd && currentEnd > now ? currentEnd : now;
  const rewardEnd = new Date(startsAt.getTime() + referral.rewardMonths * 30 * 24 * 60 * 60 * 1000);
  if (referrerSubscription) {
    await tx
      .update(subscriptionsTable)
      .set({
        plan: "PRO",
        status: "active",
        priceUsdCents: 0,
        demoUnlocked: true,
        currentPeriodStart: currentEnd && currentEnd > now ? referrerSubscription.currentPeriodStart : now,
        currentPeriodEnd: rewardEnd,
      })
      .where(eq(subscriptionsTable.userId, referral.referrerUserId));
  } else {
    await tx.insert(subscriptionsTable).values({
      userId: referral.referrerUserId,
      plan: "PRO",
      status: "active",
      priceUsdCents: 0,
      demoUnlocked: true,
      currentPeriodStart: now,
      currentPeriodEnd: rewardEnd,
    });
  }
  await tx
    .update(referralsTable)
    .set({ status: "rewarded", rewardGrantedAt: now })
    .where(eq(referralsTable.id, referral.id));
}

router.get("/billing/summary", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const [subscription] = await db
    .select()
    .from(subscriptionsTable)
    .where(eq(subscriptionsTable.userId, authUser.id))
    .limit(1);
  res.json({
    subscription: {
      plan: subscription?.plan ?? null,
      status: subscription?.status ?? "missing",
      paidUntil: subscription?.currentPeriodEnd?.toISOString() ?? null,
      demoUnlocked: subscription?.demoUnlocked ?? false,
      lifetimeAccess: subscription?.lifetimeAccess ?? false,
      priceUsdCents: subscription?.priceUsdCents ?? null,
    },
    plans: Object.entries(PLAN_OPTIONS).map(([plan, details]) => ({ plan, ...details })),
    demoMode: true,
  });
});

router.post("/billing/demo-checkout", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const parsed = checkoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Choose one of the listed monthly plans." });
    return;
  }

  const now = new Date();
  try {
    const result = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(subscriptionsTable)
        .where(eq(subscriptionsTable.userId, authUser.id))
        .limit(1);
      if (existing?.lifetimeAccess || (authUser.isAdmin && authUser.actorId === authUser.id)) {
        return { lifetime: true as const };
      }
      const details = PLAN_OPTIONS[parsed.data.plan];
      const currentEnd = existing?.currentPeriodEnd;
      const startAt = currentEnd && currentEnd > now ? currentEnd : now;
      const paidUntil = new Date(startAt.getTime() + 30 * 24 * 60 * 60 * 1000);
      const subscriptionValues = {
        plan: parsed.data.plan,
        status: "active",
        priceUsdCents: details.amountUsdCents,
        demoUnlocked: true,
        currentPeriodStart: currentEnd && currentEnd > now ? existing?.currentPeriodStart ?? now : now,
        currentPeriodEnd: paidUntil,
        updatedAt: now,
      };
      const [subscription] = existing
        ? await tx.update(subscriptionsTable).set(subscriptionValues).where(eq(subscriptionsTable.userId, authUser.id)).returning()
        : await tx.insert(subscriptionsTable).values({ ...subscriptionValues, userId: authUser.id }).returning();
      if (!subscription) throw new Error("Subscription could not be updated.");
      const [payment] = await tx
        .insert(paymentsTable)
        .values({
          userId: authUser.id,
          plan: parsed.data.plan,
          amountUsdCents: details.amountUsdCents,
          currency: "USD",
          status: "SIMULATED_SUCCESS",
          paymentMethod: "DEMO_MODE",
          paidUntil,
          metadata: { notice: "No money was charged; this is a test-mode checkout." },
        })
        .returning();
      if (!payment) throw new Error("Demo payment history could not be saved.");
      const [agentReferral] = await tx
        .select({
          id: agentReferralsTable.id,
          agentId: agentReferralsTable.agentId,
          commissionPercent: agentsTable.commissionPercent,
        })
        .from(agentReferralsTable)
        .innerJoin(agentsTable, eq(agentsTable.id, agentReferralsTable.agentId))
        .where(and(
          eq(agentReferralsTable.clientUserId, authUser.id),
          eq(agentReferralsTable.status, "pending"),
          eq(agentsTable.active, true),
        ))
        .limit(1);
      if (agentReferral) {
        await tx.update(agentReferralsTable).set({
          paymentId: payment.id,
          status: "simulated",
          commissionUsdCents: Math.round(details.amountUsdCents * agentReferral.commissionPercent / 100),
          earnedAt: null,
        }).where(eq(agentReferralsTable.id, agentReferral.id));
      }
      await grantReferralReward(tx, authUser.id, now);
      await tx.insert(activityLogsTable).values({
        userId: authUser.id,
        action: "demo_checkout_completed",
        message: `Demo-mode checkout selected ${details.name}; no real payment was collected.`,
      });
      return { subscription, payment, lifetime: false as const };
    });
    if (result.lifetime) {
      res.status(400).json({ error: "Lifetime and administrator accounts do not need checkout." });
      return;
    }
    res.json({
      payment: {
        id: result.payment.id,
        plan: result.payment.plan,
        amountUsdCents: result.payment.amountUsdCents,
        currency: result.payment.currency,
        status: result.payment.status,
        paymentMethod: result.payment.paymentMethod,
        paidUntil: result.payment.paidUntil?.toISOString() ?? null,
        createdAt: result.payment.createdAt.toISOString(),
      },
      subscription: {
        plan: result.subscription.plan,
        status: result.subscription.status,
        paidUntil: result.subscription.currentPeriodEnd?.toISOString() ?? null,
        demoUnlocked: result.subscription.demoUnlocked,
        lifetimeAccess: result.subscription.lifetimeAccess,
        priceUsdCents: result.subscription.priceUsdCents,
      },
      demoMode: true,
    });
  } catch (error) {
    if (isMissingCommerceSchema(error)) {
      missingSchema(res);
      return;
    }
    req.log.error({ err: error, userId: authUser.id }, "Demo checkout could not be saved");
    res.status(500).json({ error: "Demo checkout could not be saved. No external payment was attempted." });
  }
});

router.get("/billing/history", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    const payments = await db
      .select()
      .from(paymentsTable)
      .where(eq(paymentsTable.userId, authUser.id))
      .orderBy(desc(paymentsTable.createdAt))
      .limit(100);
    res.json({
      payments: payments.map((payment) => ({
        id: payment.id,
        plan: payment.plan,
        amountUsdCents: payment.amountUsdCents,
        currency: payment.currency,
        status: payment.status,
        paymentMethod: payment.paymentMethod,
        paidUntil: payment.paidUntil?.toISOString() ?? null,
        createdAt: payment.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    if (isMissingCommerceSchema(error)) {
      missingSchema(res);
      return;
    }
    throw error;
  }
});

router.get("/billing/history/:paymentId/receipt", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const id = z.string().uuid().safeParse(req.params.paymentId);
  if (!id.success) {
    res.status(400).json({ error: "Receipt ID is invalid." });
    return;
  }
  try {
    const [payment] = await db
      .select({
        id: paymentsTable.id,
        userId: paymentsTable.userId,
        plan: paymentsTable.plan,
        amountUsdCents: paymentsTable.amountUsdCents,
        currency: paymentsTable.currency,
        status: paymentsTable.status,
        paymentMethod: paymentsTable.paymentMethod,
        paidUntil: paymentsTable.paidUntil,
        createdAt: paymentsTable.createdAt,
      })
      .from(paymentsTable)
      .where(eq(paymentsTable.id, id.data))
      .limit(1);
    if (!payment) {
      res.status(404).json({ error: "Receipt not found." });
      return;
    }
    if (payment.userId !== authUser.id) {
      res.status(403).json({ error: "This receipt belongs to another account." });
      return;
    }
    const planName = PLAN_OPTIONS[payment.plan].name;
    const receipt = createReceiptPdf([
      "Auto Content Studio — Demo Mode Receipt",
      "",
      `Receipt ID: ${payment.id}`,
      `Plan: ${planName} (${payment.plan})`,
      `Amount: ${(payment.amountUsdCents / 100).toFixed(2)} ${payment.currency}`,
      `Status: ${payment.status}`,
      `Method: ${payment.paymentMethod}`,
      `Recorded: ${payment.createdAt.toISOString()}`,
      `Access until: ${payment.paidUntil?.toISOString() ?? "Not applicable"}`,
      "",
      "No real payment was collected. This receipt records a simulated checkout.",
    ]);
    res
      .status(200)
      .setHeader("content-type", "application/pdf")
      .setHeader("content-disposition", `attachment; filename="receipt-${payment.id}.pdf"`)
      .send(receipt);
  } catch (error) {
    if (isMissingCommerceSchema(error)) {
      missingSchema(res);
      return;
    }
    throw error;
  }
});

router.get("/referrals/summary", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  try {
    let [codeRow] = await db
      .select()
      .from(referralCodesTable)
      .where(eq(referralCodesTable.userId, authUser.id))
      .limit(1);
    if (!codeRow) {
      const code = randomBytes(6).toString("hex").toUpperCase();
      await db.insert(referralCodesTable).values({ userId: authUser.id, code }).onConflictDoNothing();
      [codeRow] = await db
        .select()
        .from(referralCodesTable)
        .where(eq(referralCodesTable.userId, authUser.id))
        .limit(1);
    }
    if (!codeRow) throw new Error("Referral code could not be created.");
    const [totals] = await db
      .select({
        total: count(),
      })
      .from(referralsTable)
      .where(eq(referralsTable.referrerUserId, authUser.id));
    const [rewarded] = await db
      .select({ value: count() })
      .from(referralsTable)
      .where(and(eq(referralsTable.referrerUserId, authUser.id), eq(referralsTable.status, "rewarded")));
    const total = Number(totals?.total ?? 0);
    const rewardedTotal = Number(rewarded?.value ?? 0);
    res.json({
      code: codeRow.code,
      totalReferrals: total,
      rewardedReferrals: rewardedTotal,
      pendingReferrals: Math.max(0, total - rewardedTotal),
    });
  } catch (error) {
    if (isMissingCommerceSchema(error)) {
      missingSchema(res);
      return;
    }
    throw error;
  }
});

router.post("/referrals/claim", async (req, res): Promise<void> => {
  const authUser = await requireAuthenticatedUser(req, res);
  if (!authUser) return;
  const parsed = claimSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Referral code is invalid." });
    return;
  }
  try {
    const [code] = await db
      .select()
      .from(referralCodesTable)
      .where(eq(referralCodesTable.code, parsed.data.code.toUpperCase()))
      .limit(1);
    if (!code) {
      res.status(400).json({ error: "Referral code was not found." });
      return;
    }
    if (code.userId === authUser.id) {
      res.status(400).json({ error: "You cannot refer your own account." });
      return;
    }
    const [existing] = await db
      .select()
      .from(referralsTable)
      .where(eq(referralsTable.referredUserId, authUser.id))
      .limit(1);
    if (existing) {
      res.json({ claimed: false, message: "A referral is already attached to this account." });
      return;
    }
    await db.insert(referralsTable).values({
      referrerUserId: code.userId,
      referredUserId: authUser.id,
      status: "pending",
      rewardMonths: 1,
    });
    res.json({ claimed: true, message: "Referral saved. The referrer earns one Platinum month after a demo-mode checkout." });
  } catch (error) {
    if (isMissingCommerceSchema(error)) {
      missingSchema(res);
      return;
    }
    req.log.warn({ err: error, userId: authUser.id }, "Referral claim failed");
    res.status(400).json({ error: "Referral could not be attached. Check the code and try again." });
  }
});

export default router;
