import { useEffect, useState, type FormEvent } from "react";
import { getGetProfileQueryKey, useGeneratePost, useGetProfile, useJoinPlusWaitlist, type SocialPlatform } from "@workspace/api-client-react";
import { useLocation } from "wouter";
import { ArrowLeft, CheckCircle2, LockKeyhole } from "lucide-react";
import { LandingPage, OnboardingPage } from "./MarketingPages";
import { useAuthSession } from "@/lib/auth-session";
import { requireSupabase } from "@/lib/supabase";
import "./public-routes.css";

const request = { credentials: "include" as RequestCredentials };
const scheduledPlatforms: SocialPlatform[] = ["instagram", "facebook", "tiktok", "linkedin", "x"];

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init,
    credentials: "include",
    headers: { "content-type": "application/json", ...init?.headers },
  });
  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
  return result;
}

export function LandingRoute() {
  const [, setLocation] = useLocation();
  useEffect(() => {
    document.title = "AutoContentStudio - Free AI Content Scheduler";
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    description?.setAttribute("content", "Create AI captions, schedule posts, and track social growth with AutoContentStudio. Start free with no credit card required.");
  }, []);
  return <LandingPage onStartFree={() => setLocation("/signup")} onSignIn={() => setLocation("/login")} />;
}

function nextKampalaSlot(): Date {
  const now = new Date();
  const kampalaNow = new Date(now.getTime() + 3 * 60 * 60 * 1000);
  const day = new Date(Date.UTC(kampalaNow.getUTCFullYear(), kampalaNow.getUTCMonth(), kampalaNow.getUTCDate()));
  const candidates = [9, 13, 18].map((hour) => new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour - 3)));
  const next = candidates.find((candidate) => candidate > now);
  if (next) return next;
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + 1, 6));
}

export function OnboardingRoute() {
  const [, setLocation] = useLocation();
  const session = useAuthSession();
  const profile = useGetProfile({
    query: { queryKey: getGetProfileQueryKey(), enabled: !!session.data?.user, retry: false },
    request,
  });
  const generate = useGeneratePost({ request });
  const [step, setStep] = useState(1);
  const [businessName, setBusinessName] = useState("");
  const [niche, setNiche] = useState("");
  const [topic, setTopic] = useState("");
  const [clientId, setClientId] = useState("");
  const [postId, setPostId] = useState("");
  const [selectedPlatforms, setSelectedPlatforms] = useState<SocialPlatform[]>(["instagram"]);
  const [generated, setGenerated] = useState<{ caption: string; hashtags: string[]; bestTime: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    if (!session.isLoading && !session.data?.user) setLocation("/login?next=onboarding");
  }, [session.data, session.isLoading, setLocation]);

  useEffect(() => {
    if (!profile.data) return;
    setBusinessName((current) => current || profile.data.businessName || "");
    if (profile.data.platforms.length) setSelectedPlatforms(profile.data.platforms);
  }, [profile.data]);

  const togglePlatform = (platform: string) => {
    if (!scheduledPlatforms.includes(platform as SocialPlatform)) return;
    const selected = platform as SocialPlatform;
    setSelectedPlatforms((current) => current.includes(selected)
      ? current.filter((value) => value !== selected)
      : [...current, selected]);
  };

  const saveNiche = async () => {
    setError("");
    setBusy(true);
    try {
      await apiJson<{ saved: boolean }>("/profile/onboarding", {
        method: "POST",
        body: JSON.stringify({ businessName: businessName.trim(), niche }),
      });
      const clients = await apiJson<Array<{ id: string; name: string }>>("/clients");
      const existing = clients.find((client) => client.name.toLocaleLowerCase() === businessName.trim().toLocaleLowerCase());
      const client = existing ?? await apiJson<{ id: string }>("/clients", {
        method: "POST",
        body: JSON.stringify({ name: businessName.trim(), niche, services: [niche] }),
      });
      setClientId(client.id);
      setStep(2);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn’t save your business details.");
    } finally {
      setBusy(false);
    }
  };

  const connect = async (platform: string) => {
    setError("");
    try {
      const result = await apiJson<{ authorizationUrl: string }>(`/social-accounts/${platform}/connect`, { method: "POST" });
      window.location.assign(result.authorizationUrl);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "This account could not be connected right now.");
    }
  };

  const createDraft = () => {
    setError("");
    if (!clientId) {
      setError("Save your business details first.");
      return;
    }
    if (selectedPlatforms.length === 0) {
      setError("Choose at least one platform, or select Instagram to continue with a demo schedule.");
      return;
    }
    generate.mutate({
      data: {
        topic: topic.trim(),
        language: "en",
        clientId,
        platforms: selectedPlatforms,
      },
    }, {
      onSuccess: (post) => {
        setPostId(post.id);
        setGenerated({
          caption: post.caption || "",
          hashtags: post.hashtags,
          bestTime: "Next available 09:00, 13:00, or 18:00 Kampala time",
        });
        setStep(4);
      },
      onError: (caught) => setError(caught instanceof Error ? caught.message : "The first draft could not be generated."),
    });
  };

  const schedule = async () => {
    if (!postId) return;
    setError("");
    setBusy(true);
    try {
      await apiJson(`/posts/${postId}/schedule`, {
        method: "POST",
        body: JSON.stringify({
          scheduledAt: nextKampalaSlot().toISOString(),
          platforms: selectedPlatforms,
        }),
      });
      setSuccess("Your first post is scheduled. You’re ready to go!");
      try { window.sessionStorage.setItem("acs-welcome-dashboard", "1"); } catch { /* optional welcome state */ }
      window.setTimeout(() => setLocation("/dashboard"), 900);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The post could not be scheduled.");
    } finally {
      setBusy(false);
    }
  };

  if (session.isLoading || !session.data?.user) {
    return <main className="public-loading"><span className="acs-button-pulse" /> Checking your session…</main>;
  }

  return <OnboardingPage
    step={step}
    businessName={businessName}
    setBusinessName={setBusinessName}
    niche={niche}
    setNiche={setNiche}
    topic={topic}
    setTopic={setTopic}
    selectedPlatforms={selectedPlatforms}
    onTogglePlatform={togglePlatform}
    onConnect={connect}
    onSkipConnect={() => setStep(3)}
    onSaveNiche={saveNiche}
    onGenerate={createDraft}
    onSchedule={schedule}
    generated={generated}
    busy={busy || generate.isPending}
    error={error || (generate.error instanceof Error ? generate.error.message : null)}
    success={success}
  />;
}

