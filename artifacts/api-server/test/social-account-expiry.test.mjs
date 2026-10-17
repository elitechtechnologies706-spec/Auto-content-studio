import assert from "node:assert/strict";
import { test } from "node:test";
import {
  expiryFromDuration,
  getSocialAccountExpiryInfo,
  refreshTokenExpiresSoon,
  shouldRefreshForRefreshTokenExpiry,
} from "../src/lib/social-account-expiry.ts";

const now = Date.parse("2026-10-17T12:00:00.000Z");

test("account expiry warning covers access and refresh token deadlines within seven days", () => {
  const info = getSocialAccountExpiryInfo({
    expiresAt: "2026-10-20T12:00:00.000Z",
    refreshExpiresAt: "2026-11-20T12:00:00.000Z",
  }, now);

  assert.equal(info.expiresSoon, true);
  assert.equal(info.expiryDataAvailable, true);
  assert.equal(refreshTokenExpiresSoon({ refreshExpiresAt: "2026-10-22T12:00:00.000Z" }, now), true);
});

test("a later deadline is healthy while missing or invalid dates are explicitly unknown", () => {
  const later = getSocialAccountExpiryInfo({
    expiresAt: "2026-11-20T12:00:00.000Z",
  }, now);
  const unknown = getSocialAccountExpiryInfo({
    expiresAt: "not-a-date",
    refreshExpiresAt: null,
  }, now);

  assert.equal(later.expiresSoon, false);
  assert.equal(later.expiryDataAvailable, true);
  assert.equal(unknown.expiresSoon, false);
  assert.equal(unknown.expiryDataAvailable, false);
  assert.equal(unknown.expiresAt, null);
  assert.equal(unknown.refreshExpiresAt, null);
});

test("provider duration values become absolute dates only when positive and finite", () => {
  assert.equal(expiryFromDuration(3600, now), "2026-10-17T13:00:00.000Z");
  assert.equal(expiryFromDuration(0, now), null);
  assert.equal(expiryFromDuration(Number.NaN, now), null);
  assert.equal(expiryFromDuration(Number.MAX_VALUE, now), null);
});

test("near-expiry refresh tokens are proactively checked at most once per day", () => {
  const expiresSoon = {
    refreshExpiresAt: "2026-10-20T12:00:00.000Z",
  };
  const checkedRecently = {
    ...expiresSoon,
    refreshExpiryCheckedAt: "2026-10-17T11:00:00.000Z",
  };
  const checkedYesterday = {
    ...expiresSoon,
    refreshExpiryCheckedAt: "2026-10-16T11:00:00.000Z",
  };

  assert.equal(shouldRefreshForRefreshTokenExpiry(expiresSoon, now), true);
  assert.equal(shouldRefreshForRefreshTokenExpiry(checkedRecently, now), false);
  assert.equal(shouldRefreshForRefreshTokenExpiry(checkedYesterday, now), true);
  assert.equal(shouldRefreshForRefreshTokenExpiry({ refreshExpiryCheckedAt: "invalid" }, now), false);
});
