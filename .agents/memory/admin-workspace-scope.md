---
name: Admin workspace scope
description: Security and entitlement boundaries for administrators working across client accounts.
---

Admin identities come from a server-side allowlist. Only allowlisted admins may switch the effective workspace, and auth/admin endpoints must continue to use the real signed-in identity. Admin screens may show client business data and tools, but never social tokens or other credentials. Lifetime access decisions always belong to admins; clients cannot grant it to themselves, and an admin cannot grant it to their own account. Admin accounts have unlimited free system access on their own account. A client's own trial/payment entitlements remain in effect when an admin operates in that client's workspace. On lifetime revocation, preserve a verifiable active paid period; otherwise return the account to normal trial rules.

**Why:** The user wants lifetime access decisions to remain admin-controlled, admins to have unlimited free system access, and VIP lifetime access to be revocable. Global access is needed for support and operations, but must not allow tenant spoofing, credential exposure, or accidental bypass of a client's billing rules.

**How to apply:** Resolve workspace scope on the server from authenticated identity plus the admin allowlist; keep identity and admin routes unscoped; test non-admin scope rejection, self-grant rejection, and client entitlement behavior.