export function DashboardWelcome() {
  const [visible, setVisible] = useState(() => {
    try {
      const value = window.sessionStorage.getItem("acs-welcome-dashboard") === "1";
      if (value) window.sessionStorage.removeItem("acs-welcome-dashboard");
      return value;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!visible) return;
    const timeout = window.setTimeout(() => setVisible(false), 6500);
    return () => window.clearTimeout(timeout);
  }, [visible]);
  if (!visible) return null;
  return <div className="dashboard-welcome" role="status">
    <div className="dashboard-welcome-confetti" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
    <CheckCircle2 size={20} />
    <span><b>You’re ready!</b><small>Your business workspace is set up and your first post is in the schedule.</small></span>
    <button type="button" onClick={() => setVisible(false)} aria-label="Dismiss welcome message">×</button>
  </div>;
}

export function PasswordRecoveryRoute() {
  const [, setLocation] = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const isReset = ["/reset-password", "/auth/reset-password"].includes(window.location.pathname);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const auth = requireSupabase().auth;
      if (!isReset) {
        const { error: resetError } = await auth.resetPasswordForEmail(email.trim(), {
            redirectTo: "https://autocontentstudio.site/reset-password",
        });
        if (resetError) throw resetError;
          setMessage("Check your email for a password reset link.");
      } else {
        if (password.length < 8) throw new Error("Use a password with at least 8 characters.");
        if (password !== confirmPassword) throw new Error("The passwords do not match.");
        const { error: updateError } = await auth.updateUser({ password });
        if (updateError) throw updateError;
        await auth.signOut();
        setMessage("Your password has been changed. Sign in with your new password.");
        window.setTimeout(() => setLocation("/login"), 1100);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The request could not be completed.");
    } finally {
      setBusy(false);
    }
  };

  return <main className="public-auth-page">
    <section className="public-auth-card">
      <div className="public-auth-icon"><LockKeyhole size={20} /></div>
      <p className="public-eyebrow">ACCOUNT ACCESS</p>
      <h1>{isReset ? "Choose a new password" : "Reset your password"}</h1>
      <p>{isReset ? "Set a new password for your Auto Content Studio account." : "Enter your account email and we’ll send a secure reset link."}</p>
      <form onSubmit={submit}>
        {!isReset ? <label>Email address<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label> : <>
          <label>New password<input type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <label>Confirm new password<input type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
        </>}
        {error && <p className="public-form-error" role="alert">{error}</p>}
        {message && <p className="public-form-success" role="status">{message}</p>}
        <button type="submit" disabled={busy}>{busy ? "Working…" : isReset ? "Save new password" : "Send reset link"}</button>
      </form>
      <a className="public-back-link" href="/login"><ArrowLeft size={15} /> Back to sign in</a>
    </section>
  </main>;
}

