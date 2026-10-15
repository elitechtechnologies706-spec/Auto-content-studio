import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import {
  getGetAuthSessionQueryKey,
  useCompleteGoogleSignIn,
} from "@workspace/api-client-react";
import { ArrowRight, WandSparkles } from "lucide-react";

const cookieRequest = { credentials: "include" as RequestCredentials };

export function GoogleOAuthCallback() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const completeSignIn = useCompleteGoogleSignIn({ request: cookieRequest });
  const started = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const providerError = params.get("error");
    window.history.replaceState(null, document.title, window.location.pathname);

    if (providerError || !code) {
      setError("Google sign-in was cancelled or could not be completed.");
      return;
    }

    completeSignIn.mutate(
      { data: { code } },
      {
        onSuccess: async () => {
          await queryClient.invalidateQueries({
            queryKey: getGetAuthSessionQueryKey(),
          });
          setLocation("/dashboard");
        },
        onError: () =>
          setError("Google sign-in failed or expired. Please try again."),
      },
    );
  }, [completeSignIn.mutate, queryClient, setLocation]);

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
