import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isAdminEmail,
  resolveAdminWorkspaceScope,
} from "../src/lib/admin-access.ts";
import {
  getContentAccess,
  statusAfterLifetimeRevocation,
} from "../src/lib/subscription-access.ts";
import { GetAdminServiceAccessResponse } from "../../../lib/api-zod/src/generated/api.ts";

function withAdminEmails(callback) {
  const previous = process.env.ADMIN_EMAILS;
  process.env.ADMIN_EMAILS = "owner@example.com, second@example.com";
  try {
    callback();
  } finally {
    if (previous === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = previous;
  }
}

test("admin allowlist matches email addresses without case sensitivity", () => {
  withAdminEmails(() => {
    assert.equal(isAdminEmail("OWNER@example.com"), true);
    assert.equal(isAdminEmail("second@example.com"), true);
    assert.equal(isAdminEmail("client@example.com"), false);
    assert.equal(isAdminEmail(null), false);
  });
});

test("only an allowlisted admin can switch to another account workspace", () => {
  withAdminEmails(() => {
    const clientId = "7d5e4a11-9fbc-4c5b-8aaf-334a11363f10";
    const denied = resolveAdminWorkspaceScope(
      "cb4a1b70-f0d5-4c0d-9429-7dd6de2d75ac",
      "client@example.com",
      clientId,
    );
    assert.equal(denied.allowed, false);
    assert.equal(denied.statusCode, 403);

    const allowed = resolveAdminWorkspaceScope(
      "cb4a1b70-f0d5-4c0d-9429-7dd6de2d75ac",
      "owner@example.com",
      clientId,
    );
    assert.equal(allowed.allowed, true);
    if (allowed.allowed) {
      assert.equal(allowed.workspaceUserId, clientId);
      assert.equal(allowed.actorUserId, "cb4a1b70-f0d5-4c0d-9429-7dd6de2d75ac");
      assert.equal(allowed.isAdmin, true);
    }
  });
});

test("identity and admin routes cannot be switched through the workspace header", () => {
  withAdminEmails(() => {
    const adminId = "cb4a1b70-f0d5-4c0d-9429-7dd6de2d75ac";
    const scope = resolveAdminWorkspaceScope(
      adminId,
      "owner@example.com",
      "7d5e4a11-9fbc-4c5b-8aaf-334a11363f10",
      true,
    );
    assert.equal(scope.allowed, true);
    if (scope.allowed) assert.equal(scope.workspaceUserId, adminId);
  });
});

test("cross-client admin service response schema strips social credentials", () => {
  const result = GetAdminServiceAccessResponse.parse({
    subscriptions: [],
    payments: [],
    socialAccounts: [{
      id: "7d5e4a11-9fbc-4c5b-8aaf-334a11363f10",
      userId: "cb4a1b70-f0d5-4c0d-9429-7dd6de2d75ac",
      businessName: "Example business",
      email: "client@example.com",
      platform: "instagram",
      accountName: "Example profile",
      status: "connected",
      connectedAt: "2026-10-26T08:00:00.000Z",
      accessToken: "must-not-be-returned",
      pageId: "private-page-id",
    }],
    campaigns: [],
    paidCampaigns: [],
  });
  assert.equal(Object.hasOwn(result.socialAccounts[0], "accessToken"), false);
  assert.equal(Object.hasOwn(result.socialAccounts[0], "pageId"), false);
});

test("lifetime membership bypasses trial and post limits", () => {
  const access = getContentAccess(
    {
      status: "free_demo",
      createdAt: new Date("2026-09-01T00:00:00.000Z"),
      demosUsed: 1,
      demoUnlocked: false,
      lifetimeAccess: true,
      currentPeriodEnd: null,
    },
    new Date("2026-10-01T00:00:00.000Z"),
  );
  assert.equal(access.allowed, true);
  assert.equal(access.isLifetimeMember, true);
  assert.equal(access.paywallReason, null);
});

test("administrator can use tools on their own account without a client plan", () => {
  const access = getContentAccess(null, new Date(), true);
  assert.equal(access.allowed, true);
  assert.equal(access.isLifetimeMember, true);
  assert.equal(access.subscriptionStatus, "admin");
  assert.equal(access.trialEndsAt, null);
  assert.equal(access.paywallReason, null);
});

test("revoking lifetime ends free access but preserves a valid paid subscription period", () => {
  const now = new Date("2026-10-17T12:00:00.000Z");
  assert.equal(
    statusAfterLifetimeRevocation(
      { status: "active", currentPeriodEnd: "2026-10-18T12:00:00.000Z" },
      now,
    ),
    "active",
  );
  assert.equal(
    statusAfterLifetimeRevocation(
      { status: "active", currentPeriodEnd: null },
      now,
    ),
    "free_demo",
  );
  assert.equal(
    statusAfterLifetimeRevocation(
      { status: "free_demo", currentPeriodEnd: null },
      now,
    ),
    "free_demo",
  );
});

test("normal demo permits one post for seven days, then blocks creation", () => {
  const subscription = {
    status: "free_demo",
    createdAt: new Date("2026-10-01T00:00:00.000Z"),
    demosUsed: 0,
    demoUnlocked: false,
    lifetimeAccess: false,
    currentPeriodEnd: null,
  };
  assert.equal(
    getContentAccess(subscription, new Date("2026-10-03T00:00:00.000Z")).allowed,
    true,
  );
  assert.equal(
    getContentAccess({ ...subscription, demosUsed: 1 }, new Date("2026-10-03T00:00:00.000Z"))
      .paywallReason,
    "demo_post_used",
  );
  assert.equal(
    getContentAccess(subscription, new Date("2026-10-09T00:00:00.000Z")).paywallReason,
    "trial_expired",
  );
});

test("payment failures block normal accounts but not lifetime accounts", () => {
  const subscription = {
    status: "payment_failed",
    createdAt: new Date("2026-10-01T00:00:00.000Z"),
    demosUsed: 1,
    demoUnlocked: false,
    lifetimeAccess: false,
    currentPeriodEnd: null,
  };
  assert.equal(getContentAccess(subscription).paywallReason, "payment_failed");
  assert.equal(
    getContentAccess({ ...subscription, lifetimeAccess: true }).allowed,
    true,
  );
});