export function PublicInfoRoute({ kind }: { kind: "privacy" | "terms" | "pricing" | "blog" }) {
  const [, setLocation] = useLocation();
  const session = useAuthSession();
  const waitlist = useJoinPlusWaitlist({ request });
  const [waitlistMessage, setWaitlistMessage] = useState("");
  const titles = {
    privacy: "Privacy",
    terms: "Terms of use",
    pricing: "Simple pricing",
    blog: "Studio notes",
  };
  useEffect(() => {
    document.title = `${titles[kind]} | AutoContentStudio`;
  }, [kind]);
  if (kind === "pricing") {
    const joinWaitlist = () => {
      setWaitlistMessage("");
      if (!session.data?.user) {
        setLocation("/login");
        return;
      }
      waitlist.mutate(undefined, {
        onSuccess: () => setWaitlistMessage("You’re on the PLUS waitlist. No payment was taken, and waitlist access does not unlock Ads yet."),
        onError: (error) => {
          const status = typeof error === "object" && error !== null && "status" in error
            ? Number((error as { status?: unknown }).status)
            : 0;
          setWaitlistMessage(status === 401
            ? "Sign in to join the PLUS waitlist."
            : "We couldn’t save your request right now. Please try again.");
        },
      });
    };
    return <main className="public-info"><a href="/" className="public-back-link"><ArrowLeft size={15} /> AutoContentStudio</a><p className="public-eyebrow">PRICING</p><h1>Start free. Upgrade when you’re ready.</h1><p>Free includes 3 connected accounts and 10 scheduled posts per month. PLUS adds paid-ad drafting tools. Checkout is not connected, so the PLUS button only records a waitlist request.</p><div className="public-price-grid">
      <article><h2>Free</h2><strong>$0 / month</strong><p>3 connected accounts · 10 scheduled posts per month · watermark on · no ad tools</p><a href="/signup">Start Free</a></article>
      <article><h2>PLUS</h2><strong>$19 / month</strong><p>Unlimited accounts and posts · watermark off · unlimited Google Flow · Paid Ads Dashboard · AI ad creatives</p><button type="button" onClick={joinWaitlist} disabled={waitlist.isPending}>{waitlist.isPending ? "Saving request…" : "Join PLUS Waitlist"}</button><small>Waitlist only; no payment and no ad access until PLUS is enabled.</small></article>
      <article><h2>Pro · legacy</h2><strong>$9 / month</strong><p>Legacy plan for existing users. New PLUS features are not included.</p><button type="button" disabled>Existing users only</button></article>
    </div>{waitlistMessage && <p className="public-form-success" role="status" data-testid="status-plus-waitlist">{waitlistMessage}</p>}</main>;
  }
  if (kind === "blog") {
    return <main className="public-info"><a href="/" className="public-back-link"><ArrowLeft size={15} /> AutoContentStudio</a><p className="public-eyebrow">STUDIO NOTES</p><h1>Guides for a steadier content rhythm</h1><p>Articles and practical guides are coming soon. In the meantime, you can start with the free content calendar.</p><a href="/signup">Start Free</a></main>;
  }
  return <main className="public-info public-legal"><a href="/" className="public-back-link"><ArrowLeft size={15} /> AutoContentStudio</a><p className="public-eyebrow">AUTO CONTENT STUDIO</p><h1>{titles[kind]}</h1><p className="public-updated">Last updated October 21, 2026</p>
    {kind === "privacy" ? <>
      <h2>Information we use</h2><p>We use account details, business profile information, connected social account data, and content you create to provide the service. Social access tokens are stored by the service for the account connection and publishing features you authorize.</p>
      <h2>How we use it</h2><p>We use this information to authenticate your account, generate and manage drafts, schedule posts, and display service analytics. We do not sell personal information.</p>
      <h2>Connected accounts and media</h2><p>You can disconnect a social account from Settings. Uploaded media and drafts are workspace content and are available only to authorized users of that workspace.</p>
      <h2>Your choices</h2><p>You may update your profile, disconnect integrations, or request account deletion by contacting the service operator through the support channel in the app.</p>
    </> : <>
      <h2>Using the service</h2><p>Use Auto Content Studio only for accounts and content you are authorized to manage. You are responsible for reviewing generated content, rights to uploaded media, and compliance with the rules of each connected platform.</p>
      <h2>Publishing and scheduling</h2><p>Scheduling depends on valid platform access and availability. A scheduled post may fail if a platform rejects it, a connection expires, or its requirements change. Review your queue and account status regularly.</p>
      <h2>Plans and availability</h2><p>The free tier and planned Pro offer are described on the pricing page. Paid checkout is not available while Pro is marked Coming Soon. We may update service features and these terms.</p>
      <h2>Contact and account closure</h2><p>You can disconnect accounts in Settings and contact support for account questions. We may suspend access for misuse or security concerns.</p>
    </>}
  </main>;
}
