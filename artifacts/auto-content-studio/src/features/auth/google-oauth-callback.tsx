import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowRight, WandSparkles } from "lucide-react";
import { useAuthSession } from "@/lib/auth-session";

export function GoogleOAuthCallback() {
  const [, setLocation] = useLocation();
  const session = useAuthSession();
  const [error, setError] = useState("");

  useEffect(() => {
    if (session.isLoading) return;

    const params = new URLSearchParams(window.location.search);
    const providerError = params.get("error") || params.get("error_description");
    if (providerError) {
      setError("Google sign-in was cancelled or could not be completed.");
      return;
    }

    if (session.data?.user) {
      const next = new URLSearchParams(window.location.search).get("next");
      window.history.replaceState(null, document.title, window.location.pathname);
      setLocation(next === "onboarding" ? "/onboarding" : "/dashboard");
      return;
    }

    if (session.isError || !params.has("code")) {
      setError("Google sign-in failed or expired. Please try again.");
    }
  }, [session.data, session.isError, session.isLoading, setLocation]);

  return (
    <main className="oauth-state">
      <div className="oauth-state-card">
        <span className="brand-mark">
          <WandSparkles size={17} strokeWidth={2.6} />
        </span>
        {error ? (
          <>
            <h1>Couldn’t sign you in</h1>
            <p>{error}</p>
            <Link className="btn btn-primary" href="/login">
              Return to sign in <ArrowRight size={14} />
            </Link>
          </>
        ) : (
          <>
            <h1>Finishing sign-in</h1>
            <p>Securely connecting your Google account to your workspace…</p>
            <span className="loading-dot" aria-label="Loading" />
          </>
        )}
      </div>
    </main>
  );
}
