import { useEffect, useRef } from "react";
import { useClaimReferral } from "@workspace/api-client-react";
import { useAuthSession } from "@/lib/auth-session";

export function ReferralAttribution() {
  const session = useAuthSession();
  const attemptedForUser = useRef<string | null>(null);
  const claim = useClaimReferral({
    request: { credentials: "include" as RequestCredentials },
  });

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("ref");
    if (code) {
      try { window.localStorage.setItem("acs:referral-code", code.trim().toUpperCase()); } catch { /* Referral attribution is optional. */ }
    }
  }, []);

  useEffect(() => {
    const userId = session.data?.user?.id;
    if (!userId || attemptedForUser.current === userId) return;
    let code: string | null = null;
    try { code = window.localStorage.getItem("acs:referral-code"); } catch { return; }
    if (!code) return;
    attemptedForUser.current = userId;
    claim.mutate({ data: { code } }, {
      onSuccess: () => {
        try { window.localStorage.removeItem("acs:referral-code"); } catch { /* No action needed. */ }
      },
      onError: () => {
        // Invalid or self-referral codes should not retry on every route change.
        try { window.localStorage.removeItem("acs:referral-code"); } catch { /* No action needed. */ }
      },
    });
  }, [claim, session.data?.user?.id]);

  return null;
}
