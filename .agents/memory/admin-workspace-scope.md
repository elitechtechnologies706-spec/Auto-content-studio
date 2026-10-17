---
name: Admin workspace scope
description: Security and entitlement boundaries for administrators working across client accounts.
---

Admin identities come from a server-side allowlist. Only allowlisted admins may switch the effective workspace, and auth/admin endpoints must continue to use the real signed-in identity. Admin screens may show client business data and tools, but never social tokens or other credentials. Lifetime access decisions always belong to admins; clients cannot grant it to themselves, and an admin cannot grant it to their own account. A client's own trial/payment entitlements remain in effect when an admin operates in that client's workspace; an admin's own account can use the tools without client billing limits.

**Why:** The user wants lifetime access decisions to remain admin-controlled. Global access is needed for support and operations, but must not allow tenant spoofing, credential exposure, or accidental bypass of a client's billing rules.

**How to apply:** Resolve workspace scope on the server from authenticated identity plus the admin allowlist; keep identity and admin routes unscoped; test non-admin scope rejection, self-grant rejection, and client entitlement behavior.
