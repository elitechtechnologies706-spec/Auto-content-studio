export const TRIAL_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

export interface SubscriptionAccessRecord {
  status: string;
  createdAt: Date | string;
  demosUsed: number;
  demoUnlocked: boolean;
  lifetimeAccess: boolean;
  currentPeriodEnd: Date | string | null;
  plan?: string | null;
}

export interface ContentAccess {
  allowed: boolean;
  isLifetimeMember: boolean;
  subscriptionStatus: string;
  trialEndsAt: Date | null;
  paywallReason: string | null;
}

function validDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function monthlyPostLimit(plan: string | null | undefined): number | null {
  if (plan === "STARTER") return 15;
  if (plan === "GROWTH") return 30;
  if (plan === "PRO") return null;
  return 0;
}

export function kampalaMonthStart(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Kampala",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  return new Date(Date.UTC(year, month - 1, 1) - 3 * 60 * 60 * 1000);
}

export function statusAfterLifetimeRevocation(
  subscription: Pick<SubscriptionAccessRecord, "status" | "currentPeriodEnd">,
  now = new Date(),
): string {
  const status = subscription.status.trim().toLowerCase();
  if (!["active", "paid", "trialing"].includes(status)) return subscription.status;
  const periodEnd = validDate(subscription.currentPeriodEnd);
  return periodEnd && now.getTime() < periodEnd.getTime()
    ? subscription.status
    : "free_demo";
}

export function getContentAccess(
  subscription: SubscriptionAccessRecord | null | undefined,
  now = new Date(),
  administratorOverride = false,
): ContentAccess {
  if (administratorOverride) {
    return {
      allowed: true,
      isLifetimeMember: true,
      subscriptionStatus: "admin",
      trialEndsAt: null,
      paywallReason: null,
    };
  }
  if (!subscription) {
    return {
      allowed: false,
      isLifetimeMember: false,
      subscriptionStatus: "missing",
      trialEndsAt: null,
      paywallReason: "subscription_missing",
    };
  }

  const status = subscription.status.trim().toLowerCase();
  const lifetime = subscription.lifetimeAccess === true;
  const trialStartedAt = validDate(subscription.createdAt);
  const trialEndsAt = trialStartedAt
    ? new Date(trialStartedAt.getTime() + TRIAL_DURATION_MS)
    : null;

  if (lifetime) {
    return {
      allowed: true,
      isLifetimeMember: true,
      subscriptionStatus: status,
      trialEndsAt,
      paywallReason: null,
    };
  }

  if (subscription.demoUnlocked) {
    const periodEnd = validDate(subscription.currentPeriodEnd);
    if (periodEnd && now.getTime() >= periodEnd.getTime()) {
      return {
        allowed: false,
        isLifetimeMember: false,
        subscriptionStatus: status,
        trialEndsAt,
        paywallReason: "subscription_expired",
      };
    }
    return {
      allowed: true,
      isLifetimeMember: false,
      subscriptionStatus: status,
      trialEndsAt,
      paywallReason: null,
    };
  }

  if (["payment_failed", "past_due", "paused", "suspended", "failed"].includes(status)) {
    return {
      allowed: false,
      isLifetimeMember: false,
      subscriptionStatus: status,
      trialEndsAt,
      paywallReason: "payment_failed",
    };
  }

  if (status === "free_demo") {
    if (!trialEndsAt) {
      return {
        allowed: false,
        isLifetimeMember: false,
        subscriptionStatus: status,
        trialEndsAt: null,
        paywallReason: "trial_unavailable",
      };
    }
    if (now.getTime() >= trialEndsAt.getTime()) {
      return {
        allowed: false,
        isLifetimeMember: false,
        subscriptionStatus: status,
        trialEndsAt,
        paywallReason: "trial_expired",
      };
    }
    if (subscription.demosUsed >= 1) {
      return {
        allowed: false,
        isLifetimeMember: false,
        subscriptionStatus: status,
        trialEndsAt,
        paywallReason: "demo_post_used",
      };
    }
    return {
      allowed: true,
      isLifetimeMember: false,
      subscriptionStatus: status,
      trialEndsAt,
      paywallReason: null,
    };
  }

  if (["active", "paid", "trialing"].includes(status)) {
    const periodEnd = validDate(subscription.currentPeriodEnd);
    if (periodEnd && now.getTime() >= periodEnd.getTime()) {
      return {
        allowed: false,
        isLifetimeMember: false,
        subscriptionStatus: status,
        trialEndsAt,
        paywallReason: "subscription_expired",
      };
    }
    return {
      allowed: true,
      isLifetimeMember: false,
      subscriptionStatus: status,
      trialEndsAt,
      paywallReason: null,
    };
  }

  return {
    allowed: false,
    isLifetimeMember: false,
    subscriptionStatus: status || "unknown",
    trialEndsAt,
    paywallReason: "subscription_required",
  };
}
