---
name: Netlify custom-domain TLS
description: A production certificate mismatch observed between the generated Netlify hostname and Auto Content Studio's custom domain.
---

The generated `*.netlify.app` hostname can serve the updated site while `autocontentstudio.site` presents a certificate whose subject and SAN cover only `*.netlify.app`. In that state, normal HTTPS validation fails even though a diagnostic request with certificate verification disabled may reach the app. Never treat the insecure request as proof that the custom domain is safe to use.

**Why:** a deploy can succeed independently of custom-domain certificate provisioning, leaving the main domain unusable or unsafe for visitors.

**How to apply:** verify the custom domain is attached to the correct Netlify site, confirm its DNS points to that site, and re-provision HTTPS until the certificate SAN includes `autocontentstudio.site` before reporting the custom domain as live.
