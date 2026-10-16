import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  getGetAuthSessionQueryKey,
  useSignInWithEmail,
  useSignUpWithEmail,
} from "@workspace/api-client-react";
import { ArrowRight, Eye, EyeOff } from "lucide-react";

const cookieRequest = { credentials: "include" as RequestCredentials };

function getErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === "object") {
    const value = error as {
      message?: string;
      data?: { message?: string; error?: string };
    };
    return value.data?.message || value.data?.error || value.message || fallback;
  }
  return fallback;
}

export function EmailPasswordForm({
  mode,
}: {
  mode: "signup" | "login";
}) {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const signUp = useSignUpWithEmail({ request: cookieRequest });
  const signIn = useSignInWithEmail({ request: cookieRequest });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState("");
  const [confirmationRequired, setConfirmationRequired] = useState(false);
  const loginMode = mode === "login";

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError("");
    setConfirmationRequired(false);
    const credentials = { email: email.trim().toLowerCase(), password };

    if (loginMode) {
      signIn.mutate(
        { data: credentials },
        {
          onSuccess: async () => {
            await queryClient.invalidateQueries({
              queryKey: getGetAuthSessionQueryKey(),
            });
            setLocation("/dashboard");
          },
          onError: (error) =>
            setFormError(
              getErrorMessage(error, "Email or password is incorrect."),
            ),
        },
      );
      return;
    }

    signUp.mutate(
      { data: credentials },
      {
        onSuccess: async (result) => {
          if (result.authenticated) {
            await queryClient.invalidateQueries({
              queryKey: getGetAuthSessionQueryKey(),
            });
            setLocation("/dashboard");
            return;
          }
          setConfirmationRequired(result.confirmationRequired);
          if (!result.confirmationRequired) {
            setFormError("Could not complete sign-up. Please try again.");
          }
        },
        onError: (error) =>
          setFormError(
            getErrorMessage(error, "Could not create the account. Try again."),
          ),
      },
    );
  };

  const pending = loginMode ? signIn.isPending : signUp.isPending;

  return (
    <>
      <h2>{loginMode ? "Welcome back" : "Create your account"}</h2>
      <p>
        {loginMode
          ? "Sign in with the email and password you created."
          : "Use your email address and choose a password for your account."}
      </p>
      {formError && (
        <div className="form-error" role="alert" data-testid="status-auth-error">
          {formError}
        </div>
      )}
      {confirmationRequired && (
        <div className="auth-confirmation" role="status" data-testid="status-email-confirmation">
          Check your inbox for a confirmation email, then sign in with your
          password.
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
          <p className="field-help password-help">
            Use at least 8 characters. Your password is managed securely by
            Supabase Auth.
          </p>
        )}
        <button
          className="btn btn-primary btn-wide"
          disabled={pending}
          type="submit"
          data-testid="button-email-submit"
        >
          {pending
            ? loginMode
              ? "Signing in…"
              : "Creating your account…"
            : loginMode
              ? "Sign in with email"
              : "Create account"}
          <ArrowRight size={14} />
        </button>
      </form>
    </>
  );
}
