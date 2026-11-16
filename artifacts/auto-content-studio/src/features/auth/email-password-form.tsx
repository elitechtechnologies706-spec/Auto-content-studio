import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { AUTH_SESSION_QUERY_KEY } from "@/lib/auth-session";
import { requireSupabase, setRememberMePreference } from "@/lib/supabase";

function getErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object") {
    const value = error as { message?: string };
    return value.message || fallback;
  }
  return fallback;
}

export function EmailPasswordForm({
  mode,
  rememberMe: controlledRememberMe,
  onRememberMeChange,
}: {
  mode: "signup" | "login";
  rememberMe?: boolean;
  onRememberMeChange?: (remember: boolean) => void;
}) {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [localRememberMe, setLocalRememberMe] = useState(false);
  const rememberMe = controlledRememberMe ?? localRememberMe;
  const setRememberMe = onRememberMeChange ?? setLocalRememberMe;
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState("");
  const [confirmationRequired, setConfirmationRequired] = useState(false);
  const [pending, setPending] = useState(false);
  const loginMode = mode === "login";

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError("");
    setConfirmationRequired(false);
    setPending(true);
    try {
      const client = requireSupabase();
      const credentials = { email: email.trim().toLowerCase(), password };
      setRememberMePreference(loginMode && rememberMe);

      if (loginMode) {
        const { data, error } =
          await client.auth.signInWithPassword(credentials);
        if (error) throw error;
        queryClient.setQueryData(AUTH_SESSION_QUERY_KEY, data.session);
        setLocation(new URLSearchParams(window.location.search).get("next") === "onboarding" ? "/onboarding" : "/dashboard");
        return;
      }

      if (password !== confirmPassword) {
        throw new Error("Passwords do not match.");
      }

      const { data, error } = await client.auth.signUp({
        ...credentials,
        options: {
          emailRedirectTo: "https://autocontentstudio.site/auth/callback",
        },
      });
      if (error) throw error;

      if (data.session) {
        queryClient.setQueryData(AUTH_SESSION_QUERY_KEY, data.session);
        setLocation("/dashboard");
        return;
      }

      setConfirmationRequired(true);
    } catch (error) {
      setFormError(
        getErrorMessage(
          error,
          loginMode
            ? "Email or password is incorrect."
            : "Could not create the account. Try again.",
        ),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <h1>{loginMode ? "Welcome back" : "Create your account"}</h1>
      <p>
        {loginMode
          ? "Please sign in to continue. Use the email and password you created."
          : "Use your email address and choose a password for your account."}
      </p>
      {formError && (
        <div className="form-error" role="alert" data-testid="status-auth-error">
          {formError}
        </div>
      )}
      {confirmationRequired && (
        <div className="auth-confirmation" role="status" data-testid="status-email-confirmation">
          Check your email for a confirmation link. After confirming, you’ll be
          taken to your dashboard.
        </div>
      )}
      <form onSubmit={onSubmit}>
        <label className="form-label" htmlFor="email">
          Email address
        </label>
        <input
          id="email"
          className="field"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
          maxLength={254}
          data-testid="input-email"
        />
        <label className="form-label password-label" htmlFor="password">
          Password
        </label>
        <div className="password-input-wrap">
          <input
            id="password"
            className="field"
            type={showPassword ? "text" : "password"}
            autoComplete={loginMode ? "current-password" : "new-password"}
            placeholder={loginMode ? "Enter your password" : "Choose a password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
            minLength={8}
            maxLength={128}
            data-testid="input-password"
          />
          <button
            className="password-visibility-toggle"
            type="button"
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((visible) => !visible)}
            data-testid="button-toggle-password"
          >
            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
        {!loginMode && (
          <>
            <label className="form-label password-label" htmlFor="confirm-password">
              Confirm password
            </label>
            <input
              id="confirm-password"
              className="field"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Enter your password again"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
              minLength={8}
              maxLength={128}
              data-testid="input-confirm-password"
            />
          </>
        )}
        {loginMode && !onRememberMeChange && (
          <label className="remember-me-option">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(event) => setRememberMe(event.target.checked)}
              data-testid="checkbox-remember-me"
            />
            <span>Remember me for 7 days</span>
          </label>
        )}
        {!loginMode && (
          <p className="field-help password-help">
            Use at least 8 characters. Your password is managed securely by
            Supabase Auth.
          </p>
        )}
        {loginMode && (
          <a className="forgot-password-link" href="/forgot-password">
            Forgot password?
          </a>
        )}
        <button
          className="btn btn-primary btn-wide auth-email-submit"
          disabled={pending}
          type="submit"
          data-testid="button-email-submit"
        >
          {pending
            ? loginMode
              ? "Signing in…"
              : "Creating your account…"
            : loginMode
              ? "Sign in"
              : "Create account"}
          <ArrowRight size={14} />
        </button>
      </form>
    </>
  );
}
