import { useEffect, useState } from "react";
import { ArrowRight, WandSparkles } from "lucide-react";
import { Link, useLocation } from "wouter";
import { useAuthSession } from "@/lib/auth-session";

export function SupabaseAuthCallback() {
  const [, setLocation] = useLocation();
  const session = useAuthSession();
  const [error, setError] = useState("");

  useEffect(() => {
    if (session.isLoading) return;

    const params = new URLSearchParams(window.location.search);
    const providerError = params.get("error") || params.get("error_description");
    if (providerError) {
      setError("That confirmation link was cancelled or has expired. Request a new one and try again.");
      return;
    }

    if (session.data?.user) {
      // Supabase Auth exchanges the PKCE code from the URL during client
      // initialization (detectSessionInUrl). This route verifies the session,
      // removes the one-time code from browser history, and finishes sign-in.
      window.history.replaceState(null, document.title, window.location.pathname);
      setLocation("/dashboard");
      return;
    }

    if (session.isError || params.has("code") || params.has("token_hash")) {
      setError("We couldn’t verify that link. It may have expired; please sign in or request a new link.");
    } else {
      setError("No confirmation link was found. Please use the link in your email.");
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
            <h1>Couldn’t verify your email</h1>
            <p role="alert" data-testid="status-auth-callback-error">{error}</p>
            <Link className="btn btn-primary" href="/login">
              Go to sign in <ArrowRight size={14} />
            </Link>
          </>
        ) : (
          <>
            <h1>Confirming your account</h1>
            <p>We’re securely finishing your sign-in…</p>
            <span className="loading-dot" aria-label="Loading" />
          </>
        )}
      </div>
    </main>
  );
}
