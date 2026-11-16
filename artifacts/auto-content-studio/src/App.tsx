import { lazy, Suspense, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, CalendarDays,
  AlertTriangle, Bell, Check, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, CreditCard, FileText,
  ImagePlus, LayoutDashboard, LogOut, MapPin, Megaphone, MessageCircle, Moon, Palette, Plus, Search, Settings2, Sun, Video, X,
  Send, ShieldCheck, Sparkles, Store, Unlink, Users, WandSparkles, MoreHorizontal, type LucideIcon,
} from 'lucide-react';
import {
  getGetDashboardActivityQueryKey, getGetDashboardContentQueryKey, getGetDashboardSummaryQueryKey,
  getGetPlatformResultsQueryKey, getGetProfileQueryKey, getGetBillingSummaryQueryKey, getHealthCheckQueryKey,
  getGetSocialProviderStatusQueryKey,
  getListCampaignsQueryKey, useScorePostVirality, useRewritePostForVirality, useRunAudienceTest,
  useDeleteAccount, useDeleteSocialAccount, useGetPlatformResults, useGetSocialProviderStatus, useStartSocialAccountConnection,
  usePublishSocialTestPost, useGetDashboardActivity,
  useGeneratePost, useGetDashboardContent, useGetDashboardSummary,
  useGetBillingSummary, useGetProfile, useHealthCheck,
  getListMediaAssetsQueryKey, getListSocialAccountsQueryKey, useListCampaigns, useListMediaAssets, useListSocialAccounts, useUpdatePost, useUpdatePostStatus, useUpdateProfile,
  getGetPlusAccessQueryKey, useGetPlusAccess,
  getAdminWorkspaceId, setAdminWorkspaceId,
} from '@workspace/api-client-react';
import { Link, Route, Switch, useLocation, Router as WouterRouter } from 'wouter';
import { FcGoogle } from 'react-icons/fc';
import { FaFacebookF, FaInstagram, FaLinkedinIn, FaPinterestP, FaThreads, FaTiktok, FaXTwitter, FaYoutube } from 'react-icons/fa6';
import type { IconType } from 'react-icons';
import { EmailPasswordForm } from '@/features/auth/email-password-form';
import { GoogleOAuthCallback } from '@/features/auth/google-oauth-callback';
import { SupabaseAuthCallback } from '@/features/auth/supabase-auth-callback';
import { useAuthSession } from '@/lib/auth-session';
import { clearBrowserSessionStorage, requireSupabase, setRememberMePreference } from '@/lib/supabase';
import { PrivateMediaImage, PrivateVideoPreview } from '@/components/private-media';
import { optimizeImageForUpload } from '@/lib/media-optimization';
import { ErrorBoundary } from '@/components/error-boundary';
import { FlowPromptsPage, IdeasPage, RepurposePage } from '@/features/content-tools/ContentTools';
import { HomeVoiceCommandCard } from '@/features/editor/VoiceCommandTools';
import { LocalFlowPromptTool } from '@/features/editor/LocalFlowPromptTool';
const AdminHub = lazy(() => import('@/features/admin/AdminHub').then((module) => ({ default: module.AdminHub })));
const BillingPage = lazy(() => import('@/features/billing/BillingPage').then((module) => ({ default: module.BillingPage })));
const DevBillingPage = lazy(() => import('@/features/dev/DevBusinessFeatures').then((module) => ({ default: module.DevBillingPage })));
const DevPaymentPage = lazy(() => import('@/features/dev/DevBusinessFeatures').then((module) => ({ default: module.DevPaymentPage })));
const DevPaymentsAdminPage = lazy(() => import('@/features/dev/DevBusinessFeatures').then((module) => ({ default: module.DevPaymentsAdminPage })));
const DevWorkspaceSettingsPage = lazy(() => import('@/features/dev/DevBusinessFeatures').then((module) => ({ default: module.DevWorkspaceSettingsPage })));
const DevWorkflowPage = lazy(() => import('@/features/dev/DevBusinessFeatures').then((module) => ({ default: module.DevWorkflowPage })));
const DevLeaderboardPage = lazy(() => import('@/features/dev/DevBusinessFeatures').then((module) => ({ default: module.DevLeaderboardPage })));
const DevDashboardHome = lazy(() => import('@/features/dev/DevBusinessFeatures').then((module) => ({ default: module.DevDashboardHome })));
const DevAutoPlanPanel = lazy(() => import('@/features/dev/DevBusinessFeatures').then((module) => ({ default: module.DevAutoPlanPanel })));
const OrdersPage = lazy(() => import('@/features/orders/OrdersPage').then((module) => ({ default: module.OrdersPage })));
const DevAdminOverviewPage = lazy(() => import('@/features/dev/DevAdminV2').then((module) => ({ default: module.DevAdminOverviewPage })));
const DevAdminBusinessesPage = lazy(() => import('@/features/dev/DevAdminV2').then((module) => ({ default: module.DevAdminBusinessesPage })));
const DevAdminBusinessDetailPage = lazy(() => import('@/features/dev/DevAdminV2').then((module) => ({ default: module.DevAdminBusinessDetailPage })));
const DevAdminAutomationPage = lazy(() => import('@/features/dev/DevAdminV2').then((module) => ({ default: module.DevAdminAutomationPage })));
const DevAdminSettingsPage = lazy(() => import('@/features/dev/DevAdminV2').then((module) => ({ default: module.DevAdminSettingsPage })));
const PaidAdsDashboard = lazy(() => import('@/features/ads/PaidAdsDashboard').then((module) => ({ default: module.PaidAdsDashboard })));
import { ReferralAttribution } from '@/features/billing/ReferralAttribution';
const CampaignsPage = lazy(() => import('@/features/campaigns/CampaignsPage').then((module) => ({ default: module.CampaignsPage })));
const MediaLibraryPanel = lazy(() => import('@/features/media/MediaLibraryPanel').then((module) => ({ default: module.MediaLibraryPanel })));
const VideoStudioFlow = lazy(() => import('@/features/video/VideoStudioFlow').then((module) => ({ default: module.VideoStudioFlow })));
const VideoStudioTools = lazy(() => import('@/features/video/VideoStudioTools').then((module) => ({ default: module.VideoStudioTools })));
const MediaEditor = lazy(() => import('@/components/media-editor').then((module) => ({ default: module.MediaEditor })));
const BrowserEditor = lazy(() => import('@/features/editor/BrowserEditor').then((module) => ({ default: module.BrowserEditor })));
const SupportWidget = lazy(() => import('@/features/support/SupportWidget').then((module) => ({ default: module.SupportWidget })));
const AgentDashboard = lazy(() => import('@/features/owner/OwnerFeatures').then((module) => ({ default: module.AgentDashboard })));
const BusinessPhotosPanel = lazy(() => import('@/features/owner/OwnerFeatures').then((module) => ({ default: module.BusinessPhotosPanel })));
import { AgentAttribution } from '@/features/owner/AgentAttribution';
import { DashboardWelcome, LandingRoute, OnboardingRoute, PasswordRecoveryRoute, PublicInfoRoute } from '@/features/public/PublicRoutes';
const ProductCatalog = lazy(() => import('@/features/products/ProductCatalog').then((module) => ({ default: module.ProductCatalog })));
import fullLogo from '@/assets/logo-full-transparent.webp';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import { ClientSwitcher, Phase2NavigationLinks, useClientScope } from '@/features/phase2/Phase2Shell';
import type { ActivityItem, AudienceTestResult, DashboardContent as DashboardContentData, MediaAssetItem, PlatformPublishResult, PostItem, SocialAccountSummary, UserProfileUpdate, ViralScore } from '@workspace/api-client-react';

const Phase2Dashboard = lazy(() => import('@/features/phase2/Phase2Surfaces').then((module) => ({ default: module.Phase2Dashboard })));
const Phase2Calendar = lazy(() => import('@/features/phase2/Phase2Surfaces').then((module) => ({ default: module.Phase2Calendar })));
const Phase2Posts = lazy(() => import('@/features/phase2/Phase2Surfaces').then((module) => ({ default: module.Phase2Posts })));
const Phase2Approvals = lazy(() => import('@/features/phase2/Phase2Surfaces').then((module) => ({ default: module.Phase2Approvals })));
const Phase2Analytics = lazy(() => import('@/features/phase2/Phase2Surfaces').then((module) => ({ default: module.Phase2Analytics })));
const Phase2Integrations = lazy(() => import('@/features/phase2/Phase2Surfaces').then((module) => ({ default: module.Phase2Integrations })));
const SocialConnectionsPanel = lazy(() => import('@/features/phase2/Phase2Surfaces').then((module) => ({ default: module.SocialConnectionsPanel })));
const CreatePipeline = lazy(() => import('@/features/phase2/Phase2Surfaces').then((module) => ({ default: module.CreatePipeline })));

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
// Preview and hosted builds both use Supabase Auth; there is no anonymous DEV bypass.
const DEV_AUTH_BYPASS = false;
const DEV_PREVIEW_PROFILE = {
  businessName: 'My Business',
  email: 'dev-mode@localhost',
  phone: null,
  isAdmin: false,
  isLifetimeMember: false,
};
const cookieRequest = { credentials: 'include' as RequestCredentials };
const paletteOptions = ['#FF6B00', '#7C5CFF', '#F3B84B', '#55B58B', '#E77386'];
type SocialPlatform = NonNullable<UserProfileUpdate['platforms']>[number];
type SocialConnectionPlatform = SocialAccountSummary['platform'];
const PLATFORM_OPTIONS: { id: SocialPlatform; label: string; Icon: IconType }[] = [
  { id: 'instagram', label: 'Instagram', Icon: FaInstagram },
  { id: 'facebook', label: 'Facebook', Icon: FaFacebookF },
  { id: 'tiktok', label: 'TikTok', Icon: FaTiktok },
  { id: 'linkedin', label: 'LinkedIn', Icon: FaLinkedinIn },
  { id: 'x', label: 'X', Icon: FaXTwitter },
];
const CONNECTION_PLATFORM_OPTIONS: { id: SocialConnectionPlatform; label: string; Icon: IconType }[] = [
  ...PLATFORM_OPTIONS,
  { id: 'youtube', label: 'YouTube', Icon: FaYoutube },
  { id: 'threads', label: 'Threads', Icon: FaThreads },
  { id: 'pinterest', label: 'Pinterest', Icon: FaPinterestP },
];
function isPostPublishingPlatform(platform: SocialConnectionPlatform): platform is SocialPlatform {
  return PLATFORM_OPTIONS.some((option) => option.id === platform);
}

function PlatformIcon({ platform, size = 14 }: { platform: string; size?: number }) {
  const canonicalPlatform = platform === 'twitter' ? 'x' : platform;
  const option = CONNECTION_PLATFORM_OPTIONS.find((item) => item.id === canonicalPlatform);
  if (!option) return null;
  return <option.Icon aria-label={option.label} size={size} />;
}

function PlatformBadges({ platforms, size = 14 }: { platforms: string[]; size?: number }) {
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, verticalAlign: 'middle' }}>
    {platforms.map((platform) => {
      const option = CONNECTION_PLATFORM_OPTIONS.find((item) => item.id === platform);
      return option ? <span key={platform} title={option.label} aria-label={option.label} style={{ display: 'inline-flex', color: '#d8d5dd' }}><PlatformIcon platform={platform} size={size} /></span> : null;
    })}
  </span>;
}

const RESULT_METRICS = [
  { key: 'reach', label: 'Reach' },
  { key: 'views', label: 'Views' },
  { key: 'likes', label: 'Likes' },
  { key: 'comments', label: 'Comments' },
] as const;

function PlatformPicker({ selected, onToggle }: { selected: SocialPlatform[]; onToggle: (platform: SocialPlatform) => void }) {
  return <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
    {PLATFORM_OPTIONS.map(({ id, label, Icon }) => <label key={id} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, border: '1px solid #34323a', borderRadius: 9, padding: '8px 10px', background: '#1E1E24', color: '#e8e6eb', cursor: 'pointer', fontSize: 11 }}>
      <input type="checkbox" checked={selected.includes(id)} onChange={() => onToggle(id)} aria-label={label} style={{ accentColor: '#FF6B00' }} />
      <Icon size={14} aria-hidden="true" />
      {label}
    </label>)}
  </div>;
}

function accountCanPublish(account: SocialAccountSummary) {
  return account.status === 'connected' &&
    account.missingScopes.length === 0 &&
    (!account.expiresAt || new Date(account.expiresAt).getTime() > Date.now());
}

function AccountPicker({
  accounts,
  selected,
  platforms,
  onToggle,
}: {
  accounts: SocialAccountSummary[];
  selected: string[];
  platforms?: SocialPlatform[];
  onToggle: (id: string) => void;
}) {
  const visibleAccounts = accounts.filter((account) =>
    !platforms || (isPostPublishingPlatform(account.platform) && platforms.includes(account.platform)) ||
      (platforms.includes('x') && account.platform === 'twitter'),
  );
  if (!visibleAccounts.length) {
    return <p className="setting-help" style={{ margin: 0 }}>No social accounts are connected{platforms?.length ? ' for the selected platforms' : ''}. Connect an account in Settings.</p>;
  }
  return <div style={{ display: 'grid', gap: 7 }}>
    {visibleAccounts.map((account) => {
      const canPublish = accountCanPublish(account);
      const publishingPlatform = account.platform === 'twitter' ? 'x' : account.platform;
      const platform = PLATFORM_OPTIONS.find((item) => item.id === publishingPlatform);
      return <label key={account.id} style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid #34323a', borderRadius: 9, padding: '8px 10px', background: '#1E1E24', color: '#e8e6eb', cursor: 'pointer', fontSize: 11 }}>
        <input type="checkbox" checked={selected.includes(account.id)} disabled={!canPublish && !selected.includes(account.id)} onChange={() => onToggle(account.id)} aria-label={`${platform?.label || account.platform}: ${account.accountName}`} style={{ accentColor: '#FF6B00' }} />
        <PlatformIcon platform={account.platform} size={14} />
        <span>{account.accountName}</span>
        <span className="setting-help" style={{ margin: '0 0 0 auto' }}>{canPublish ? platform?.label || account.platform : 'Needs attention'}</span>
      </label>;
    })}
  </div>;
}

function getInitialAccountIds(
  postAccountIds: string[] | null,
  platforms: SocialPlatform[],
  accounts: SocialAccountSummary[],
  defaultAccountIds: string[],
) {
  const availableIds = accounts
    .filter((account) => accountCanPublish(account) && isPostPublishingPlatform(account.platform) && platforms.includes(account.platform))
    .map((account) => account.id);
  if (postAccountIds !== null) {
    return availableIds.filter((id) => postAccountIds.includes(id));
  }
  if (defaultAccountIds.length > 0) {
    return availableIds.filter((id) => defaultAccountIds.includes(id));
  }
  return availableIds;
}

function LinkifiedText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return <>{parts.map((part, index) => {
    const match = part.match(/^(https?:\/\/[^\s]*?)([.,!?)]*)$/);
    if (!match) return part;
    return <span key={`${index}-${part}`}><a href={match[1]} target="_blank" rel="noopener noreferrer">{match[1]}</a>{match[2]}</span>;
  })}</>;
}

function WhatsAppButton({ href }: { href: string | null }) {
  if (!href) return null;
  return <a className="btn btn-secondary" href={href} target="_blank" rel="noopener noreferrer" aria-label="Chat on WhatsApp" data-testid="button-whatsapp-cta" style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: '#25D366', color: '#0F0F0F', borderColor: '#25D366' }}><MessageCircle size={14} /> Chat on WhatsApp</a>;
}

function whatsappCaptionUrl(href: string | null, caption: string) {
  if (!href || !caption.trim()) return href;
  try {
    const url = new URL(href);
    if (url.protocol !== 'https:' || url.hostname !== 'wa.me') return href;
    const existing = url.searchParams.get('text') || '';
    const marker = 'Post caption:\n';
    const prefix = existing.includes(marker) ? existing.slice(0, existing.indexOf(marker) + marker.length) : "Hello! I'm interested in this post:\n";
    url.searchParams.set('text', `${prefix}${caption.trim()}`);
    return url.toString();
  } catch {
    return href;
  }
}

function formatBytes(bytes: number | null) {
  if (!bytes || bytes < 0) return '';
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function normalizeWhatsAppNumber(number: string | null | undefined) {
  if (!number) return null;
  let value = number.trim().replace(/[^\d+]/g, '');
  if (value.startsWith('+256')) value = value.slice(1);
  else if (value.startsWith('0')) value = `256${value.slice(1)}`;
  else if (value.startsWith('+')) value = value.slice(1);
  return /^\d{8,15}$/.test(value) ? value : null;
}

function errorMessage(error: unknown, fallback: string) {
  if (error && typeof error === 'object') {
    const item = error as { message?: string; status?: number; data?: { message?: string; error?: string } };
    return item.data?.message || item.data?.error || item.message || fallback;
  }
  return fallback;
}

function isFailureMessage(message: string) {
  return /failed|could not|missing|not configured|setup needed|expired|rejected|permission|error/i.test(message);
}
function Brand() {
  return <span className="brand"><img className="system-logo" src={fullLogo} alt="Auto Content Studio — Create. Post. Sell." /></span>;
}

function useWorkspaceTheme() {
  const [theme, setThemeState] = useState<'light' | 'dark'>(() => {
    try { return window.localStorage.getItem('theme') === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
  });
  useEffect(() => {
    const apply = (value: 'light' | 'dark') => {
      document.documentElement.classList.toggle('dark', value === 'dark');
      try { window.localStorage.setItem('theme', value); } catch { /* Theme still applies for this session. */ }
    };
    const onThemeChange = (event: Event) => {
      const value = (event as CustomEvent<'light' | 'dark'>).detail;
      setThemeState(value);
      apply(value);
    };
    const onStorageChange = (event: StorageEvent) => {
      if (event.key !== 'theme') return;
      const value = event.newValue === 'dark' ? 'dark' : 'light';
      setThemeState(value);
      apply(value);
    };
    apply(theme);
    window.addEventListener('acs:theme-change', onThemeChange);
    window.addEventListener('storage', onStorageChange);
    return () => {
      window.removeEventListener('acs:theme-change', onThemeChange);
      window.removeEventListener('storage', onStorageChange);
    };
  }, [theme]);
  const setTheme = (value: 'light' | 'dark') => {
    setThemeState(value);
    document.documentElement.classList.toggle('dark', value === 'dark');
    try { window.localStorage.setItem('theme', value); } catch { /* Theme still applies for this session. */ }
    window.dispatchEvent(new CustomEvent('acs:theme-change', { detail: value }));
  };
  return { theme, setTheme };
}

function ThemeControl({ className = '' }: { className?: string }) {
  const { theme, setTheme } = useWorkspaceTheme();
  return <button
    type="button"
    className={`theme-toggle ${className}`.trim()}
    aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
    title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
    onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
    data-testid="button-global-theme-toggle"
  >{theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}</button>;
}

function Landing() {
  const health = useHealthCheck({ query: { queryKey: getHealthCheckQueryKey(), staleTime: 60000 }, request: cookieRequest });
  return (
    <main className="app-shell">
      <header className="topbar">
        <Link href="/welcome" aria-label="Auto Content Studio home"><Brand /></Link>
        <nav className="navlinks" aria-label="Main navigation">
          <a href="#how-it-works">How it works</a><a href="#for-businesses">For your business</a><a href="#care">Our approach</a>
        </nav>
        <div className="nav-actions"><ThemeControl className="landing-theme-toggle" /><Link href="/login" className="text-link">Log in</Link><Link href="/signup" className="btn btn-primary">Get started <ArrowRight size={14} /></Link></div>
      </header>
      <section className="hero">
        <div>
          <span className="eyebrow"><i className="eyebrow-dot" /> Your content, with a little more consistency</span>
          <h1>Show up online.<br /><span>Stay you.</span></h1>
          <p className="hero-copy">Good business deserves to be seen. Auto Content Studio helps Kampala's small businesses share their story regularly, without turning posting into another full-time job.</p>
          <div className="hero-buttons"><Link href="/signup" className="btn btn-primary">Let’s get started <ArrowRight size={15} /></Link><a className="btn btn-secondary" href="#how-it-works">See how it works <ArrowDownRight size={15} /></a></div>
          <div className="hero-note"><span className="mini-avatars"><i>J</i><i>A</i><i>M</i></span><span>Made for the people behind local business.</span></div>
        </div>
        <div className="hero-art" aria-label="Example of a prepared business social post">
          <div className="art-orbit" />
          <div className="preview-card">
            <div className="preview-head"><div className="preview-brand"><span className="preview-logo">B</span>Your business</div><span className="social-mark">INSTAGRAM POST</span></div>
            <div className="post-image" />
            <p className="preview-caption">A little something good is on the menu today.</p>
            <div className="preview-meta"><span>Prepared for your review</span><span className="preview-status"><CheckCircle2 size={12} /> Ready</span></div>
          </div>
          <div className="float-note"><strong><span className="ai">AI assist</span> <Sparkles size={11} /></strong><span>In your brand’s voice</span></div>
          <div className="float-check"><b><Check size={12} /></b>You’re always in control</div>
        </div>
      </section>
      <section id="how-it-works" className="section how-section">
        <div className="section-inner">
          <span className="eyebrow"><i className="eyebrow-dot" /> Simple by design</span>
          <h2 className="section-title">A steady rhythm, without<br />the daily scramble.</h2>
          <p className="section-intro">You know your business best. We help turn the things you already do into stories worth sharing.</p>
          <div className="steps">
            <article className="step"><span className="step-number">01 / TELL US</span><h3>Start with your business</h3><p>Share what you do, where you are, and how customers reach you. We’ll keep your details close.</p></article>
            <article className="step"><span className="step-number">02 / SHAPE IT</span><h3>Find your words</h3><p>Get a helping hand with ideas and captions that sound like your business, not a template.</p></article>
            <article className="step"><span className="step-number">03 / SHOW UP</span><h3>Review, then share</h3><p>See what’s ready and what needs your eye. Nothing goes out without your say-so.</p></article>
          </div>
        </div>
      </section>
      <section id="for-businesses" className="section">
        <div className="section-inner">
          <span className="eyebrow"><i className="eyebrow-dot" /> A better kind of support</span>
          <div className="promise-grid">
            <article className="promise-lead"><Sparkles className="spark" size={20} /><h3>Good ideas.<br />Still your voice.</h3><p>Think of Auto Content Studio as a thoughtful partner at your side—not a machine taking the reins.</p></article>
            <article className="promise-card"><MessageCircle size={18} /><h3>Built around real life</h3><p>Keep business moving while your online presence stays warm and active.</p></article>
            <article className="promise-card"><ShieldCheck size={18} /><h3>You have the final word</h3><p>Review what’s prepared. Change it, save it, or leave it for another day.</p></article>
            <article className="promise-card"><MapPin size={18} /><h3>Close to home</h3><p>Made with Kampala businesses in mind and ready to support teams across Africa.</p></article>
            <article className="promise-card"><Palette size={18} /><h3>Feels like your brand</h3><p>Your business details and colours help keep every idea recognisably yours.</p></article>
          </div>
        </div>
      </section>
      <section id="care" className="bottom-cta"><h2>Your business has a story.<br />Let’s help it travel.</h2><p>Start small. Find a rhythm that feels right for you.</p><Link href="/signup" className="btn btn-primary">Create your account <ArrowRight size={15} /></Link></section>
      <footer className="footer"><Link href="/welcome"><Brand /></Link><span>Made with care for the people building something of their own.</span><span>Powered by ELITECH TECHNOLOGIES</span><span>{health.isError ? 'Service status unavailable' : health.isLoading ? 'Checking service…' : 'Here when you need us'}</span></footer>
    </main>
  );
}

function AuthPage({ mode }: { mode: 'signup' | 'login' }) {
  const [, setLocation] = useLocation();
  const session = useAuthSession();
  const [rememberMe, setRememberMe] = useState(false);
  const [formError, setFormError] = useState('');
  const [googlePending, setGooglePending] = useState(false);
  const loginMode = mode === 'login';
  const nextPath = '/dashboard';
  const authErrorCode = new URLSearchParams(window.location.search).get('authError');
  const authError = authErrorCode === 'google_not_configured'
    ? 'Google sign-in is not enabled in Supabase yet. You can use email and password for now.'
    : authErrorCode === 'auth_unavailable'
      ? 'Sign-in is temporarily unavailable. Please try again.'
      : authErrorCode === 'google_failed'
        ? 'Google sign-in could not be completed. Please try again.'
        : '';

  useEffect(() => {
    if (session.data?.user) setLocation(nextPath);
  }, [session.data, nextPath, setLocation]);

  const onGoogleSignIn = async () => {
    setFormError('');
    setGooglePending(true);
    try {
      setRememberMePreference(loginMode && rememberMe);
      const { error } = await requireSupabase().auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/auth/google/callback` },
      });
      if (error) throw error;
    } catch (error) {
      setFormError(errorMessage(error, 'Google sign-in could not be started.'));
      setGooglePending(false);
    }
  };

  return (
    <main className="auth-wrap">
      <header className="auth-topbar">
        <Link href="/" aria-label="Auto Content Studio home"><Brand /></Link>
        <ThemeControl className="auth-theme-toggle" />
      </header>
      <section className="auth-main">
        <div className="auth-content-stack">
          <div id={loginMode ? 'login' : undefined} className="auth-panel">
          {authError && <div className="form-error" role="alert">{authError}</div>}
          {formError && <div className="form-error" role="alert" data-testid="status-auth-error">{formError}</div>}
          <EmailPasswordForm mode={mode} rememberMe={rememberMe} onRememberMeChange={setRememberMe} />
          {loginMode && <label className="remember-me-option auth-remember-me"><input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} data-testid="checkbox-remember-me" /><span>Remember me for 7 days</span></label>}
          <div className="auth-divider"><span>or use another method</span></div>
          <button className="btn btn-google btn-wide" type="button" onClick={onGoogleSignIn} disabled={googlePending} data-testid="button-google-signin"><FcGoogle size={19} /> {googlePending ? 'Connecting to Google…' : 'Continue with Google'}</button>
          <div className="auth-switch">{loginMode ? 'New to Auto Content Studio? ' : 'Already have an account? '}<Link className="text-link" href={loginMode ? '/signup' : '/login'}>{loginMode ? 'Create an account' : 'Log in'}</Link></div>
          <p className="auth-note">By continuing, you agree to use Auto Content Studio respectfully and keep your account details secure.</p>
          </div>
        </div>
      </section>
    </main>
  );
}

function LoadingScreen() {
  return <main className="page-loader" aria-label="Loading your workspace"><div className="load-card"><div className="skeleton load-bar" /><div className="skeleton load-hero" /><div className="skeleton load-row" /></div></main>;
}

function AuthRequired() {
  const [, setLocation] = useLocation();
  useEffect(() => { setLocation('/login'); }, [setLocation]);
  return <LoadingScreen />;
}

function DevModeRedirect() {
  const [, setLocation] = useLocation();
  useEffect(() => { setLocation('/dashboard'); }, [setLocation]);
  return <LoadingScreen />;
}

function RootRedirect() {
  if (DEV_AUTH_BYPASS) return <DevModeRedirect />;
  return <LandingRoute />;
}

function DashboardRoute() {
  return DEV_AUTH_BYPASS
    ? <Workspace><DevDashboardHome /></Workspace>
    : <Workspace><DashboardWelcome /><HomeVoiceCommandCard /><Phase2Dashboard /></Workspace>;
}

function FlowWorkspacePage() {
  const session = useAuthSession();
  const sandboxWithoutAccount = DEV_AUTH_BYPASS && !session.data?.user;
  return <Workspace>
    {DEV_AUTH_BYPASS && import.meta.env.DEV && <DevAutoPlanPanel />}
    <LocalFlowPromptTool />
    {sandboxWithoutAccount
      ? <p className="setting-help">Saved prompt history is available to signed-in accounts. The local prompt builder above works without an API or account.</p>
      : <FlowPromptsPage />}
  </Workspace>;
}

function AppNavigation({ profile }: { profile?: { businessName?: string | null; phone?: string | null; email?: string | null; isAdmin?: boolean; isLifetimeMember?: boolean } }) {
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const [logoutError, setLogoutError] = useState('');
  const [logoutPending, setLogoutPending] = useState(false);
  const [workspaceId, setWorkspaceId] = useState(() => getAdminWorkspaceId());
  const [mobileProfileOpen, setMobileProfileOpen] = useState(false);
  const session = useAuthSession();
  const billing = useGetBillingSummary({ query: { queryKey: getGetBillingSummaryQueryKey(), enabled: !!session.data?.user, retry: false }, request: cookieRequest });
  const billingPlanLabel = billing.data?.subscription.lifetimeAccess
    ? 'Lifetime access'
    : billing.data?.subscription.plan
      ? `${billing.data.subscription.plan.toLowerCase()} plan`
      : 'Plan details in Billing';
  useEffect(() => {
    const syncWorkspaceScope = () => setWorkspaceId(getAdminWorkspaceId());
    window.addEventListener('acs:admin-workspace-changed', syncWorkspaceScope);
    return () => window.removeEventListener('acs:admin-workspace-changed', syncWorkspaceScope);
  }, []);
  useEffect(() => {
    const requestSignOut = () => { void signOut(); };
    window.addEventListener('acs:sign-out-requested', requestSignOut);
    return () => window.removeEventListener('acs:sign-out-requested', requestSignOut);
  });
  const initial = profile?.businessName?.trim().slice(0, 1).toUpperCase() || 'M';
  const exitClientWorkspace = () => {
    setAdminWorkspaceId(null);
    setWorkspaceId(null);
    queryClient.clear();
    setLocation('/dashboard');
  };
  const requestClientAction = (name: 'acs:add-client-requested' | 'acs:generate-week-requested') => {
    window.dispatchEvent(new Event(name));
  };
  const openSupport = () => document.querySelector<HTMLButtonElement>('.support-launcher')?.click();
  const signOut = async () => {
    setLogoutError('');
    setLogoutPending(true);
    let signOutFailure: unknown = null;
    try {
      const { error } = await requireSupabase().auth.signOut();
      if (error) signOutFailure = error;
    } catch (error) {
      signOutFailure = error;
    } finally {
      try {
        await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      } catch {
        // The browser may be offline; client auth and local storage are still cleared.
      }
      for (const cookie of document.cookie.split(';')) {
        const name = cookie.split('=', 1)[0]?.trim();
        if (!name) continue;
        document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax${window.location.protocol === 'https:' ? '; Secure' : ''}`;
      }
      clearBrowserSessionStorage();
      document.documentElement.classList.remove('dark');
      setAdminWorkspaceId(null);
      setWorkspaceId(null);
      queryClient.clear();
      setLogoutPending(false);
      setLocation('/login');
      if (signOutFailure) console.warn('Sign-out completed locally; remote revocation may need retry.', signOutFailure);
    }
  };
  return <>
    <aside className="side-nav">
      <Link className="sidebar-system-logo" href="/dashboard"><Brand /></Link>
      <Phase2NavigationLinks isAdmin={profile?.isAdmin} />
      <section className="sidebar-quick-actions" aria-label="Workspace quick actions">
        <span className="nav-section-label">Quick actions</span>
        <Link className="sidebar-action sidebar-action-primary" href="/create" data-testid="sidebar-action-create"><Plus size={15} /> Create post</Link>
        <button className="sidebar-action sidebar-action-accent" type="button" onClick={() => requestClientAction('acs:generate-week-requested')} data-testid="sidebar-action-generate-week"><Sparkles size={15} /> Generate 7 posts</button>
        {profile?.isAdmin && <button className="sidebar-action" type="button" onClick={() => requestClientAction('acs:add-client-requested')} data-testid="sidebar-action-add-client"><Plus size={15} /> Add client</button>}
        <Link className="sidebar-action" href="/integrations" data-testid="sidebar-action-social-accounts"><Store size={15} /> Social accounts</Link>
        {profile?.isAdmin && <Link className="sidebar-action" href="/dashboard#workspace-activity" data-testid="sidebar-action-workspace-activity"><Activity size={15} /> Workspace activity</Link>}
        <button className="sidebar-action" type="button" onClick={openSupport} data-testid="sidebar-action-support"><CircleHelp size={15} /> Support</button>
      </section>
      <div className="nav-bottom">
        <div className="nav-section-label">Account</div>
        <Link className="side-link profile-entry" href="/settings"><span className="profile-avatar">{initial}</span><span className="profile-copy"><strong>{profile?.businessName || 'Your business'}</strong><small>{profile?.email || profile?.phone || 'Business profile'}</small></span></Link>
        <button aria-label="Log out" title={logoutError || 'Log out'} className="signout sidebar-signout" onClick={signOut} disabled={logoutPending} data-testid="button-logout"><LogOut size={14} />{logoutPending ? 'Signing out…' : logoutError || 'Log out'}</button>
      </div>
    </aside>
    <MobileWorkspaceBar initial={initial} profile={profile} planLabel={billingPlanLabel} onSignOut={signOut} logoutPending={logoutPending} profileOpen={mobileProfileOpen} setProfileOpen={setMobileProfileOpen} />
    <WorkspaceTopbar profile={profile} planLabel={billingPlanLabel} workspaceId={workspaceId} exitClientWorkspace={exitClientWorkspace} initial={initial} onSignOut={signOut} logoutPending={logoutPending} onOpenMobileProfile={() => setMobileProfileOpen(true)} mobileProfileOpen={mobileProfileOpen} />
  </>;
}

function WorkspaceTopbar({ profile, planLabel, workspaceId, exitClientWorkspace, initial, onSignOut, logoutPending, onOpenMobileProfile, mobileProfileOpen }: {
  profile?: { businessName?: string | null; phone?: string | null; email?: string | null; isAdmin?: boolean; isLifetimeMember?: boolean };
  planLabel: string;
  workspaceId: string | null;
  exitClientWorkspace: () => void;
  initial: string;
  onSignOut: () => void;
  logoutPending: boolean;
  onOpenMobileProfile: () => void;
  mobileProfileOpen: boolean;
}) {
  const [, setLocation] = useLocation();
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const { theme, setTheme } = useWorkspaceTheme();
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const session = useAuthSession();
  const dashboard = useGetDashboardContent(undefined, { query: { queryKey: getGetDashboardContentQueryKey(), enabled: !!session.data?.user, retry: false, refetchInterval: 60000 }, request: cookieRequest });
  const mediaParams = workspaceId ? { clientId: workspaceId } : undefined;
  const searchMedia = useListMediaAssets(mediaParams, { query: { queryKey: getListMediaAssetsQueryKey(mediaParams), enabled: !!session.data?.user && searchOpen && query.trim().length > 1, retry: false }, request: cookieRequest });
  const shortcuts = [
    { label: 'Dashboard', path: '/dashboard' }, { label: 'Calendar', path: '/calendar' },
    { label: 'Posts', path: '/posts' }, { label: 'Queue', path: '/queue' },
    { label: 'Approvals', path: '/approvals' }, { label: 'Analytics', path: '/analytics' },
    { label: 'Studio', path: '/create' }, { label: 'Video Studio', path: '/video-studio' },
    { label: 'Billing', path: '/billing' },
    { label: 'Integrations', path: '/integrations' }, { label: 'Campaigns', path: '/campaigns' },
    { label: 'Media Library', path: '/media' }, { label: 'Settings', path: '/settings' },
  ];
  const results = shortcuts.filter((item) => item.label.toLowerCase().includes(query.trim().toLowerCase()));
  const normalizedQuery = query.trim().toLowerCase();
  const contentResults = normalizedQuery.length > 1 ? [
    ...(dashboard.data?.posts || [])
      .filter((post) => (post.caption ?? '').toLowerCase().includes(normalizedQuery))
      .slice(0, 4)
      .map((post) => ({ label: `Post · ${(post.caption ?? '').replace(/\s+/g, ' ').slice(0, 58)}`, path: '/posts' })),
    ...(searchMedia.data || [])
      .filter((asset) => asset.mediaUrl.toLowerCase().includes(normalizedQuery) || asset.mediaType.toLowerCase().includes(normalizedQuery))
      .slice(0, 4)
      .map((asset) => ({ label: `${asset.mediaType === 'video' ? 'Video' : 'Image'} · ${new Date(asset.createdAt).toLocaleDateString('en-GB')}`, path: '/media' })),
  ] : [];
  const searchResults = [...results, ...contentResults];
  const notifications = (dashboard.data?.posts || []).filter((post) => post.status === 'SCHEDULED' || post.status === 'FAILED');
  const closeMenus = () => { setProfileOpen(false); setNotificationsOpen(false); };
  const navigateFirst = () => {
    if (!searchResults[0]) return;
    setLocation(searchResults[0].path);
    setQuery('');
    setSearchOpen(false);
  };
  return <header className="workspace-topbar">
    <Link href="/dashboard" className="topbar-brand" aria-label="Auto Content Studio dashboard"><Brand /></Link>
    <div className="topbar-workspace">
      {workspaceId ? <div className="admin-scope-indicator topbar-admin-scope"><span>CLIENT WORKSPACE</span><strong>{profile?.businessName || 'Client workspace'}</strong><button type="button" onClick={exitClientWorkspace}>Exit client view</button></div> : DEV_AUTH_BYPASS && profile?.email === DEV_PREVIEW_PROFILE.email ? <span className="dev-business-label">My Business</span> : <ClientSwitcher isAdmin={profile?.isAdmin} />}
    </div>
    <div className="topbar-search-wrap">
      <label className="topbar-search" htmlFor="quick-navigation-search"><Search size={16} /><input id="quick-navigation-search" type="search" value={query} placeholder="Search pages…" aria-label="Quick navigation search" onFocus={() => setSearchOpen(true)} onChange={(event) => { setQuery(event.target.value); setSearchOpen(true); }} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); navigateFirst(); } if (event.key === 'Escape') setSearchOpen(false); }} /><kbd>↵</kbd></label>
      {searchOpen && <><button className="search-dismiss" aria-label="Close search suggestions" onClick={() => setSearchOpen(false)} tabIndex={-1} /><div className="quick-search-results" role="listbox">{searchResults.length ? searchResults.slice(0, 8).map((item, index) => <Link key={`${item.path}-${index}`} href={item.path} role="option" onClick={() => { setSearchOpen(false); setQuery(''); }}>{item.label}<span>Open</span></Link>) : <span className="quick-search-empty">{dashboard.isLoading || searchMedia.isLoading ? 'Searching your content…' : 'No matching pages or content'}</span>}</div></>}
    </div>
    <div className="topbar-popover-wrap notification-wrap">
      <button type="button" className="icon-topbar-button" aria-label="Notifications" aria-expanded={notificationsOpen} onClick={() => { setNotificationsOpen((open) => !open); setProfileOpen(false); }} data-testid="button-notifications"><Bell size={17} />{notifications.length > 0 && <i className="notification-count">{notifications.length > 9 ? '9+' : notifications.length}</i>}</button>
      {notificationsOpen && <section className="topbar-popover notifications-popover" aria-label="Notifications" data-testid="popover-notifications"><div className="popover-heading"><strong>Post notifications</strong><button type="button" aria-label="Close notifications" onClick={() => setNotificationsOpen(false)}><X size={15} /></button></div>{dashboard.isLoading ? <div className="popover-empty">Loading your post activity…</div> : dashboard.isError ? <div className="popover-empty">Notifications are unavailable right now.</div> : notifications.length ? notifications.slice(0, 8).map((post) => <Link key={post.id} href={post.status === 'FAILED' ? '/posts' : '/queue'} className={`notification-row ${post.status.toLowerCase()}`} onClick={() => setNotificationsOpen(false)}><span className="notification-mark">{post.status === 'FAILED' ? <AlertTriangle size={14} /> : <CalendarDays size={14} />}</span><span><strong>{post.status === 'FAILED' ? 'Publishing needs attention' : 'Post scheduled'}</strong><small>{post.title}</small></span><ChevronRight size={13} /></Link>) : <div className="popover-empty">No scheduled or failed posts to check.</div>}<Link className="popover-footer-link" href="/posts" onClick={() => setNotificationsOpen(false)}>View all posts <ArrowRight size={13} /></Link></section>}
    </div>
    <button type="button" className="theme-toggle" aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`} title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`} onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} data-testid="button-theme-toggle">{theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}</button>
    <div className="topbar-popover-wrap account-wrap">
      <button type="button" className="topbar-profile" aria-label="Open profile menu" aria-expanded={window.matchMedia('(max-width: 900px)').matches ? mobileProfileOpen : profileOpen} onClick={() => {
        setNotificationsOpen(false);
        if (window.matchMedia('(max-width: 900px)').matches) {
          setProfileOpen(false);
          onOpenMobileProfile();
          return;
        }
        setProfileOpen((open) => !open);
      }} data-testid="button-profile-menu"><span className="profile-avatar">{initial}</span><span className="topbar-profile-copy"><strong>{profile?.businessName || 'Your business'}</strong><small>{profile?.isAdmin ? 'Administrator' : 'Workspace account'}</small></span><ChevronDown size={13} /></button>
      {profileOpen && <section className="topbar-popover profile-popover" aria-label="Profile menu" data-testid="popover-profile"><div className="profile-menu-identity"><span className="profile-avatar">{initial}</span><div><strong>{profile?.businessName || 'Your business'}</strong><small>{profile?.email || profile?.phone || 'Account details unavailable'}</small><em>{planLabel}</em></div></div><div className="profile-menu-grid">{([
        ['Business Profile', '/settings', Store], ['Account Settings', '/settings', Settings2], ['Billing', '/billing', CreditCard], ['Connected Accounts', '/integrations', Unlink], ['Support', '/agent', CircleHelp],
      ] as [string, string, LucideIcon][]).map(([label, path, Icon]) => <Link key={label} href={path} onClick={(event) => { if (label === 'Support') { event.preventDefault(); document.querySelector<HTMLButtonElement>('.support-launcher')?.click(); } closeMenus(); }} data-testid={`profile-link-${label.toLowerCase().replaceAll(' ', '-')}`}><Icon size={15} /><span>{label}</span></Link>)}<button type="button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} data-testid="profile-theme-toggle">{theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}<span>Theme · {theme}</span></button><button type="button" className="profile-menu-card-link" onClick={() => { closeMenus(); document.querySelector<HTMLButtonElement>('.icon-topbar-button')?.click(); }} data-testid="profile-link-notifications"><Bell size={15} /><span>Notifications</span></button>{profile?.isAdmin && <button type="button" onClick={() => { closeMenus(); window.dispatchEvent(new Event('acs:add-client-requested')); }} data-testid="profile-add-client"><Plus size={15} /><span>Add Client</span></button>}</div><button type="button" className="profile-signout" onClick={onSignOut} disabled={logoutPending} data-testid="profile-sign-out"><LogOut size={15} />{logoutPending ? 'Signing out…' : 'Sign Out'}</button></section>}
    </div>
  </header>;
}

function MobileWorkspaceBar({ initial, profile, planLabel, onSignOut, logoutPending, profileOpen, setProfileOpen }: {
  initial: string;
  profile?: { businessName?: string | null; phone?: string | null; email?: string | null; isAdmin?: boolean; isLifetimeMember?: boolean };
  planLabel: string;
  onSignOut: () => void;
  logoutPending: boolean;
  profileOpen: boolean;
  setProfileOpen: (open: boolean) => void;
}) {
  const [location] = useLocation();
  const [, setLocation] = useLocation();
  const [createOpen, setCreateOpen] = useState(false);
  const [installEvent, setInstallEvent] = useState<(Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }) | null>(null);
  const { theme, setTheme } = useWorkspaceTheme();
  useEffect(() => {
    if (!profileOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setProfileOpen(false);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [profileOpen]);
  useEffect(() => {
    setCreateOpen(false);
    setProfileOpen(false);
  }, [location, setProfileOpen]);
  useEffect(() => {
    const onInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> });
    };
    const onInstalled = () => setInstallEvent(null);
    window.addEventListener('beforeinstallprompt', onInstallPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onInstallPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);
  const installApp = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    await installEvent.userChoice;
    setInstallEvent(null);
  };
  const profileLinks = [
    ['Business Profile', '/settings', Store],
    ['Account Settings', '/settings', Settings2],
    ['Billing', '/billing', CreditCard],
    ['Connected Accounts', '/integrations', Unlink],
     ['Support', '/agent', CircleHelp],
    ['Notifications', '/settings', Bell],
    ...(profile?.isAdmin ? [['Add Client', '/dashboard', Plus]] : []),
  ] as [string, string, LucideIcon][];
  const moreGroups = [
    { title: 'CREATE', links: [['Calendar', '/calendar', CalendarDays], ['Campaigns', '/campaigns', Megaphone]] },
    { title: 'GROW', links: [['Analytics', '/analytics', BarChart3], ['Media Library', '/media', ImagePlus], ['Shop', '/shop', Store], ['Leaderboard', '/leaderboard', BarChart3]] },
    { title: 'SYSTEM', links: [['Settings', '/settings', Settings2], ['Profile', '/settings', Users], ['Help', '/agent', CircleHelp]] },
  ] as { title: string; links: [string, string, LucideIcon][] }[];
  const openCreateRoute = (path: string) => {
    setCreateOpen(false);
    setLocation(path);
  };
  return <>
    <nav className="mobile-bottom-bar" aria-label="Primary mobile navigation" data-testid="mobile-bottom-bar">
      <Link href="/dashboard" className={`mobile-bar-link${location === '/dashboard' ? ' active' : ''}`} aria-current={location === '/dashboard' ? 'page' : undefined} data-testid="mobile-nav-home"><LayoutDashboard size={18} /><span>Home</span></Link>
      <Link href="/editor" className={`mobile-bar-link${location === '/editor' ? ' active' : ''}`} aria-current={location === '/editor' ? 'page' : undefined} data-testid="mobile-nav-editor"><Video size={22} /><span>Editor</span></Link>
      <button type="button" className={`mobile-bar-link mobile-generate${createOpen ? ' active' : ''}`} onClick={() => { setProfileOpen(false); setCreateOpen(true); }} aria-expanded={createOpen} data-testid="mobile-nav-create"><Plus size={22} /><span>Create +</span></button>
      <Link href="/orders" className={`mobile-bar-link${location === '/orders' ? ' active' : ''}`} aria-current={location === '/orders' ? 'page' : undefined} data-testid="mobile-nav-orders"><FileText size={22} /><span>Orders</span></Link>
      <button type="button" className={`mobile-bar-link${profileOpen ? ' active' : ''}`} onClick={() => setProfileOpen(true)} aria-expanded={profileOpen} aria-label="Open more menu" data-testid="mobile-nav-more"><MoreHorizontal size={22} /><span>More</span></button>
    </nav>
    {createOpen && <div className="mobile-sheet-backdrop" onClick={() => setCreateOpen(false)}>
      <section className="mobile-profile-sheet mobile-create-sheet" role="dialog" aria-modal="true" aria-labelledby="mobile-create-title" onClick={(event) => event.stopPropagation()} data-testid="mobile-create-sheet">
        <div className="sheet-handle" /><div className="sheet-title-row"><div><span className="sheet-kicker">START SOMETHING</span><h2 id="mobile-create-title">Create</h2></div><button type="button" autoFocus aria-label="Close create menu" onClick={() => setCreateOpen(false)}><X size={18} /></button></div>
        <nav className="mobile-create-actions" aria-label="Create actions">
          <button type="button" onClick={() => openCreateRoute('/editor')}><Video size={18} /><span><strong>New Video</strong><small>Open the local editor</small></span><ChevronRight size={15} /></button>
          <button type="button" onClick={() => openCreateRoute('/flow')}><Sparkles size={18} /><span><strong>New Idea from Brand Brain</strong><small>Build a seven-day plan from saved brand details</small></span><ChevronRight size={15} /></button>
          <button type="button" onClick={() => openCreateRoute('/orders')}><Store size={18} /><span><strong>New Product / Order</strong><small>Open your sales workspace</small></span><ChevronRight size={15} /></button>
        </nav>
      </section>
    </div>}
    {profileOpen && <div className="mobile-sheet-backdrop" onClick={() => setProfileOpen(false)}>
      <section className="mobile-profile-sheet" role="dialog" aria-modal="true" aria-labelledby="mobile-profile-title" onClick={(event) => event.stopPropagation()} data-testid="mobile-profile-sheet">
        <div className="sheet-handle" /><div className="sheet-title-row"><div><span className="sheet-kicker">YOUR WORKSPACE</span><h2 id="mobile-profile-title">More</h2></div><button type="button" autoFocus aria-label="Close more panel" onClick={() => setProfileOpen(false)} data-testid="close-profile-sheet"><X size={18} /></button></div>
        <div className="profile-menu-identity"><span className="profile-avatar">{initial}</span><div><strong>{profile?.businessName || 'Your business'}</strong><small>{profile?.email || profile?.phone || 'Account details unavailable'}</small><em>{planLabel}</em></div></div>
        <div className="profile-menu-grid">{profileLinks.map(([label, path, Icon]) => <Link key={label} href={path} onClick={(event) => { if (label === 'Support') { event.preventDefault(); document.querySelector<HTMLButtonElement>('.support-launcher')?.click(); } if (label === 'Notifications') { event.preventDefault(); document.querySelector<HTMLButtonElement>('.icon-topbar-button')?.click(); } if (label === 'Add Client') { event.preventDefault(); window.dispatchEvent(new Event('acs:add-client-requested')); } setProfileOpen(false); }} data-testid={`mobile-profile-${label.toLowerCase().replaceAll(' ', '-')}`}><Icon size={17} /><span>{label}</span><ChevronRight size={14} /></Link>)}</div>
        <nav className="mobile-secondary-links" aria-label="All workspace services">
          {moreGroups.map((group) => <section className="mobile-more-group" key={group.title}>
            <span className="mobile-more-heading">{group.title}</span>
            <div>{group.links.map(([label, path, Icon]) => <Link key={`${label}-${path}`} href={path} onClick={(event) => {
              if (label === 'Help') { event.preventDefault(); document.querySelector<HTMLButtonElement>('.support-launcher')?.click(); }
              setProfileOpen(false);
            }} data-testid={`mobile-more-${label.toLowerCase()}`}><Icon size={14} />{label}</Link>)}</div>
          </section>)}
          {profile?.isAdmin && <Link href="/dashboard#workspace-activity" onClick={() => setProfileOpen(false)} data-testid="mobile-service-workspace-activity"><Activity size={14} />Workspace activity</Link>}
          <button type="button" className="mobile-studio-support-link" onClick={() => { setProfileOpen(false); document.querySelector<HTMLButtonElement>('.support-launcher')?.click(); }}><CircleHelp size={14} />Studio Support</button>
        </nav>
        <button type="button" className="sheet-theme-button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')} data-testid="mobile-theme-toggle">{theme === 'light' ? <Moon size={16} /> : <Sun size={16} />} Theme · {theme}</button>
        {installEvent && <button type="button" className="sheet-theme-button" onClick={() => { void installApp(); }} data-testid="button-install-app"><Plus size={16} /> Install Auto Content Studio</button>}
        <button type="button" className="profile-signout" onClick={onSignOut} disabled={logoutPending} data-testid="mobile-profile-sign-out"><LogOut size={15} /> {logoutPending ? 'Signing out…' : 'Sign Out'}</button>
      </section>
    </div>}
  </>;
}

function Workspace({ children }: { children: ReactNode }) {
  const session = useAuthSession();
  const profile = useGetProfile({ query: { queryKey: getGetProfileQueryKey(), enabled: !!session.data?.user, retry: false }, request: cookieRequest });
  if (session.isLoading && !DEV_AUTH_BYPASS) return <LoadingScreen />;
  if (!session.data?.user && !DEV_AUTH_BYPASS) return <AuthRequired />;
  const activeProfile = DEV_AUTH_BYPASS && !session.data?.user
    ? { ...DEV_PREVIEW_PROFILE, businessName: window.localStorage.getItem('acs-dev-workspace-name') || DEV_PREVIEW_PROFILE.businessName }
    : profile.data || session.data?.user;
  const accountEmail = (activeProfile?.email || '').toLowerCase();
  return <div className="app-layout"><AppNavigation profile={activeProfile} /><main className="workspace"><div className="workspace-content">{DEV_AUTH_BYPASS && !session.data?.user && <div className="dev-mode-banner" role="status" data-testid="banner-dev-mode"><strong>DEV MODE — Login Disabled For Testing</strong><span>Isolated local test data only; Supabase and production data still require sign-in.</span></div>}{accountEmail === 'demo@autocontentstudio.site' && <div className="demo-view-only" role="status" data-testid="banner-demo-view-only"><ShieldCheck size={15} /><span><strong>Demo Mode — View Only</strong><small>Changes in this account are for preview and training.</small></span></div>}{children}</div><div className="workspace-brand-credit">Powered by ELITECH TECHNOLOGIES</div></main><Suspense fallback={null}><SupportWidget /></Suspense></div>;
}

function relativeTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Recently';
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? '' : 's'} ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function DashboardContent() {
  const session = useAuthSession();
  const summary = useGetDashboardSummary(undefined, { query: { queryKey: getGetDashboardSummaryQueryKey(), enabled: !!session.data?.user, retry: false }, request: cookieRequest });
  const profile = useGetProfile({ query: { queryKey: getGetProfileQueryKey(), enabled: !!session.data?.user, retry: false }, request: cookieRequest });
  const activity = useGetDashboardActivity({ query: { queryKey: getGetDashboardActivityQueryKey(), enabled: !!session.data?.user && profile.data?.isAdmin === true, retry: false }, request: cookieRequest });
  const content = useGetDashboardContent(undefined, { query: { queryKey: getGetDashboardContentQueryKey(), enabled: !!session.data?.user, retry: false, refetchInterval: 30000 }, request: cookieRequest });
  const plusAccess = useGetPlusAccess({ query: { queryKey: getGetPlusAccessQueryKey(), enabled: !!session.data?.user, retry: false }, request: cookieRequest });
  const [, setLocation] = useLocation();
  const first = profile.data?.businessName?.trim().split(/\s+/)[0];
  const cards: { label: string; number: number | undefined; detail: string; icon: LucideIcon }[] = [
    { label: 'Drafts', number: summary.data?.drafts, detail: 'Ideas in progress', icon: FileText },
    { label: 'Needs your review', number: summary.data?.needsReview, detail: 'Your call comes first', icon: CheckCircle2 },
    { label: 'Scheduled', number: summary.data?.scheduled, detail: 'Ready for a later date', icon: CalendarDays },
    { label: 'Published this month', number: summary.data?.publishedThisMonth, detail: 'Stories shared this month', icon: ArrowUpRight },
  ];
  const loading = summary.isLoading;
  return <Workspace>
    <div className="page-heading"><div><h1>Your workspace</h1><p>A little progress, one post at a time.</p></div><div className="date-stamp"><CalendarDays size={13} />{new Date().toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</div></div>
    {profile.data?.isLifetimeMember && <div className="lifetime-member-badge" data-testid="badge-lifetime-member"><ShieldCheck size={13} /> Lifetime member</div>}
    {plusAccess.data && !plusAccess.data.isPlus && <section className="plus-usage-banner" aria-label="Free plan usage" data-testid="banner-plus-usage">
      <div><strong>Free plan usage</strong><span>{plusAccess.data.postsThisMonth} / 10 posts this month · {plusAccess.data.connectedAccounts} / 3 connected accounts</span></div>
      <div className="plus-usage-meter" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, plusAccess.data.postsThisMonth / 10 * 100))}%` }} /></div>
      <Link href="/ads">Upgrade to PLUS to run ads</Link>
    </section>}
    {summary.isError && <div className="error-state" role="alert"><span>{errorMessage(summary.error, 'We couldn’t load your dashboard summary.')}</span><button onClick={() => summary.refetch()} data-testid="button-retry-summary">Try again</button></div>}
    {profile.isError && <div className="error-state" role="alert" style={{ marginBottom: 14 }}><span>{errorMessage(profile.error, 'We couldn’t load your business profile.')}</span><button onClick={() => profile.refetch()} data-testid="button-retry-dashboard-profile">Try again</button></div>}
    <section className="welcome-panel"><div className="welcome-content"><span className="eyebrow"><i className="eyebrow-dot" /> A good day to show up</span><h2>{first ? `Good to see you, ${first}.` : 'Welcome to your workspace.'}</h2><p>Your business is the story. We’re here to help you share it.</p></div></section>
    <section className="summary-grid" aria-label="Content summary">
      {cards.map(({ label, number, detail, icon: Icon }) => <article className="summary-card" key={label} data-testid={`summary-${label.toLowerCase().replaceAll(' ', '-')}`}><div className="summary-top"><span>{label}</span><span className="summary-icon"><Icon size={14} /></span></div><div className={loading ? 'skeleton' : 'summary-value'} style={loading ? { height: 29, width: 48, marginTop: 15 } : undefined}>{loading ? '' : number ?? '—'}</div><div className="summary-detail">{detail}</div></article>)}
    </section>
    <div className={`dash-columns${profile.data?.isAdmin ? '' : ' client-dash-columns'}`}>
      {profile.data?.isAdmin && <section className="panel"><div className="panel-head"><h2>Recently happening</h2><span>Latest activity</span></div>
        {activity.isLoading ? <div className="activity-list"><div className="skeleton" style={{ height: 48, marginBottom: 10 }} /><div className="skeleton" style={{ height: 48 }} /></div> : activity.isError ? <div className="error-state"><span>{errorMessage(activity.error, 'Activity could not be loaded.')}</span><button onClick={() => activity.refetch()} data-testid="button-retry-activity">Try again</button></div> : (activity.data || []).length ? <ActivityList items={activity.data || []} /> : <div className="empty-state"><div><span className="empty-mark"><Activity size={16} /></span><strong>It’s calm for now.</strong><br />When something happens in your workspace, you’ll see it here.</div></div>}
      </section>}
      <aside className="profile-progress"><div className="progress-head"><h3>Finish setting up your business</h3><span>{profile.data?.businessName && profile.data?.location ? 'Profile ready' : 'A few details'}</span></div><p>A few details help us keep ideas relevant to your business and your customers.</p><div className="progress-track"><span style={profile.data?.businessName && profile.data?.location ? { width: '100%' } : undefined} /></div><button className="btn btn-secondary btn-wide" onClick={() => setLocation('/settings')} data-testid="button-complete-profile">{profile.data?.businessName && profile.data?.location ? 'Review your profile' : 'Finish your profile'} <ChevronRight size={13} /></button></aside>
    </div>
    <ContentWorkspacePanels content={content} />
    {summary.data && <div style={{ marginTop: 14, color: '#77757e', fontSize: 10 }} data-testid="text-demo-usage">{summary.data.isLifetimeMember ? 'Lifetime access: unlimited ideas' : `Your starter space: ${summary.data.demosUsed} of ${summary.data.demoLimit} sample ideas explored`} · {content.data?.posts.length ?? 0} posts saved.</div>}
  </Workspace>;
}

function ActivityList({ items }: { items: ActivityItem[] }) {
  return <div className="activity-list">{items.map((item) => <article className="activity-item" key={item.id} data-testid={`activity-${item.id}`}><span className="activity-icon"><Activity size={14} /></span><div className="activity-text"><p>{item.message}{item.action && <span className="activity-label">{item.action}</span>}</p><time dateTime={item.createdAt}>{relativeTime(item.createdAt)}</time></div></article>)}</div>;
}

function ContentWorkspacePanels({ content }: { content: { data: DashboardContentData | undefined; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown } }) {
  const queryClient = useQueryClient();
  const profile = useGetProfile({ query: { queryKey: getGetProfileQueryKey(), retry: false }, request: cookieRequest });
  const socialAccounts = useListSocialAccounts({ query: { queryKey: getListSocialAccountsQueryKey(), refetchOnMount: 'always', refetchInterval: 6 * 60 * 60_000, retry: false }, request: cookieRequest });
  const updatePost = useUpdatePost({ request: cookieRequest });
  const updateStatus = useUpdatePostStatus({ request: cookieRequest });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [approvalPost, setApprovalPost] = useState<PostItem | null>(null);
  const [approvalPlatforms, setApprovalPlatforms] = useState<SocialPlatform[]>([]);
  const [approvalAccountIds, setApprovalAccountIds] = useState<string[]>([]);
  const approvalSelectionPending = useRef<string | null>(null);
  const [editCaption, setEditCaption] = useState('');
  const [editHashtags, setEditHashtags] = useState('');
  const [editCtaText, setEditCtaText] = useState('');
  const [actionError, setActionError] = useState('');
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: getGetDashboardContentQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getGetDashboardActivityQueryKey() });
  };
  const changeStatus = (post: PostItem, status: 'APPROVED' | 'REJECTED') => {
    setActionError('');
    if (status === 'REJECTED' && !window.confirm('Reject this post? It will stay in your workspace as rejected.')) return;
    if (status === 'APPROVED') {
      setApprovalPost(post);
      const platforms = post.platforms.length ? post.platforms : profile.data?.platforms || [];
      setApprovalPlatforms(platforms);
      setApprovalAccountIds(getInitialAccountIds(
        post.socialAccountIds,
        platforms,
        socialAccounts.data || [],
        profile.data?.defaultSocialAccountIds || [],
      ));
      approvalSelectionPending.current = socialAccounts.data && !profile.isLoading ? null : post.id;
      return;
    }
    updateStatus.mutate({ id: post.id, data: { status } }, {
      onSuccess: invalidate,
      onError: (error) => setActionError(errorMessage(error, 'The post status could not be updated.')),
    });
  };
  const confirmApproval = () => {
    if (!approvalPost || approvalPlatforms.length === 0) {
      setActionError('Select at least one platform before confirming approval.');
      return;
    }
    setActionError('');
    updateStatus.mutate({ id: approvalPost.id, data: { status: 'APPROVED', platforms: approvalPlatforms, socialAccountIds: approvalAccountIds } }, {
      onSuccess: () => { setApprovalPost(null); approvalSelectionPending.current = null; invalidate(); },
      onError: (error) => setActionError(errorMessage(error, 'The post could not be scheduled.')),
    });
  };
  const toggleApprovalPlatform = (platform: SocialPlatform) => {
    if (approvalPlatforms.includes(platform)) {
      const removedIds = new Set((socialAccounts.data || []).filter((account) => account.platform === platform).map((account) => account.id));
      setApprovalAccountIds((current) => current.filter((id) => !removedIds.has(id)));
    }
    setApprovalPlatforms((current) => current.includes(platform) ? current.filter((item) => item !== platform) : [...current, platform]);
  };
  const toggleApprovalAccount = (id: string) => {
    setApprovalAccountIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  };
  useEffect(() => {
    if (!approvalPost || !socialAccounts.data || profile.isLoading || approvalSelectionPending.current !== approvalPost.id) return;
    setApprovalAccountIds(getInitialAccountIds(
      approvalPost.socialAccountIds,
      approvalPlatforms,
      socialAccounts.data,
      profile.data?.defaultSocialAccountIds || [],
    ));
    approvalSelectionPending.current = null;
  }, [approvalPost, approvalPlatforms, profile.data?.defaultSocialAccountIds, profile.isLoading, socialAccounts.data]);
  const saveEdit = () => {
    if (!editingId) return;
    setActionError('');
    const hashtags = editHashtags.split(/[,\n\s]+/).map((tag) => tag.trim()).filter(Boolean);
    updatePost.mutate({ id: editingId, data: { caption: editCaption, hashtags, ctaText: editCtaText } }, {
      onSuccess: () => { setEditingId(null); setEditCaption(''); setEditHashtags(''); setEditCtaText(''); invalidate(); },
      onError: (error) => setActionError(errorMessage(error, 'The caption could not be saved.')),
    });
  };
  const plan = content.data?.plan;
  const editable = (status: PostItem['status']) => status === 'DRAFT' || status === 'AWAITING_APPROVAL';
  const accountAccessAlerts = (socialAccounts.data || []).filter((account) =>
    account.status === 'expired' ||
    account.status === 'reconnect_required' ||
    account.status === 'needs_permissions' ||
    (account.status === 'connected' && account.expiresSoon),
  );
  const approvalPlatformsWithoutAccounts = socialAccounts.data
    ? approvalPlatforms.filter((platform) => !socialAccounts.data?.some((account) => account.platform === platform && account.status !== 'disconnected'))
    : [];

  return <>
    {accountAccessAlerts.length > 0 && <aside role="alert" data-testid="notice-social-account-expiry" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginTop: 15, padding: '13px 15px', border: '1px solid rgba(255,190,96,.35)', borderRadius: 12, background: 'rgba(149,94,24,.13)', color: '#ffe0ad' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9 }}>
        <AlertTriangle size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
        <span>{accountAccessAlerts.map((account) => {
          const label = `${PLATFORM_OPTIONS.find((item) => item.id === account.platform)?.label || account.platform} · ${account.accountName}`;
          return `${label} ${account.status === 'connected' ? 'expires within 7 days' : 'needs reconnecting'}`;
        }).join('; ')}. Reconnect now to help prevent a scheduled post from failing.</span>
      </div>
      <Link href="/settings" className="btn btn-secondary" style={{ color: '#ffe0ad', borderColor: 'rgba(255,190,96,.4)' }}>Review accounts <ChevronRight size={13} /></Link>
    </aside>}
    <section className="panel" style={{ marginTop: 15 }}>
      <div className="panel-head"><h2>Content plan</h2><span>{plan ? relativeTime(plan.createdAt) : 'Brand strategy'}</span></div>
      {content.isLoading ? <div className="skeleton" style={{ height: 80 }} /> : content.isError ? <div className="error-state"><span>{errorMessage(content.error, 'The content plan could not be loaded.')}</span><button onClick={() => content.refetch()}>Try again</button></div> : plan ? <>
        <p className="subcopy">{plan.summary}</p>
        <div className="activity-list">{plan.items.map((item) => <article className="activity-item month-plan-item" key={`${plan.id}-${item.day}`}><span className="activity-icon">{item.day}</span><div className="activity-text"><p><strong>{item.category}</strong> · {item.topic}</p>{item.caption && <p className="month-plan-caption">{item.caption}</p>}{item.hashtags?.length ? <p className="month-plan-tags">{item.hashtags.join(' ')}</p> : null}<time>{item.scheduledDate ? `${item.scheduledDate} · ` : ''}${item.bestTime ?? '07:00'} EAT · ${item.contentFormat ?? 'TEXT'} · ${item.objective} · ${item.callToAction}</time></div></article>)}</div>
      </> : <div className="empty-state"><div><span className="empty-mark"><Sparkles size={16} /></span><strong>No content plan yet.</strong><br />Save your business profile to generate a review-ready 30-day plan.</div></div>}
    </section>
    <section className="panel" style={{ marginTop: 15 }}>
      <div className="panel-head"><h2>Your posts</h2><Link href="/create" className="text-link"><Plus size={12} /> Create</Link></div>
      {actionError && <div className="form-error" role="alert">{actionError}</div>}
      {(updatePost.isPending || updateStatus.isPending) && <div className="setting-help" role="status">Saving your change…</div>}
      {content.isLoading ? <div className="activity-list"><div className="skeleton" style={{ height: 58, marginBottom: 10 }} /><div className="skeleton" style={{ height: 58 }} /></div> : content.isError ? <div className="error-state"><span>{errorMessage(content.error, 'Your posts could not be loaded.')}</span><button onClick={() => content.refetch()}>Try again</button></div> : content.data?.posts.length ? <div className="activity-list">{content.data.posts.map((post) => {
        const isEditing = editingId === post.id;
        const canReview = editable(post.status);
        const notes = post.qualityReport.notes;
        return <article className="activity-item" key={post.id} data-testid={`post-${post.id}`}>
          <span className="activity-icon"><FileText size={14} /></span>
          <div className="activity-text">
            <p><strong>{post.title}</strong> <span className="activity-label">{post.status.replaceAll('_', ' ')}</span> <PlatformBadges platforms={post.status === 'PUBLISHED' ? post.publishedPlatforms : post.platforms} size={12} /></p>
            {post.mediaUrl && (post.mediaType?.startsWith('video/')
              ? <PrivateVideoPreview src={post.mediaUrl} poster={post.thumbnailUrl} title={post.title} style={{ width: '100%', maxWidth: 280, aspectRatio: '4 / 5', margin: '8px 0' }} />
              : <PrivateMediaImage src={post.mediaUrl} alt={`Media for ${post.title}`} style={{ display: 'block', width: '100%', maxWidth: 280, aspectRatio: '4 / 5', objectFit: 'cover', borderRadius: 9, margin: '8px 0' }} />)}
            {isEditing ? <>
              <label className="setting-help" htmlFor={`edit-caption-${post.id}`}>Caption</label>
              <textarea id={`edit-caption-${post.id}`} className="field" aria-label={`Edit caption for ${post.title}`} value={editCaption} onChange={(event) => setEditCaption(event.target.value)} rows={5} style={{ height: 'auto', minHeight: 105, padding: 12, margin: '5px 0', fontSize: 11, lineHeight: 1.5 }} />
              <label className="setting-help" htmlFor={`edit-hashtags-${post.id}`}>Hashtags · 5–10</label>
              <textarea id={`edit-hashtags-${post.id}`} className="field" value={editHashtags} onChange={(event) => setEditHashtags(event.target.value)} rows={2} style={{ height: 'auto', minHeight: 54, padding: 12, margin: '5px 0', fontSize: 11 }} />
              <label className="setting-help" htmlFor={`edit-cta-${post.id}`}>Call to action</label>
              <input id={`edit-cta-${post.id}`} className="field" value={editCtaText} onChange={(event) => setEditCtaText(event.target.value)} maxLength={250} />
            </> : <>
              <p style={{ whiteSpace: 'pre-wrap' }}><LinkifiedText text={post.caption || 'No caption saved.'} /></p>
              {post.hashtags.length > 0 && <p className="setting-help" style={{ color: '#b8a8ff' }}>{post.hashtags.join(' ')}</p>}
              {post.ctaText && <p className="setting-help">{post.whatsappCtaUrl ? <a href={whatsappCaptionUrl(post.whatsappCtaUrl, post.caption || '') || undefined} target="_blank" rel="noreferrer">{post.ctaText}</a> : post.ctaText}</p>}
            </>}
            <time>Quality: {post.qualityStatus.replaceAll('_', ' ')} · {post.qualityScore ?? 0}/100 · {relativeTime(post.createdAt)}</time>
            {post.status === 'SCHEDULED' && post.scheduledAt && <time>Scheduled for {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Kampala' }).format(new Date(post.scheduledAt))} EAT.</time>}
            {post.socialAccountIds?.length ? <div className="setting-help">Posting to: {post.socialAccountIds.map((id) => socialAccounts.data?.find((account) => account.id === id)?.accountName || 'Saved account').join(', ')}</div> : post.socialAccountIds === null && <div className="setting-help">Destinations follow your saved defaults, or all connected accounts for the selected platforms if no defaults are set.</div>}
            {Array.isArray(notes) && notes.length > 0 && <div className="setting-help">{notes.filter((note): note is string => typeof note === 'string').join(' · ')}</div>}
            {post.websiteLink && <div className="setting-help"><a href={post.websiteLink} target="_blank" rel="noopener noreferrer">{post.websiteLink}</a></div>}
             {post.whatsappCtaUrl && <div style={{ marginTop: 8 }}><WhatsAppButton href={whatsappCaptionUrl(post.whatsappCtaUrl, post.caption || '')} /></div>}
            {isEditing ? <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 9 }}><button className="btn btn-primary" type="button" disabled={updatePost.isPending || !editCaption.trim() || editHashtags.split(/[,\n\s]+/).filter(Boolean).length < 8 || editHashtags.split(/[,\n\s]+/).filter(Boolean).length > 12 || !editCtaText.trim()} onClick={saveEdit}>Save edit <Check size={13} /></button><button className="btn btn-secondary" type="button" onClick={() => { setEditingId(null); setEditCaption(''); setEditHashtags(''); setEditCtaText(''); }}>Cancel</button></div> : canReview && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 9 }}>
              <button className="btn btn-primary" type="button" disabled={updateStatus.isPending || post.qualityStatus === 'BLOCKED'} onClick={() => changeStatus(post, 'APPROVED')}>Approve <Check size={13} /></button>
               <button className="btn btn-secondary" type="button" onClick={() => { setEditingId(post.id); setEditCaption(post.caption || ''); setEditHashtags(post.hashtags.join(' ')); setEditCtaText(post.ctaText || ''); }}>Edit</button>
              <button className="btn btn-quiet" type="button" onClick={() => changeStatus(post, 'REJECTED')}>Reject</button>
            </div>}
          </div>
        </article>;
      })}</div> : <div className="empty-state"><div><span className="empty-mark"><FileText size={16} /></span><strong>No posts yet.</strong><br />Create a draft to see it here for review.</div></div>}
   </section>
     {approvalPost && <div role="dialog" aria-modal="true" aria-labelledby="dashboard-approval-title" data-testid="dialog-dashboard-platform-picker" style={{ position: 'fixed', inset: 0, zIndex: 900, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(0,0,0,.76)' }}>
      <section className="settings-card" style={{ width: 'min(520px, 100%)' }}>
         <div className="panel-head"><h2 id="dashboard-approval-title">Choose destinations</h2><button className="btn btn-quiet" type="button" onClick={() => { setApprovalPost(null); approvalSelectionPending.current = null; }}>Cancel</button></div>
        <p className="subcopy">Select where “{approvalPost.title}” should be scheduled. The next available 07:00, 12:30, or 19:00 EAT slot will be assigned after confirmation.</p>
        <PlatformPicker selected={approvalPlatforms} onToggle={toggleApprovalPlatform} />
         <div className="setting-field full" style={{ marginTop: 14 }}><label>Connected accounts for this post</label>
           {socialAccounts.isLoading ? <span className="setting-help" role="status">Loading connected accounts…</span> : socialAccounts.isError ? <span className="form-error" role="alert">Connected accounts could not be loaded. Try again in Settings before approving.</span> : <AccountPicker accounts={socialAccounts.data || []} selected={approvalAccountIds} platforms={approvalPlatforms} onToggle={toggleApprovalAccount} />}
         </div>
          {approvalPlatforms.length === 0 && <p className="form-error" role="alert">Select at least one platform before confirming approval.</p>}
          {socialAccounts.data && approvalPlatformsWithoutAccounts.length > 0 && <p className="setting-help" role="status">{approvalPlatformsWithoutAccounts.map((platform) => PLATFORM_OPTIONS.find((item) => item.id === platform)?.label || platform).join(', ')} {approvalPlatformsWithoutAccounts.length === 1 ? 'has' : 'have'} no connected account and {approvalPlatformsWithoutAccounts.length === 1 ? 'will' : 'will'} be recorded as simulated until you connect one. The post can still be scheduled.</p>}
        <div className="settings-actions" style={{ marginTop: 16 }}>
            <button className="btn btn-primary" type="button" onClick={confirmApproval} disabled={updateStatus.isPending || approvalPlatforms.length === 0 || socialAccounts.isLoading || socialAccounts.isError} data-testid="button-confirm-dashboard-approval">{updateStatus.isPending ? 'Scheduling…' : 'Confirm approval'}</button>
        </div>
      </section>
    </div>}
  </>;
}

function AccountSecurityTools() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [message, setMessage] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const deletion = useDeleteAccount({
    request: cookieRequest,
    mutation: {
      onSuccess: async () => {
        setMessage('Your account has been deleted.');
        try {
          await requireSupabase().auth.signOut();
        } catch {
          // The server has already removed the account; local cleanup still proceeds.
        }
        clearBrowserSessionStorage();
        queryClient.clear();
        setLocation('/login');
      },
    },
  });

  const changePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasswordError('');
    setMessage('');
    if (newPassword.length < 8) {
      setPasswordError('Use at least 8 characters for your new password.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('The passwords do not match.');
      return;
    }
    setIsChangingPassword(true);
    try {
      const { error } = await requireSupabase().auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword('');
      setConfirmPassword('');
      setMessage('Your password has been updated.');
    } catch (error) {
      setPasswordError(errorMessage(error, 'Your password could not be updated. Try again.'));
    } finally {
      setIsChangingPassword(false);
    }
  };

  return <section className="settings-card account-security-tools" aria-labelledby="account-security-title">
    <h2 id="account-security-title">Account security</h2>
    <p className="subcopy">Manage your sign-in password and account access.</p>
    <form className="account-password-form" onSubmit={(event) => void changePassword(event)}>
      <div className="setting-field"><label htmlFor="settings-new-password">New password</label><input id="settings-new-password" className="field" type="password" autoComplete="new-password" minLength={8} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required /></div>
      <div className="setting-field"><label htmlFor="settings-confirm-password">Confirm new password</label><input id="settings-confirm-password" className="field" type="password" autoComplete="new-password" minLength={8} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required /></div>
      {passwordError && <span className="form-error" role="alert">{passwordError}</span>}
      <button className="btn btn-secondary" type="submit" disabled={isChangingPassword || !newPassword || !confirmPassword}>{isChangingPassword ? 'Updating…' : 'Update password'}</button>
    </form>
    {message && <p className="save-message" role="status">{message}</p>}
    <div className="settings-danger-zone">
      <div><strong>Delete account</strong><p>This permanently removes your login and workspace records. Uploaded files in external media services may need separate removal.</p></div>
      <label htmlFor="delete-account-confirmation">Type DELETE to confirm</label>
      <input id="delete-account-confirmation" className="field" value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} autoComplete="off" maxLength={6} />
      {deletion.isError && <span className="form-error" role="alert">{errorMessage(deletion.error, 'The account could not be deleted.')}</span>}
      <button
        className="btn account-delete-button"
        type="button"
        disabled={deleteConfirmation !== 'DELETE' || deletion.isPending}
        onClick={() => deletion.mutate({ data: { confirmation: 'DELETE' } })}
      >
        {deletion.isPending ? 'Deleting account…' : 'Delete account permanently'}
      </button>
    </div>
  </section>;
}

function SettingsContent() {
  const session = useAuthSession();
  const profile = useGetProfile({ query: { queryKey: getGetProfileQueryKey(), enabled: !!session.data?.user, retry: false }, request: cookieRequest });
  const dashboardContent = useGetDashboardContent(undefined, { query: { queryKey: getGetDashboardContentQueryKey(), enabled: !!session.data?.user, retry: false }, request: cookieRequest });
  const socialAccounts = useListSocialAccounts({ query: { queryKey: getListSocialAccountsQueryKey(), enabled: !!session.data?.user, refetchOnMount: 'always', refetchInterval: 6 * 60 * 60_000, retry: false }, request: cookieRequest });
  const socialProviderStatus = useGetSocialProviderStatus({ query: { queryKey: getGetSocialProviderStatusQueryKey(), enabled: !!session.data?.user, refetchOnMount: 'always', retry: false }, request: cookieRequest });
  const platformResults = useGetPlatformResults(undefined, { query: { queryKey: getGetPlatformResultsQueryKey(), enabled: !!session.data?.user, refetchOnMount: 'always', retry: false }, request: cookieRequest });
  const update = useUpdateProfile({ request: cookieRequest });
  const connectSocial = useStartSocialAccountConnection({ request: cookieRequest });
  const deleteSocial = useDeleteSocialAccount({ request: cookieRequest });
  const publishTestPost = usePublishSocialTestPost({ request: cookieRequest });
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ fullName: '', businessName: '', whatsappNumber: '', location: '', website1: '', website2: '', logoUrl: '', timezone: 'Africa/Kampala', brandColors: [paletteOptions[0], paletteOptions[1]] as string[], platforms: [] as SocialPlatform[], defaultSocialAccountIds: [] as string[] });
  const [saved, setSaved] = useState('');
  const [profileStep, setProfileStep] = useState(0);
  const [socialMessage, setSocialMessage] = useState('');
  const [connectingPlatform, setConnectingPlatform] = useState<SocialConnectionPlatform | null>(null);
  const [testPostId, setTestPostId] = useState('');
  const [testAccountId, setTestAccountId] = useState('');
  const [confirmTest, setConfirmTest] = useState(false);
  const initializedId = useRef<string | null>(null);

  useEffect(() => {
    const data = profile.data;
    if (data && initializedId.current !== data.id) {
      initializedId.current = data.id;
       setForm({ fullName: data.fullName || '', businessName: data.businessName || '', whatsappNumber: data.whatsappNumber || data.phone || '', location: data.location || '', website1: data.website1 || '', website2: data.website2 || '', logoUrl: data.logoUrl || '', timezone: data.timezone || 'Africa/Kampala', brandColors: data.brandColors?.length ? data.brandColors : [paletteOptions[0], paletteOptions[1]], platforms: data.platforms || [], defaultSocialAccountIds: data.defaultSocialAccountIds || [] });
    }
  }, [profile.data]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const state = params.get('social');
    if (!state) return;
    const platform = params.get('platform');
    setSocialMessage(state === 'connected'
      ? `${platform ? `${platform.charAt(0).toUpperCase()}${platform.slice(1)} account connected.` : 'Social account connected.'}`
      : `${platform ? `${platform.charAt(0).toUpperCase()}${platform.slice(1)} connection failed` : 'Social account connection failed'}: ${params.get('reason') || 'Please try again.'}`);
    window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`);
    void queryClient.invalidateQueries({ queryKey: getListSocialAccountsQueryKey() });
  }, [queryClient]);

  const refreshSocialData = () => {
    void queryClient.invalidateQueries({ queryKey: getListSocialAccountsQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getGetPlatformResultsQueryKey() });
  };
  const connectPlatform = (platform: SocialConnectionPlatform) => {
    if (connectSocial.isPending) return;
    setConnectingPlatform(platform);
    setSocialMessage('');
    connectSocial.mutate({ platform }, {
      onSuccess: ({ authorizationUrl }) => window.location.assign(authorizationUrl),
      onError: (error) => setSocialMessage(errorMessage(error, 'This platform could not be connected.')),
      onSettled: () => setConnectingPlatform(null),
    });
  };
  const disconnectAccount = (account: SocialAccountSummary) => {
    setSocialMessage('');
    deleteSocial.mutate({ id: account.id }, {
      onSuccess: () => {
        setSocialMessage(`${account.accountName} was disconnected from this workspace.`);
        setForm((current) => ({
          ...current,
          defaultSocialAccountIds: current.defaultSocialAccountIds.filter((id) => id !== account.id),
        }));
        refreshSocialData();
      },
      onError: (error) => setSocialMessage(errorMessage(error, 'The account could not be disconnected.')),
    });
  };
  const requestTestPost = (account: SocialAccountSummary) => {
    if (!testPostId) {
      setSocialMessage('Choose one of your posts before publishing a test.');
      return;
    }
    setTestAccountId(account.id);
    setConfirmTest(true);
  };
  const confirmPublishTest = () => {
    if (!testAccountId || !testPostId) return;
    publishTestPost.mutate({ id: testAccountId, data: { postId: testPostId } }, {
      onSuccess: (result) => {
        setSocialMessage(result.success ? result.note : `Publishing failed: ${result.note}`);
        setConfirmTest(false);
        setTestAccountId('');
        refreshSocialData();
      },
      onError: (error) => {
        setSocialMessage(errorMessage(error, 'The test post could not be published.'));
        setConfirmTest(false);
      },
    });
  };

  const setField = (key: keyof typeof form, value: string) => {
    setSaved('');
    setForm((current) => ({ ...current, [key]: value }));
  };
  const toggleColor = (color: string) => {
    setSaved('');
    setForm((current) => ({ ...current, brandColors: current.brandColors.includes(color) ? current.brandColors.filter((item) => item !== color) : [...current.brandColors, color] }));
  };
  const togglePlatform = (platform: SocialPlatform) => {
    setSaved('');
    setForm((current) => ({
      ...current,
      platforms: current.platforms.includes(platform)
        ? current.platforms.filter((item) => item !== platform)
        : [...current.platforms, platform],
    }));
  };
  const toggleDefaultAccount = (id: string) => {
    setSaved('');
    setForm((current) => ({
      ...current,
      defaultSocialAccountIds: current.defaultSocialAccountIds.includes(id)
        ? current.defaultSocialAccountIds.filter((item) => item !== id)
        : [...current.defaultSocialAccountIds, id],
    }));
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSaved('');
    const body: UserProfileUpdate = {
      fullName: form.fullName.trim() || null,
      businessName: form.businessName.trim() || null,
      whatsappNumber: form.whatsappNumber.trim() || null,
      location: form.location.trim() || null,
      website1: form.website1.trim() || null,
      website2: form.website2.trim() || null,
      logoUrl: form.logoUrl.trim() || null,
      timezone: form.timezone,
      brandColors: form.brandColors,
      platforms: form.platforms,
      defaultSocialAccountIds: form.defaultSocialAccountIds,
    };
    update.mutate({ data: body }, {
      onSuccess: (data) => {
        queryClient.setQueryData(getGetProfileQueryKey(), data.profile);
        void queryClient.invalidateQueries({ queryKey: getGetDashboardContentQueryKey() });
        setSaved(data.planMessage || 'Your business details are saved.');
      },
    });
  };
  const selectedCount = useMemo(() => form.brandColors.length, [form.brandColors]);

  return <Workspace><div className="page-heading"><div><h1>Business profile</h1><p>A few details help Auto Content Studio feel more like your business.</p></div>{profile.data?.isLifetimeMember && <span className="lifetime-member-badge" data-testid="badge-lifetime-member"><ShieldCheck size={13} /> Lifetime member</span>}</div>
    <SupabaseStatusCard />
    <div className="settings-billing-link"><div><strong>Subscription, receipts & referrals</strong><span>Review Demo Mode access, checkout history, PDF receipts, and your referral link.</span></div><Link href="/billing" className="btn btn-secondary">Open billing <ChevronRight size={14} /></Link></div>
    {profile.isLoading ? <div className="settings-card"><div className="skeleton" style={{ height: 26, width: '45%', marginBottom: 20 }} /><div className="skeleton" style={{ height: 46, marginBottom: 15 }} /><div className="skeleton" style={{ height: 46 }} /></div> : profile.isError ? <div className="error-state" role="alert"><span>{errorMessage(profile.error, 'We couldn’t load your profile.')}</span><button onClick={() => profile.refetch()} data-testid="button-retry-profile">Try again</button></div> : <div className="settings-layout">
      <form className="settings-card" onSubmit={submit}>
        <h2>The essentials</h2><p className="subcopy">Your details stay in your workspace and help shape a more useful experience.</p>
        <div className="business-profile-steps" aria-label="Business profile setup progress">{['Business Info', 'Brand Voice', 'Colors / Style', 'Review & Save'].map((label, index) => <button type="button" key={label} className={profileStep === index ? 'active' : profileStep > index ? 'complete' : ''} aria-current={profileStep === index ? 'step' : undefined} onClick={() => setProfileStep(index)} data-testid={`profile-step-${index + 1}`}><span>{index + 1}</span>{label}</button>)}</div>
        {(update.isError) && <div className="form-error" role="alert" data-testid="status-profile-error">{errorMessage(update.error, 'Your changes could not be saved. Please try again.')}</div>}
        {profileStep === 1 && <section className="voice-step-card"><span className="step-icon"><MessageCircle size={18} /></span><h3>Keep the words true to your business</h3><p>Your Brand Voice is the guidance used to shape generated content. This saved voice is managed by your existing business profile and is not changed in this step.</p><blockquote>{profile.data?.brandVoice || 'Your brand voice will appear here as your business profile develops.'}</blockquote><span className="setting-help">Add location, WhatsApp contact, and a logo in Business Info to make generated ideas more grounded.</span></section>}
        {profileStep === 3 && <section className="profile-review-card"><span className="p2-overline">READY TO SAVE</span><h3>{form.businessName || 'Your business'}</h3><p>{[form.location, form.whatsappNumber].filter(Boolean).join(' · ') || 'Add your location and WhatsApp contact when you are ready.'}</p><div className="review-swatches">{form.brandColors.map((color) => <i key={color} style={{ background: color }} />)}</div><small>{form.platforms.length ? form.platforms.join(' · ') : 'No social platforms selected yet'} · {form.timezone.replaceAll('_', ' ')}</small></section>}
        <div className="settings-fields" data-profile-step={profileStep}>
          <div className="setting-field full"><label htmlFor="profile-full-name">Full name</label><input className="field" id="profile-full-name" value={form.fullName} onChange={(event) => setField('fullName', event.target.value)} placeholder="Your name" maxLength={100} data-testid="input-profile-full-name" /></div>
          <div className="setting-field full"><label htmlFor="business-name">Business name</label><input className="field" id="business-name" value={form.businessName} onChange={(event) => setField('businessName', event.target.value)} placeholder="e.g. Nambi’s Kitchen" data-testid="input-business-name" /></div>
          <div className="setting-field full"><label htmlFor="logo-url">Logo URL <span style={{ color: '#77747d', fontWeight: 500 }}>· optional</span></label><input className="field" id="logo-url" type="url" value={form.logoUrl} onChange={(event) => setField('logoUrl', event.target.value)} placeholder="https://yourwebsite.ug/your-logo.png" data-testid="input-logo-url" /><span className="setting-help">A link to your business logo, if you have one online.</span></div>
          <div className="setting-field"><label htmlFor="whatsapp-number">WhatsApp number</label><input className="field" id="whatsapp-number" type="tel" value={form.whatsappNumber} onChange={(event) => setField('whatsappNumber', event.target.value)} placeholder="+256 7XX XXX XXX" data-testid="input-whatsapp-number" /><span className="setting-help">The number customers use to reach your business.</span></div>
          <div className="setting-field"><label htmlFor="business-location">Location</label><input className="field" id="business-location" value={form.location} onChange={(event) => setField('location', event.target.value)} placeholder="e.g. Ntinda, Kampala" data-testid="input-business-location" /></div>
           <div className="setting-field"><label htmlFor="website-one">Website 1</label><input className="field" id="website-one" type="url" value={form.website1} onChange={(event) => setField('website1', event.target.value)} placeholder="https://yourbusiness.ug" data-testid="input-website-one" /></div>
           <div className="setting-field"><label htmlFor="website-two">Website 2</label><input className="field" id="website-two" type="url" value={form.website2} onChange={(event) => setField('website2', event.target.value)} placeholder="https://booking.yourbusiness.ug" data-testid="input-website-two" /></div>
          <div className="setting-field"><label htmlFor="timezone">Time zone</label><select className="field" id="timezone" value={form.timezone} onChange={(event) => setField('timezone', event.target.value)} data-testid="select-timezone"><option value="Africa/Kampala">East Africa Time · Kampala</option><option value="Africa/Nairobi">East Africa Time · Nairobi</option><option value="Africa/Lagos">West Africa Time · Lagos</option><option value="Africa/Accra">Greenwich Mean Time · Accra</option><option value="Africa/Johannesburg">South Africa Standard Time · Johannesburg</option><option value="UTC">Coordinated Universal Time</option></select></div>
          <div className="setting-field"><label>Brand colours</label><div className="color-row">{paletteOptions.map((color) => <button className={`color-chip${form.brandColors.includes(color) ? ' selected' : ''}`} style={{ background: color }} type="button" title={`${color}${form.brandColors.includes(color) ? ', selected' : ''}`} aria-label={`Toggle brand colour ${color}`} aria-pressed={form.brandColors.includes(color)} onClick={() => toggleColor(color)} key={color} data-testid={`color-${color.slice(1).toLowerCase()}`} />)}</div><span className="setting-help">{selectedCount ? `${selectedCount} colours selected` : 'Choose any colours that feel like your brand.'}</span></div>
          <div className="setting-field full"><label>My Platforms</label><PlatformPicker selected={form.platforms} onToggle={togglePlatform} /><span className="setting-help">Choose where your approved posts should be shared. You can change destinations for each post.</span></div>
          <div className="setting-field full"><label>Default post destinations</label><AccountPicker accounts={socialAccounts.data || []} selected={form.defaultSocialAccountIds} onToggle={toggleDefaultAccount} /><span className="setting-help">These accounts are preselected when you approve a post. If you save no defaults, all connected accounts for its selected platforms are used.</span></div>
        </div>
        <div className="settings-actions">{saved && <span className="save-message" role="status" data-testid="status-profile-saved">{saved}</span>}{update.isError && <span className="save-message fail">Not saved</span>}{profileStep > 0 && <button className="btn btn-quiet" type="button" onClick={() => setProfileStep((step) => Math.max(0, step - 1))} data-testid="button-profile-previous">Back</button>}{profileStep < 3 ? <button className="btn btn-primary" type="button" onClick={() => setProfileStep((step) => Math.min(3, step + 1))} data-testid="button-profile-next">Continue <ArrowRight size={14} /></button> : <button className="btn btn-primary" disabled={update.isPending} type="submit" data-testid="button-save-profile">{update.isPending ? 'Saving details…' : 'Review & save'} <Check size={14} /></button>}</div>
      </form>
      <aside className="settings-aside">
        <article className="identity-card"><span className="identity-icon"><Store size={18} /></span><h3>Your business, your voice</h3><p>These details help keep your workspace grounded in the real business you’re building. You can change them any time.</p></article>
        <article className="identity-card"><span className="identity-icon"><ShieldCheck size={18} /></span><h3>Your sign-in method</h3><p>Your account is connected to your verified phone or email address.</p><div className="phone-static" data-testid="text-account-phone">{profile.data?.phone || profile.data?.email || 'Contact unavailable'}</div><button type="button" className="settings-backup-signout" onClick={() => window.dispatchEvent(new Event('acs:sign-out-requested'))} data-testid="settings-backup-signout"><LogOut size={14} /> Sign out of this account</button></article>
      </aside>
    </div>}
    <AccountSecurityTools />
    {!profile.isLoading && !profile.isError && <Suspense fallback={<div className="settings-card" style={{ marginTop: 18 }} role="status">Loading product tools…</div>}>
      <ProductCatalog />
    </Suspense>}
    {!profile.isLoading && !profile.isError && <Suspense fallback={<div className="settings-card" style={{ marginTop: 18 }} role="status">Loading social accounts…</div>}>
      <SocialConnectionsPanel />
    </Suspense>}
    {!profile.isLoading && !profile.isError && <section className="settings-card" style={{ marginTop: 18 }}>
      <div className="panel-head"><div><h2>Publishing test tools</h2><p className="subcopy" style={{ margin: '6px 0 0' }}>Social connections are managed in the cards above. Use the optional public test below only when you want to publish a real test post.</p></div></div>
      {socialMessage && <div className={isFailureMessage(socialMessage) ? 'form-error' : 'save-message'} role="status" data-testid="status-social-accounts">{socialMessage}</div>}
      {socialAccounts.isLoading ? <div className="setting-help" role="status">Loading connected accounts…</div> : socialAccounts.isError ? <div className="error-state" role="alert"><span>{errorMessage(socialAccounts.error, 'Connected accounts could not be loaded.')}</span><button type="button" onClick={() => socialAccounts.refetch()}>Try again</button></div> : <div aria-hidden="true" style={{ display: 'none' }}>
        {CONNECTION_PLATFORM_OPTIONS.map(({ id, label, Icon }) => {
          const accounts = (socialAccounts.data || []).filter((account) => account.platform === id);
          const needsReconnect = accounts.some((account) => account.status !== 'connected' || account.expiresSoon);
          const provider = socialProviderStatus.data?.find((item) => item.platform === id);
          const setupNeeded = provider?.configured === false;
          const publishingSupported = provider?.publishingSupported ?? ['facebook', 'instagram', 'tiktok', 'linkedin', 'x'].includes(id);
          return <article key={id} className="identity-card social-account-row" style={{ display: 'grid', alignItems: 'center', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}><span className="identity-icon" style={{ width: 34, height: 34, margin: 0 }}><Icon size={16} /></span><div><strong style={{ fontSize: 11 }}>{label}</strong><span className={accounts.length && !needsReconnect ? 'social-connected-state' : setupNeeded ? 'social-setup-state' : 'setting-help'} style={{ marginTop: 2 }}>{accounts.length && !needsReconnect ? 'Connected ✓' : setupNeeded ? 'Setup needed' : accounts.length ? `${accounts.length} account${accounts.length === 1 ? '' : 's'} · reconnect required` : 'Not connected'}</span></div></div>
            {setupNeeded && <p className="social-setup-help">Add {provider?.missingCredentials.join(' and ')} to Netlify environment variables, then redeploy. Other configured platforms remain available.</p>}
            {socialProviderStatus.isError && <p className="setting-help">Provider setup status is unavailable. Connect will check configuration securely on the server.</p>}
            <div style={{ display: 'grid', gap: 7 }}>
              {accounts.map((account) => {
                const expired = account.status === 'expired' || (account.expiresAt && new Date(account.expiresAt).getTime() <= Date.now());
                const needsPermissions = account.status === 'needs_permissions' || account.missingScopes.length > 0;
                const needsReconnect = account.status !== 'connected' && !expired && !needsPermissions;
                const healthy = !expired && !needsPermissions && account.status === 'connected';
                return <div key={account.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 7, fontSize: 10 }}>
                  <span style={{ color: '#ddd9e0', fontWeight: 650 }}>{account.accountName}</span>
                  <span className="activity-label" style={{ marginLeft: 0, color: account.expiresSoon || !healthy ? '#ffbf69' : '#83d5a2' }}>{expired ? 'Expired · reconnect' : account.expiresSoon ? 'Expires soon · reconnect' : healthy ? 'Connected' : needsPermissions ? 'Permissions needed' : needsReconnect ? 'Reconnect required' : 'Needs attention'}</span>
                  {needsPermissions && <span className="setting-help" style={{ width: '100%', marginTop: 0 }}>Missing: {account.missingScopes.join(', ') || 'required publishing access'}</span>}
                  {healthy && !account.expiryDataAvailable && <span className="setting-help" style={{ width: '100%', marginTop: 0 }}>This platform doesn’t provide a reliable expiry date. We’ll flag access changes here.</span>}
                  {account.expiresSoon && <span className="setting-help" style={{ width: '100%', marginTop: 0 }}>Reconnect this account soon to help prevent a scheduled post from failing.</span>}
                  {account.lastError && <span className="setting-help" style={{ width: '100%', marginTop: 0 }}>{account.lastError}</span>}
                  <button type="button" className="btn btn-quiet" style={{ minHeight: 28, padding: '5px 7px', fontSize: 9 }} disabled={deleteSocial.isPending} onClick={() => disconnectAccount(account)} aria-label={`Disconnect ${account.accountName}`}><Unlink size={12} /> Disconnect</button>
                  {healthy && publishingSupported && <button type="button" className="btn btn-secondary" style={{ minHeight: 28, padding: '5px 8px', fontSize: 9 }} disabled={publishTestPost.isPending || !dashboardContent.data?.posts.length} onClick={() => requestTestPost(account)}><Send size={12} /> Publish test post</button>}
                  {healthy && !publishingSupported && <span className="setting-help">Account connected. Publishing is not enabled for this platform yet.</span>}
                </div>;
              })}
              {accounts.length === 0 && <span className="setting-help" style={{ margin: 0 }}>Authorize the account you want this workspace to publish to.</span>}
            </div>
            <div className="social-connect-actions">
              {accounts.length > 0 && !needsReconnect && <span className="social-connected-button"><CheckCircle2 size={14} /> Connected ✓</span>}
              {setupNeeded
                ? <span className="social-setup-button">Setup needed</span>
                : <button type="button" className="btn btn-secondary" disabled={connectingPlatform !== null} onClick={() => connectPlatform(id)} data-testid={`button-connect-${id}`}>
                    {connectingPlatform === id ? 'Opening…' : needsReconnect ? 'Reconnect account' : accounts.length ? 'Connect another' : 'Connect account'} <ChevronRight size={13} />
                  </button>}
            </div>
          </article>;
        })}
      </div>}
      <div className="setting-field" style={{ marginTop: 16, maxWidth: 520 }}>
        <label htmlFor="social-test-post">Post to publish for the test</label>
        <select id="social-test-post" className="field" value={testPostId} onChange={(event) => setTestPostId(event.target.value)} disabled={!dashboardContent.data?.posts.length} data-testid="select-social-test-post">
          <option value="">Choose one of your posts</option>
          {(dashboardContent.data?.posts || []).map((post) => <option key={post.id} value={post.id}>{post.title} · {post.status.replaceAll('_', ' ')}</option>)}
        </select>
        <span className="setting-help">A test publishes the selected post publicly to the chosen account. Instagram and TikTok require the post to include uploaded media.</span>
      </div>
      {confirmTest && <div role="alertdialog" aria-modal="true" aria-labelledby="social-test-confirm-title" className="identity-card" style={{ marginTop: 14, borderColor: '#81451e' }}>
        <h3 id="social-test-confirm-title">Publish this post publicly?</h3>
        <p>This sends the selected post to the connected social account now. It will not change the post's schedule or status.</p>
        <div className="settings-actions" style={{ justifyContent: 'flex-start', gap: 8, marginTop: 12, paddingTop: 12 }}>
          <button type="button" className="btn btn-quiet" onClick={() => setConfirmTest(false)}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={publishTestPost.isPending} onClick={confirmPublishTest}>{publishTestPost.isPending ? 'Publishing…' : 'Confirm and publish'}</button>
        </div>
      </div>}
      <div style={{ marginTop: 22 }}>
        <div className="panel-head"><h2>Platform results</h2><span>Recent publishing activity</span></div>
        {platformResults.isLoading ? <span className="setting-help">Loading results…</span> : platformResults.isError ? <div className="setting-help" role="alert">Platform results could not be loaded.</div> : !platformResults.data?.length ? <span className="setting-help">No publishing results yet. Results from scheduled posts and test posts will appear here.</span> : <div style={{ display: 'grid', gap: 8 }}>
          {platformResults.data.slice(0, 12).map((result: PlatformPublishResult) => <article key={result.id} className="phone-static" style={{ display: 'grid', gridTemplateColumns: '95px 1fr', gap: 12, margin: 0, padding: 11 }}>
            <div><PlatformBadges platforms={result.platform ? [result.platform] : []} size={13} /><span className="activity-label" style={{ marginLeft: 6, color: result.status === 'PUBLISHED' ? '#83d5a2' : '#ff9a8c' }}>{result.status.replaceAll('_', ' ')}</span></div>
            <div>
              <strong style={{ color: '#ddd9e0', fontSize: 10 }}>{result.title || 'Platform publishing'}</strong>
              <p style={{ margin: '4px 0', color: '#8e8b94', fontSize: 9, lineHeight: 1.5 }}>{result.note || 'No additional details.'}</p>
              <time className="setting-help" dateTime={new Date(result.createdAt).toISOString()} style={{ margin: 0 }}>{relativeTime(result.createdAt)}</time>
              {result.status === 'PUBLISHED' && <>
                <div aria-label="Post performance" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 7, marginTop: 10 }}>
                  {RESULT_METRICS.map(({ key, label }) => {
                    const value = result[key];
                    const unavailable = result.unsupportedMetrics.includes(key);
                    const shown = value === null
                      ? unavailable ? 'Not provided' : result.insightsStatus === 'pending' ? 'Waiting' : '—'
                      : new Intl.NumberFormat().format(value);
                    return <div key={key} style={{ border: '1px solid #34323a', borderRadius: 7, padding: '7px 8px', minWidth: 0 }}>
                      <span className="setting-help" style={{ display: 'block', margin: 0, fontSize: 8 }}>{label}</span>
                      <strong style={{ display: 'block', marginTop: 3, color: unavailable ? '#a5a1aa' : '#e5e2e8', fontSize: 10, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{shown}</strong>
                    </div>;
                  })}
                </div>
                {result.insightsNote && <p role="status" className="setting-help" style={{ margin: '7px 0 0' }}>{result.insightsNote}</p>}
                {result.metricsRefreshedAt && <time className="setting-help" dateTime={result.metricsRefreshedAt} style={{ display: 'block', marginTop: 5 }}>Insights refreshed {relativeTime(result.metricsRefreshedAt)}</time>}
                {!result.metricsRefreshedAt && result.metricsCheckedAt && <time className="setting-help" dateTime={result.metricsCheckedAt} style={{ display: 'block', marginTop: 5 }}>Last checked {relativeTime(result.metricsCheckedAt)}</time>}
                {result.insightsStatus === 'refreshed' && result.unsupportedMetrics.length > 0 && <p className="setting-help" style={{ margin: '5px 0 0' }}>“Not provided” means this platform does not make that metric available for this post.</p>}
              </>}
            </div>
          </article>)}
        </div>}
      </div>
    </section>}
    {!profile.isLoading && !profile.isError && <BusinessPhotosPanel />}
  </Workspace>;
}

function SupabaseStatusCard() {
  const session = useAuthSession();
  const [status, setStatus] = useState<'checking' | 'connected' | 'offline' | 'unavailable'>('checking');
  const [checking, setChecking] = useState(false);
  const testConnection = async () => {
    if (!session.data?.user) {
      setStatus('unavailable');
      return;
    }
    if (!navigator.onLine) {
      setStatus('offline');
      return;
    }
    setChecking(true);
    try {
      const supabase = requireSupabase() as unknown as {
        from: (table: string) => { select: (columns: string) => { limit: (count: number) => PromiseLike<{ error: unknown }> } };
      };
      const { error } = await supabase.from('clients').select('id').limit(1);
      setStatus(error ? 'unavailable' : 'connected');
    } catch {
      setStatus(navigator.onLine ? 'unavailable' : 'offline');
    } finally {
      setChecking(false);
    }
  };
  useEffect(() => {
    void testConnection();
    const onOffline = () => setStatus('offline');
    const onOnline = () => void testConnection();
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [session.data?.user?.id]);
  const label = status === 'connected' ? 'Connected' : status === 'offline' ? 'Offline - local changes will sync when online' : status === 'checking' ? 'Checking…' : 'Not connected';
  return <section className="settings-card" aria-label="Supabase connection status">
    <div className="panel-head"><div><h2>Cloud storage</h2><p className="setting-help" role="status">Supabase: {label}</p></div><CheckCircle2 size={17} /></div>
    <p className="setting-help">Your account data and saved work are stored in Supabase. Offline changes remain on this device until a connection returns.</p>
    <button className="btn btn-secondary" type="button" onClick={() => void testConnection()} disabled={checking}>{checking ? 'Testing…' : 'Test Connection'}</button>
  </section>;
}

function nextEatScheduleInput() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Kampala",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value || 0);
  for (let offset = 0; offset < 3; offset += 1) {
    const day = new Date(Date.UTC(part("year"), part("month") - 1, part("day") + offset));
    for (const [hour, minute] of [[7, 0], [12, 30], [19, 0]] as const) {
      const candidate = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour - 3, minute));
      if (candidate.getTime() <= now.getTime()) continue;
      const date = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Kampala", year: "numeric", month: "2-digit", day: "2-digit",
      }).format(candidate);
      return `${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    }
  }
  return `${new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kampala", year: "numeric", month: "2-digit", day: "2-digit" }).format(now)}T19:00`;
}

function CreatePostContent() {
  const [location] = useLocation();
  const isVideoStudio = location === '/video-studio';
  const clientScope = useClientScope();
  const generate = useGeneratePost({ request: cookieRequest });
  const updatePost = useUpdatePost({ request: cookieRequest });
  const updateStatus = useUpdatePostStatus({ request: cookieRequest });
  const scoreVirality = useScorePostVirality({ request: cookieRequest });
  const rewriteVirality = useRewritePostForVirality({ request: cookieRequest });
  const runAudienceTest = useRunAudienceTest({ request: cookieRequest });
  const profile = useGetProfile({ query: { queryKey: getGetProfileQueryKey(), retry: false }, request: cookieRequest });
  const accessSummary = useGetDashboardSummary(undefined, { query: { queryKey: getGetDashboardSummaryQueryKey(), retry: false }, request: cookieRequest });
  const socialAccounts = useListSocialAccounts({ query: { queryKey: getListSocialAccountsQueryKey(), refetchOnMount: 'always', retry: false }, request: cookieRequest });
  const campaigns = useListCampaigns({ query: { queryKey: getListCampaignsQueryKey(), retry: false }, request: cookieRequest });
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [topic, setTopic] = useState('');
  const [ideaDirection, setIdeaDirection] = useState('');
  const [contentLanguage, setContentLanguage] = useState<'en' | 'lg' | 'sw'>('en');
  const [selectedCampaignId, setSelectedCampaignId] = useState('');
  const [post, setPost] = useState<PostItem | null>(null);
  const [error, setError] = useState('');
  const [uploadMessage, setUploadMessage] = useState('');
  const [uploading, setUploading] = useState(false);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [mediaType, setMediaType] = useState<string | null>(null);
  const [originalMediaUrl, setOriginalMediaUrl] = useState<string | null>(null);
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [mediaSizeBytes, setMediaSizeBytes] = useState<number | null>(null);
  const [durationSeconds, setDurationSeconds] = useState<number | null>(null);
  const [mediaName, setMediaName] = useState('');
  const [editedMedia, setEditedMedia] = useState(false);
  const [mediaEditorOpen, setMediaEditorOpen] = useState(false);
  const [platformPickerOpen, setPlatformPickerOpen] = useState(false);
  const [selectedSocialAccountIds, setSelectedSocialAccountIds] = useState<string[]>([]);
  const [generationWarning, setGenerationWarning] = useState('');
  const [captionDraft, setCaptionDraft] = useState('');
  const [hashtagsDraft, setHashtagsDraft] = useState('');
  const [ctaDraft, setCtaDraft] = useState('');
  const [selectedPlatforms, setSelectedPlatforms] = useState<SocialPlatform[]>([]);
  const [scheduleDateTime, setScheduleDateTime] = useState(() => {
    const dateFromCalendar = new URLSearchParams(window.location.search).get('date');
    if (dateFromCalendar && /^\d{4}-\d{2}-\d{2}$/.test(dateFromCalendar)) return `${dateFromCalendar}T07:00`;
    return nextEatScheduleInput();
  });
  const [directActionPending, setDirectActionPending] = useState(false);
  const [directActionMessage, setDirectActionMessage] = useState('');
  const [viralScoreResult, setViralScoreResult] = useState<ViralScore | null>(null);
  const [audienceResult, setAudienceResult] = useState<AudienceTestResult | null>(null);
  const [viralNotice, setViralNotice] = useState('');
  const initializedProfileId = useRef<string | null>(null);
  const ideaPrefillApplied = useRef(false);

  useEffect(() => {
    if (ideaPrefillApplied.current) return;
    ideaPrefillApplied.current = true;
    try {
      const rawIdea = window.sessionStorage.getItem('acs:content-idea');
      if (!rawIdea) return;
      window.sessionStorage.removeItem('acs:content-idea');
      const idea = JSON.parse(rawIdea) as {
        topic?: unknown;
        captionIdea?: unknown;
        hook?: unknown;
        flowPrompt?: unknown;
      };
      if (typeof idea.topic === 'string') setTopic(idea.topic.slice(0, 200));
      setIdeaDirection([
        typeof idea.hook === 'string' ? `Hook: ${idea.hook}` : '',
        typeof idea.captionIdea === 'string' ? `Caption direction: ${idea.captionIdea}` : '',
        typeof idea.flowPrompt === 'string' ? `Visual direction: ${idea.flowPrompt}` : '',
      ].filter(Boolean).join('\n').slice(0, 800));
    } catch {
      setError('The selected idea could not be loaded. You can still enter a topic manually.');
    }
  }, []);

  useEffect(() => {
    if (profile.data && initializedProfileId.current !== profile.data.id) {
      initializedProfileId.current = profile.data.id;
      setSelectedPlatforms(profile.data.platforms || []);
    }
  }, [profile.data]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: getGetDashboardContentQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getGetDashboardActivityQueryKey() });
  };

  const scoreCurrentPost = () => {
    if (!post) return;
    setViralNotice('');
    savePreviewBeforeContentTool((saved) => scoreVirality.mutate({ id: saved.id }, {
      onSuccess: (result) => {
        setViralScoreResult(result);
        setPost((current) => current ? {
          ...current,
          viralScore: result.score,
          viralScoreFactors: {
            hookScore: result.hookScore,
            retentionScore: result.retentionScore,
            ctaScore: result.ctaScore,
            trendMatchScore: result.trendMatchScore,
            notes: result.notes,
            estimateNote: result.estimateNote,
          },
        } : current);
        void queryClient.invalidateQueries({ queryKey: getGetDashboardContentQueryKey() });
      },
      onError: (reason) => setViralNotice(errorMessage(reason, 'The score estimate is unavailable right now.')),
    }));
  };
  const rewriteForVirality = () => {
    if (!post) return;
    setViralNotice('');
    savePreviewBeforeContentTool((saved) => rewriteVirality.mutate({ id: saved.id }, {
      onSuccess: (result) => {
        setPost(result.post);
        setCaptionDraft(result.post.caption || '');
        setHashtagsDraft(result.post.hashtags.join(' '));
        setCtaDraft(result.post.ctaText || '');
        setViralScoreResult(result.score);
        setViralNotice(`Actual score: ${result.score.score}/100 estimate. ${result.achievedTarget ? 'The 85 target was reached.' : 'The 85 target was not reached; there is no guarantee of performance.'}`);
        invalidate();
      },
      onError: (reason) => setViralNotice(errorMessage(reason, 'The caption could not be rewritten.')),
    }));
  };
  const testAudience = () => {
    if (!post) return;
    setViralNotice('');
    savePreviewBeforeContentTool((saved) => runAudienceTest.mutate({ id: saved.id }, {
      onSuccess: (result) => {
        setAudienceResult(result);
        void queryClient.invalidateQueries({ queryKey: getGetDashboardContentQueryKey() });
      },
      onError: (reason) => setViralNotice(errorMessage(reason, 'The hypothetical audience simulation could not be completed.')),
    }));
  };
  const savePreviewBeforeContentTool = (afterSave: (saved: PostItem) => void) => {
    if (!post) return;
    const hashtags = hashtagsDraft.split(/[,\n\s]+/).map((tag) => tag.trim()).filter(Boolean);
    if (!captionDraft.trim() || hashtags.length < 5 || hashtags.length > 10) {
      setViralNotice('Save a caption and between 5 and 10 hashtags before running this tool.');
      return;
    }
    updatePost.mutate({
      id: post.id,
      data: {
        caption: captionDraft.trim(),
        hashtags,
        ...(ctaDraft.trim().length >= 2 ? { ctaText: ctaDraft.trim() } : {}),
        platforms: selectedPlatforms,
      },
    }, {
      onSuccess: (saved) => {
        setPost(saved);
        setViralScoreResult(null);
        setAudienceResult(null);
        afterSave(saved);
        invalidate();
      },
      onError: (reason) => setViralNotice(errorMessage(reason, 'Save the preview edits before running this content tool.')),
    });
  };

  const storeMedia = async (file: Blob, fileName: string, contentType: string, edited = false) => {
    setError('');
    setUploadMessage('');
    if (!new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm']).has(contentType)) {
      throw new Error('Choose a JPG, PNG, WebP, GIF, MP4, or WebM file.');
    }
    if (file.size > 100 * 1024 * 1024) throw new Error('Cloudinary media files must be 100 MB or smaller.');

    setUploading(true);
    try {
      const clientId = post?.clientId || clientScope.selectedClientId;
      if (!clientId) throw new Error('Choose a client workspace before uploading media.');
      const signatureResponse = await fetch('/api/upload-signature', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ clientId, mediaType: contentType }),
      });
      const signed = await signatureResponse.json().catch(() => ({})) as {
        error?: string;
        apiKey?: string;
        timestamp?: number;
        signature?: string;
        publicId?: string;
        deliveryType?: string;
        uploadUrl?: string;
      };
      if (!signatureResponse.ok || !signed.apiKey || !signed.timestamp || !signed.signature ||
        !signed.publicId || signed.deliveryType !== 'authenticated' || !signed.uploadUrl) {
        throw new Error(signed.error || 'Private media upload could not be prepared.');
      }
      const form = new FormData();
      form.append('file', file, fileName);
      form.append('api_key', signed.apiKey);
      form.append('timestamp', String(signed.timestamp));
      form.append('signature', signed.signature);
      form.append('public_id', signed.publicId);
      form.append('type', signed.deliveryType);
      form.append('overwrite', 'false');
      const uploadResponse = await fetch(signed.uploadUrl, { method: 'POST', body: form });
      const uploaded = await uploadResponse.json().catch(() => ({})) as {
        public_id?: string;
        type?: string;
        error?: { message?: string };
      };
      if (!uploadResponse.ok || uploaded.public_id !== signed.publicId || uploaded.type !== 'authenticated') {
        throw new Error(uploaded.error?.message || `Cloudinary rejected the upload (${uploadResponse.status}).`);
      }
      const completeResponse = await fetch('/api/media-assets/cloudinary/complete', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ clientId, publicId: signed.publicId, mediaType: contentType }),
      });
      const completed = await completeResponse.json().catch(() => ({})) as {
        error?: string;
        mediaUrl?: string;
        mediaType?: string;
        thumbnailUrl?: string | null;
        durationSeconds?: number | null;
        sizeBytes?: number;
      };
      if (!completeResponse.ok || !completed.mediaUrl || !completed.mediaType ||
        typeof completed.sizeBytes !== 'number') {
        throw new Error(completed.error || 'The private upload could not be saved to your media library.');
      }
      const nextOriginalUrl = edited ? (originalMediaUrl || mediaUrl || completed.mediaUrl) : completed.mediaUrl;
      let savedPost = post;
      if (post) {
        savedPost = await updatePost.mutateAsync({
          id: post.id,
          data: {
            mediaUrl: completed.mediaUrl,
            mediaType: completed.mediaType,
            originalMediaUrl: nextOriginalUrl,
            thumbnailUrl: completed.thumbnailUrl,
          },
        });
        setPost(savedPost);
      }
      setMediaUrl(savedPost?.mediaUrl || completed.mediaUrl);
      setMediaType(savedPost?.mediaType || completed.mediaType);
      setOriginalMediaUrl(savedPost?.originalMediaUrl || nextOriginalUrl);
      setThumbnailUrl(completed.thumbnailUrl ?? null);
      setMediaSizeBytes(completed.sizeBytes);
      setDurationSeconds(completed.durationSeconds ?? null);
      setMediaName(fileName);
      setEditedMedia(edited);
      setUploadMessage(`${fileName} ${edited ? 'edited and saved' : 'uploaded'}.`);
      invalidate();
      return completed;
    } catch (uploadError) {
      const message = errorMessage(uploadError, 'The media could not be uploaded.');
      setUploadMessage(message);
      throw new Error(message);
    } finally {
      setUploading(false);
    }
  };

  const uploadMedia = async (file: File) => {
    const allowed = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm']);
    if (!allowed.has(file.type)) {
      setUploadMessage('Choose a JPG, PNG, WebP, GIF, MP4, or WebM file.');
      return;
    }
    try {
      const optimized = await optimizeImageForUpload(file);
      await storeMedia(optimized, optimized.name, optimized.type);
    } catch {
      // The upload error is shown inline and the previous media stays selected.
    }
  };

  const generateDraft = (replaceDraftId?: string) => {
    setError('');
    if (accessSummary.data?.canCreateContent === false) {
      setError(accessSummary.data.paywallReason || 'Content generation is unavailable for this account right now.');
      return;
    }
    const requestedTopic = topic.trim();
    const hasUploadedMedia = Boolean(
      mediaUrl?.startsWith('/api/storage/objects/uploads/') ||
      mediaUrl?.startsWith('/api/media-assets/') ||
      mediaUrl?.startsWith('https://res.cloudinary.com/'),
    );
    if (!requestedTopic && !hasUploadedMedia) {
      setError('Add a topic or upload an image or video to generate from.');
      return;
    }
    if (requestedTopic.length > 0 && requestedTopic.length < 3 && !hasUploadedMedia) {
      setError('Enter a topic of at least three characters, or upload an image or video.');
      return;
    }
    if (
      mediaType?.startsWith('video/') &&
      !normalizeWhatsAppNumber(profile.data?.whatsappNumber || profile.data?.phone)
    ) {
      setError('Save a valid WhatsApp number in Settings before generating a video.');
      return;
    }
    generate.mutate({ data: { language: contentLanguage, ...(requestedTopic.length >= 3 ? { topic: requestedTopic } : {}), ...(ideaDirection ? { ideaDirection } : {}), campaignId: selectedCampaignId || null, clientId: clientScope.selectedClientId || null, mediaUrl, originalMediaUrl, mediaType, thumbnailUrl, platforms: selectedPlatforms, replaceDraftId: replaceDraftId ?? null } }, {
      onSuccess: (result) => {
        setPost(result);
        setViralScoreResult(null);
        setAudienceResult(null);
        setViralNotice('');
        setMediaUrl(result.mediaUrl || mediaUrl);
        setMediaType(result.mediaType || mediaType);
        setOriginalMediaUrl(result.originalMediaUrl || originalMediaUrl);
        setThumbnailUrl(result.thumbnailUrl || thumbnailUrl);
        setSelectedPlatforms(result.platforms);
        setCaptionDraft(result.caption || '');
        setHashtagsDraft(result.hashtags.join(' '));
        setCtaDraft(result.ctaText || '');
        setGenerationWarning(result.generationWarning || '');
        setError('');
        invalidate();
      },
      onError: (reason) => setError(errorMessage(reason, 'The draft request failed.')),
    });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    generateDraft();
  };

  const savePreview = () => {
    if (!post) return;
    const hashtags = hashtagsDraft.split(/[,\n\s]+/).map((tag) => tag.trim()).filter(Boolean);
    updatePost.mutate({
      id: post.id,
      data: {
        caption: captionDraft.trim(),
        hashtags,
        ...(ctaDraft.trim().length >= 2 ? { ctaText: ctaDraft.trim() } : {}),
        platforms: selectedPlatforms,
      },
    }, {
      onSuccess: (updated) => {
        setPost(updated);
        setViralScoreResult(null);
        setAudienceResult(null);
        setCaptionDraft(updated.caption || '');
        setHashtagsDraft(updated.hashtags.join(' '));
        setCtaDraft(updated.ctaText || '');
        setSelectedPlatforms(updated.platforms);
        setError('');
        invalidate();
      },
      onError: (reason) => setError(errorMessage(reason, 'The preview edits could not be saved.')),
    });
  };

  const changePostStatus = (status: 'APPROVED' | 'REJECTED') => {
    if (!post) return;
    if (status === 'REJECTED' && !window.confirm('Reject this post? It will stay in your workspace as rejected.')) return;
    if (status === 'APPROVED') {
      setPlatformPickerOpen(true);
      const platforms = selectedPlatforms.length ? selectedPlatforms : profile.data?.platforms || [];
      setSelectedPlatforms(platforms);
      setSelectedSocialAccountIds(getInitialAccountIds(
        post.socialAccountIds,
        platforms,
        socialAccounts.data || [],
        profile.data?.defaultSocialAccountIds || [],
      ));
      return;
    }
    updateStatus.mutate({ id: post.id, data: { status, platforms: selectedPlatforms } }, {
      onSuccess: (updated) => {
        setPost(updated);
        setSelectedPlatforms(updated.platforms);
        setError('');
        invalidate();
      },
      onError: (reason) => setError(errorMessage(reason, 'The post status could not be updated.')),
    });
  };

  const confirmApproval = () => {
    if (!post || selectedPlatforms.length === 0) {
      setError('Select at least one platform before confirming approval.');
      return;
    }
    updateStatus.mutate({ id: post.id, data: { status: 'APPROVED', platforms: selectedPlatforms, socialAccountIds: selectedSocialAccountIds } }, {
      onSuccess: (updated) => {
        setPost(updated);
        setSelectedPlatforms(updated.platforms);
        setSelectedSocialAccountIds(updated.socialAccountIds || []);
        setPlatformPickerOpen(false);
        setError('');
        invalidate();
      },
      onError: (reason) => setError(errorMessage(reason, 'The post could not be scheduled.')),
    });
  };
  const scheduleAtChosenTime = async () => {
    if (!post) return;
    setError('');
    setDirectActionMessage('');
    if (selectedPlatforms.length === 0) {
      setError('Select at least one platform before scheduling.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(scheduleDateTime)) {
      setError('Choose a valid Kampala date and time.');
      return;
    }
    const scheduledAt = new Date(`${scheduleDateTime}:00+03:00`);
    if (!Number.isFinite(scheduledAt.getTime()) || scheduledAt <= new Date()) {
      setError('Choose a future Kampala date and time.');
      return;
    }
    setDirectActionPending(true);
    try {
      const response = await fetch(`/api/posts/${encodeURIComponent(post.id)}/schedule`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ scheduledAt: scheduledAt.toISOString(), platforms: selectedPlatforms, socialAccountIds: selectedSocialAccountIds }),
      });
      const result = await response.json() as PostItem & { error?: string };
      if (!response.ok) throw new Error(result.error || 'The post could not be scheduled.');
      setPost(result);
      setDirectActionMessage(`Scheduled for ${new Intl.DateTimeFormat('en-UG', { timeZone: 'Africa/Kampala', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(result.scheduledAt || scheduledAt))} EAT.`);
      invalidate();
    } catch (cause) {
      setError(errorMessage(cause, 'The post could not be scheduled.'));
    } finally {
      setDirectActionPending(false);
    }
  };
  const publishPostNow = async () => {
    if (!post) return;
    if (selectedPlatforms.length === 0) {
      setError('Select at least one platform before publishing.');
      return;
    }
    if (!window.confirm('Publish this post to the selected platforms now?')) return;
    setError('');
    setDirectActionMessage('');
    setDirectActionPending(true);
    try {
      if (post.status === 'DRAFT' || post.status === 'AWAITING_APPROVAL') {
        await updateStatus.mutateAsync({
          id: post.id,
          data: { status: 'APPROVED', platforms: selectedPlatforms, socialAccountIds: selectedSocialAccountIds },
        });
      }
      const response = await fetch(`/api/posts/${encodeURIComponent(post.id)}/publish-now`, {
        method: 'POST',
        credentials: 'include',
      });
      const result = await response.json() as PostItem & { error?: string };
      if (!response.ok) throw new Error(result.error || 'The post could not be published.');
      setPost(result);
      setDirectActionMessage(result.status === 'PUBLISHED' ? 'Publishing completed.' : result.status === 'FAILED' ? 'Publishing failed. Check the post status and connected accounts.' : 'Publishing has started.');
      invalidate();
    } catch (cause) {
      setError(errorMessage(cause, 'The post could not be published.'));
    } finally {
      setDirectActionPending(false);
    }
  };
  const toggleSelectedSocialAccount = (id: string) => {
    setSelectedSocialAccountIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  };
  const toggleSelectedPlatform = (platform: SocialPlatform) => {
    if (selectedPlatforms.includes(platform)) {
      const removedIds = new Set((socialAccounts.data || []).filter((account) => account.platform === platform).map((account) => account.id));
      setSelectedSocialAccountIds((current) => current.filter((id) => !removedIds.has(id)));
    }
    setSelectedPlatforms((current) => current.includes(platform) ? current.filter((item) => item !== platform) : [...current, platform]);
  };

  const previewCaption = post ? captionDraft : '';
  const previewTags = hashtagsDraft.split(/[,\n\s]+/).map((tag) => tag.trim()).filter(Boolean);
  const canReview = post?.status === 'DRAFT' || post?.status === 'AWAITING_APPROVAL';
  const selectedPlatformsWithoutAccounts = socialAccounts.data
    ? selectedPlatforms.filter((platform) => !socialAccounts.data?.some((account) => account.platform === platform && account.status !== 'disconnected'))
    : [];
  const selectLibraryAsset = (asset: MediaAssetItem) => {
    if (post && !['DRAFT', 'AWAITING_APPROVAL'].includes(post.status)) {
      setError('Only a draft can use different media.');
      return;
    }
    const applyAsset = () => {
      setMediaUrl(asset.mediaUrl);
      setMediaType(asset.mediaType);
      setOriginalMediaUrl(asset.mediaUrl);
      setThumbnailUrl(asset.thumbnailUrl);
      setMediaSizeBytes(asset.sizeBytes);
      setDurationSeconds(asset.durationSeconds);
      setMediaName(asset.mediaType.startsWith('video/') ? 'Saved library video' : 'Saved library image');
      setEditedMedia(false);
      setUploadMessage('Selected media from your private library.');
      setError('');
    };
    if (!post) {
      applyAsset();
      return;
    }
    updatePost.mutate({
      id: post.id,
      data: {
        mediaUrl: asset.mediaUrl,
        mediaType: asset.mediaType,
        originalMediaUrl: asset.mediaUrl,
        thumbnailUrl: asset.thumbnailUrl,
      },
    }, {
      onSuccess: (updated) => {
        applyAsset();
        setPost(updated);
        invalidate();
      },
      onError: (reason) => setError(errorMessage(reason, 'The media could not be changed on this draft.')),
    });
  };

  return <Workspace>
    <div className="page-heading"><div><h1>{isVideoStudio ? 'Video Studio' : 'Create a post'}</h1><p>{isVideoStudio ? 'Prepare a video with media analysis, trim, crop, color filters, overlays, audio controls, and a saved export.' : 'Add a topic, or upload media and let the AI write from what it shows. Your draft stays private until you approve it.'}</p></div></div>
    {accessSummary.data?.canCreateContent === false && <div className="admin-paywall" role="status" data-testid="status-create-paywall"><ShieldCheck size={17} /><div><strong>Generation is paused for this account</strong><span>{accessSummary.data.paywallReason || 'Content generation is unavailable for this account right now.'}</span></div></div>}
    {isVideoStudio
      ? <VideoStudioFlow hasMedia={Boolean(mediaUrl)} hasDraft={Boolean(post)} hasEditedMedia={editedMedia} />
      : <CreatePipeline />}
    {isVideoStudio && mediaUrl && mediaType && <div className="video-studio-comparison">
      <div className="video-studio-comparison-heading"><h2>Original and current edit</h2><span>Split-screen comparison</span></div>
      <div className="video-studio-comparison-grid">
        {[{ label: 'Original', src: originalMediaUrl || mediaUrl }, { label: 'Current edit', src: mediaUrl }].map(({ label, src }) => <figure key={label}>
          <figcaption>{label}</figcaption>
          {mediaType.startsWith('video/')
            ? <PrivateVideoPreview src={src} poster={thumbnailUrl} title="Media preview" />
            : <img src={src} alt={`${label} media`} />}
        </figure>)}
      </div>
    </div>}
    <div className="settings-layout">
      <form className="settings-card" onSubmit={submit}>
        <h2>What should we write about?</h2>
        <p className="subcopy">The caption will use your saved business profile and Brand Brain. Prices and business facts are never filled in unless you provided them.</p>
        {error && <div className="form-error" role="alert">{error}</div>}
        <div className="settings-fields">
          <div className="setting-field full"><label htmlFor="content-language">Caption and voiceover language</label><select className="field" id="content-language" value={contentLanguage} onChange={(event) => setContentLanguage(event.target.value as 'en' | 'lg' | 'sw')}><option value="en">English</option><option value="lg">Luganda</option><option value="sw">Swahili</option></select><span className="setting-help">English, Luganda and Swahili voices are available. Luganda uses the English voice fallback when no native Luganda voice is available.</span></div>
          <div className="setting-field full"><label htmlFor="post-topic">Post topic · optional with media</label><textarea className="field" id="post-topic" value={topic} onChange={(event) => { setTopic(event.target.value); setViralScoreResult(null); setAudienceResult(null); }} placeholder="Leave blank to generate from an uploaded photo or video" rows={4} maxLength={200} style={{ height: 'auto', minHeight: 105, padding: 13, lineHeight: 1.5 }} data-testid="input-post-topic" /><span className="setting-help">{topic.length}/200 characters · Upload media to generate without a written description.</span>{ideaDirection && <div className="setting-help" role="note" data-testid="text-selected-idea">Selected idea direction is included in generation. <button type="button" className="text-link" onClick={() => setIdeaDirection('')} data-testid="button-clear-selected-idea">Remove idea direction</button></div>}</div>
          <div className="setting-field full">
            <label htmlFor="post-campaign">Campaign · optional</label>
            <select className="field" id="post-campaign" value={selectedCampaignId} onChange={(event) => setSelectedCampaignId(event.target.value)} data-testid="select-post-campaign">
              <option value="">No campaign</option>
              {(campaigns.data || []).filter((campaign) => campaign.status === 'ACTIVE').map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name} · {campaign.objective.replaceAll('_', ' ')}</option>)}
            </select>
            <span className="setting-help">{campaigns.isLoading ? 'Loading campaigns…' : campaigns.isError ? 'Campaign selection is unavailable; you can still create a post.' : campaigns.data?.some((campaign) => campaign.status === 'ACTIVE') ? 'This campaign objective will guide the caption.' : <>No active campaign. <Link className="text-link" href="/campaigns">Start one</Link>.</>}</span>
          </div>
          <div className="setting-field full">
            <label>Photo or video · optional</label>
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm"
              hidden
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) void uploadMedia(file);
                event.currentTarget.value = '';
              }}
              data-testid="input-post-media"
            />
            <button className="btn btn-secondary" type="button" disabled={uploading} onClick={() => fileInput.current?.click()} data-testid="button-upload-media">
              <ImagePlus size={14} /> {uploading ? 'Uploading media…' : mediaUrl ? 'Replace media' : 'Upload image or video'}
            </button>
            <span className="setting-help">{uploadMessage || (mediaUrl ? 'Your upload is private to this account.' : 'No upload? A topic-based image will be used.')}</span>
            <MediaLibraryPanel onSelect={selectLibraryAsset} />
            {mediaUrl && <div style={{ marginTop: 10, padding: 10, border: '1px solid #34323a', borderRadius: 10 }}>
              {mediaType?.startsWith('video/')
                ? <PrivateVideoPreview src={mediaUrl} poster={thumbnailUrl} title="Generated video preview" style={{ width: '100%', maxWidth: 300, maxHeight: 220, background: 'var(--media-stage-bg)', borderRadius: 8 }} />
                : <PrivateMediaImage src={thumbnailUrl || mediaUrl} alt="Uploaded media preview" style={{ display: 'block', width: '100%', maxWidth: 300, maxHeight: 220, objectFit: 'contain', background: 'var(--media-stage-bg)', borderRadius: 8 }} />}
              <div className="setting-help" style={{ marginTop: 8 }}>{mediaName || 'Uploaded media'}{mediaSizeBytes ? ` · ${formatBytes(mediaSizeBytes)}` : ''}{durationSeconds ? ` · ${durationSeconds.toFixed(1)} sec` : ''}</div>
              {mediaType?.startsWith('video/') && !normalizeWhatsAppNumber(profile.data?.whatsappNumber || profile.data?.phone) && <div className="form-error" role="status">Save a valid WhatsApp number in <Link className="text-link" href="/settings">Settings</Link> before generating a video.</div>}
              {(mediaUrl.startsWith('/api/storage/objects/uploads/') || mediaUrl.startsWith('/api/media-assets/')) && <button className="btn btn-secondary" type="button" disabled={uploading} onClick={() => setMediaEditorOpen(true)} style={{ marginTop: 8 }} data-testid="button-edit-uploaded-media">Edit media</button>}
            </div>}
          </div>
        </div>
        <div className="settings-actions">
          {generationWarning && post && <button className="btn btn-secondary" type="button" disabled={generate.isPending} onClick={() => generateDraft(post.id)} data-testid="button-retry-generation">{generate.isPending ? 'Retrying…' : 'Retry AI'}</button>}
              <button className="btn btn-primary" type="submit" disabled={accessSummary.data?.canCreateContent === false || generate.isPending || (topic.trim().length < 3 && !mediaUrl?.startsWith('/api/storage/objects/uploads/') && !mediaUrl?.startsWith('/api/media-assets/') && !mediaUrl?.startsWith('https://res.cloudinary.com/'))} data-testid="button-generate-post">{generate.isPending ? 'Generating draft…' : 'Generate draft'} <WandSparkles size={14} /></button>
        </div>
      </form>
      <aside className="settings-aside">
        <article className="identity-card"><span className="identity-icon"><ShieldCheck size={18} /></span><h3>You stay in control</h3><p>Generated posts are saved as drafts. Review the caption, quality notes, and WhatsApp link on your dashboard before approving.</p></article>
        {post && <article className="identity-card" data-testid="generated-post-preview">
          <div className="panel-head"><h3>Instagram preview</h3><span>{post.qualityScore ?? 0}/100</span></div>
          <div className="setting-help" style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '8px 0' }}>Post destinations <PlatformBadges platforms={selectedPlatforms} /></div>
          {post.socialAccountIds?.length ? <div className="setting-help">Selected accounts: {post.socialAccountIds.map((id) => socialAccounts.data?.find((account) => account.id === id)?.accountName || 'Saved account').join(', ')}</div> : null}
          <div style={{ border: '1px solid #34323a', borderRadius: 12, overflow: 'hidden', marginTop: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '10px 12px' }}>
              <span className="identity-icon" style={{ width: 28, height: 28, margin: 0 }}><Store size={14} /></span>
              <div><strong style={{ fontSize: 11 }}>{profile.data?.businessName || 'Your business'}</strong><div className="setting-help">{profile.data?.location || 'Local business'}</div></div>
              <span className="activity-label" style={{ marginLeft: 'auto' }}>{post.status.replaceAll('_', ' ')}</span>
            </div>
             {post.mediaType?.startsWith('video/') ? <PrivateVideoPreview src={post.mediaUrl} poster={post.thumbnailUrl} title={post.title} style={{ width: '100%', aspectRatio: '4 / 5', background: 'var(--media-stage-bg)' }} /> : <PrivateMediaImage src={post.thumbnailUrl || post.mediaUrl} alt={`Post image for ${post.title}`} style={{ display: 'block', width: '100%', aspectRatio: '4 / 5', objectFit: 'cover', background: 'var(--media-stage-bg)' }} />}
            <div style={{ padding: '10px 12px' }}>
              <div aria-hidden="true" style={{ fontSize: 19, letterSpacing: 8, marginBottom: 7 }}>♡ ◯ ↗</div>
               <p style={{ margin: '0 0 6px', whiteSpace: 'pre-wrap', fontSize: 12 }}><strong>{profile.data?.businessName || 'Your business'}</strong> <LinkifiedText text={previewCaption} /></p>
              <p style={{ margin: '0 0 8px', color: '#b8a8ff', fontSize: 11 }}>{previewTags.join(' ')}</p>
               {post.websiteLink && <a href={post.websiteLink} target="_blank" rel="noopener noreferrer" className="setting-help" style={{ display: 'block', marginBottom: 8 }}>{post.websiteLink}</a>}
                <WhatsAppButton href={whatsappCaptionUrl(post.whatsappCtaUrl, previewCaption)} />
               {ctaDraft && !post.whatsappCtaUrl && <span className="text-link">{ctaDraft}</span>}
            </div>
          </div>
           <section className="create-viral-tools" aria-label="Content performance estimates">
             <div className="create-viral-heading"><div><strong>Content signals</strong><span>Estimates only · not reach predictions</span></div><Sparkles size={16} /></div>
             <div className="create-viral-actions">
               <button className="btn btn-secondary" type="button" onClick={scoreCurrentPost} disabled={scoreVirality.isPending || !canReview} data-testid="button-score-virality">{scoreVirality.isPending ? 'Scoring…' : 'Score post'}</button>
               <button className="btn btn-secondary" type="button" onClick={rewriteForVirality} disabled={rewriteVirality.isPending || !canReview} data-testid="button-auto-rewrite">{rewriteVirality.isPending ? 'Rewriting…' : 'Auto-rewrite · aim 85'}</button>
               <button className="btn btn-secondary" type="button" onClick={testAudience} disabled={runAudienceTest.isPending || !canReview} data-testid="button-audience-simulation">{runAudienceTest.isPending ? 'Simulating…' : 'Simulate audience feedback'}</button>
             </div>
             {viralScoreResult && <div className="create-score-result" data-testid="status-viral-score">
               <div className="create-score-main"><strong>{viralScoreResult.score}</strong><span>/100 estimate<br />{viralScoreResult.verdict.toLowerCase()}</span></div>
               <div className="create-score-factors">{[
                 ['Hook', viralScoreResult.hookScore], ['Retention', viralScoreResult.retentionScore],
                 ['CTA', viralScoreResult.ctaScore], ['Trend match', viralScoreResult.trendMatchScore],
               ].map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}</div>
               <p>{viralScoreResult.estimateNote}</p>
               {viralScoreResult.notes.map((note) => <small key={note}>{note}</small>)}
             </div>}
             {viralNotice && <p className="create-viral-notice" role="status" data-testid="status-viral-tool-message">{viralNotice}</p>}
             {audienceResult && <div className="create-audience-result" data-testid="status-audience-simulation">
               <strong>Hypothetical feedback · simulated panel of {audienceResult.simulatedViewers}</strong>
               <p>This is a simulation, not real research or customer feedback.</p>
               <div className="create-winning-hook"><span>Winning hook · {audienceResult.score}/100 estimate</span><b>{audienceResult.winningHook}</b></div>
               <ul>{audienceResult.topComments.map((comment, index) => <li key={`${index}-${comment}`}>{comment}</li>)}</ul>
               <p><b>Suggestion:</b> {audienceResult.recommendation}</p>
             </div>}
           </section>
          {post.status === 'SCHEDULED' && post.scheduledAt && <p className="setting-help" role="status">Scheduled for {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Kampala' }).format(new Date(post.scheduledAt))} EAT.</p>}
          <div className="settings-fields" style={{ marginTop: 12 }}>
            <div className="setting-field full"><label>Platforms for this post</label><PlatformPicker selected={selectedPlatforms} onToggle={toggleSelectedPlatform} /><span className="setting-help">If none are selected, all platforms saved in your profile will be used.</span></div>
            <div className="setting-field full"><label htmlFor="preview-caption">Caption</label><textarea className="field" id="preview-caption" value={captionDraft} onChange={(event) => { setCaptionDraft(event.target.value); setViralScoreResult(null); setAudienceResult(null); }} rows={5} maxLength={2200} style={{ height: 'auto', minHeight: 105, padding: 12, lineHeight: 1.5 }} /></div>
            <div className="setting-field full"><label htmlFor="preview-hashtags">Hashtags · 5–10</label><textarea className="field" id="preview-hashtags" value={hashtagsDraft} onChange={(event) => { setHashtagsDraft(event.target.value); setViralScoreResult(null); setAudienceResult(null); }} rows={2} style={{ height: 'auto', minHeight: 56, padding: 12, lineHeight: 1.5 }} /></div>
            <div className="setting-field full"><label htmlFor="preview-cta">Call to action</label><input className="field" id="preview-cta" value={ctaDraft} onChange={(event) => { setCtaDraft(event.target.value); setViralScoreResult(null); setAudienceResult(null); }} maxLength={250} /></div>
             {canReview && <div className="setting-field full"><label htmlFor="preview-schedule-date">Schedule date and time · Africa/Kampala (EAT)</label><input className="field" id="preview-schedule-date" type="datetime-local" value={scheduleDateTime} onChange={(event) => setScheduleDateTime(event.target.value)} /><span className="setting-help">Times are interpreted as Kampala time (UTC+3).</span></div>}
          </div>
           {post.aiAnalysis && !post.aiAnalysis.startsWith('Vision failed:') && <div className="setting-help" style={{ marginTop: 8 }}><strong>Media description:</strong> {post.aiAnalysis}</div>}
           {Array.isArray(post.qualityReport.notes) && post.qualityReport.notes.length > 0 && <div className="setting-help">{post.qualityReport.notes.filter((note): note is string => typeof note === 'string').join(' · ')}</div>}
           <div className="setting-help" data-testid="text-generation-debug">Vision: {post.aiAnalysis && !post.aiAnalysis.startsWith('Vision failed:') ? 'OK' : 'FAIL'} | Brand voice: {profile.data?.brandVoice ? 'loaded' : 'not loaded'} | Media URL: {(post.mediaUrl || '').startsWith('/api/storage') ? 'storage' : (post.mediaUrl || '').startsWith('blob:') ? 'blob' : 'generated'} | WhatsApp button: {post.whatsappCtaUrl ? 'ready' : 'not set'}</div>
           {generationWarning && <div className="form-error" role="alert" data-testid="status-generation-warning">{generationWarning}</div>}
          <div className="settings-actions" style={{ flexWrap: 'wrap' }}>
            <button className="btn btn-secondary" type="button" disabled={!canReview || updatePost.isPending || previewTags.length < 8 || previewTags.length > 12 || !captionDraft.trim() || !ctaDraft.trim()} onClick={savePreview} data-testid="button-save-preview">Save edits <Check size={13} /></button>
            <button className="btn btn-primary" type="button" disabled={!canReview || updateStatus.isPending || updatePost.isPending || profile.isLoading || socialAccounts.isLoading || post.qualityStatus === 'BLOCKED'} onClick={() => changePostStatus('APPROVED')} data-testid="button-approve-preview">Approve <Check size={13} /></button>
             {canReview && <button className="btn btn-secondary" type="button" disabled={directActionPending || updatePost.isPending || post.qualityStatus === 'BLOCKED'} onClick={() => void scheduleAtChosenTime()} data-testid="button-schedule-preview">{directActionPending ? 'Saving…' : 'Schedule'}</button>}
             {canReview && <button className="btn btn-secondary" type="button" disabled={directActionPending || post.qualityStatus === 'BLOCKED'} onClick={() => void publishPostNow()} data-testid="button-publish-now-preview">{directActionPending ? 'Publishing…' : 'Post Now'}</button>}
            <button className="btn btn-quiet" type="button" disabled={!canReview || updateStatus.isPending} onClick={() => changePostStatus('REJECTED')} data-testid="button-reject-preview">Reject</button>
          </div>
           {directActionMessage && <p className="save-message" role="status">{directActionMessage}</p>}
          <Link className="text-link" href="/dashboard">Review on dashboard <ArrowRight size={13} /></Link>
        </article>}
      </aside>
    </div>
    {platformPickerOpen && post && <div role="dialog" aria-modal="true" aria-labelledby="create-platform-picker-title" data-testid="dialog-create-platform-picker" style={{ position: 'fixed', inset: 0, zIndex: 900, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(0,0,0,.76)' }}>
      <section className="settings-card" style={{ width: 'min(520px, 100%)' }}>
        <div className="panel-head"><h2 id="create-platform-picker-title">Choose destinations</h2><button className="btn btn-quiet" type="button" onClick={() => setPlatformPickerOpen(false)}>Cancel</button></div>
        <p className="subcopy">Choose where this post should be shared. We will assign the next 07:00, 12:30, or 19:00 EAT slot after you confirm.</p>
        <PlatformPicker selected={selectedPlatforms} onToggle={toggleSelectedPlatform} />
        <div className="setting-field full" style={{ marginTop: 14 }}><label>Connected accounts for this post</label>
          {socialAccounts.isLoading ? <span className="setting-help" role="status">Loading connected accounts…</span> : socialAccounts.isError ? <span className="form-error" role="alert">Connected accounts could not be loaded. Try again in Settings before approving.</span> : <AccountPicker accounts={socialAccounts.data || []} selected={selectedSocialAccountIds} platforms={selectedPlatforms} onToggle={toggleSelectedSocialAccount} />}
        </div>
         {selectedPlatforms.length === 0 && <p className="form-error" role="alert">Select at least one platform before confirming approval.</p>}
         {socialAccounts.data && selectedPlatformsWithoutAccounts.length > 0 && <p className="setting-help" role="status">{selectedPlatformsWithoutAccounts.map((platform) => PLATFORM_OPTIONS.find((item) => item.id === platform)?.label || platform).join(', ')} {selectedPlatformsWithoutAccounts.length === 1 ? 'has' : 'have'} no connected account and {selectedPlatformsWithoutAccounts.length === 1 ? 'will' : 'will'} be recorded as simulated until you connect one. The post can still be scheduled.</p>}
        <div className="settings-actions" style={{ marginTop: 16 }}>
           <button className="btn btn-primary" type="button" disabled={updateStatus.isPending || selectedPlatforms.length === 0 || socialAccounts.isLoading || socialAccounts.isError} onClick={confirmApproval} data-testid="button-confirm-post-approval">{updateStatus.isPending ? 'Scheduling…' : 'Confirm approval'}</button>
        </div>
      </section>
    </div>}
    {isVideoStudio && <VideoStudioTools mediaUrl={mediaUrl} mediaType={mediaType} defaultText={captionDraft} language={contentLanguage} />}
    {mediaEditorOpen && mediaUrl && mediaType && <MediaEditor
      src={mediaUrl}
      mediaType={mediaType}
      durationSeconds={durationSeconds}
      includeWhatsAppCard={Boolean(post && mediaType.startsWith('video/'))}
      onCancel={() => setMediaEditorOpen(false)}
      onSave={async (edited, editedType) => {
        await storeMedia(edited, editedType.startsWith('image/') ? 'edited-media.jpg' : 'edited-media.webm', editedType, true);
        setMediaEditorOpen(false);
      }}
    />}
  </Workspace>;
}

function AdminRoute() {
  const session = useAuthSession();
  const profile = useGetProfile({
    query: {
      queryKey: getGetProfileQueryKey(),
      enabled: Boolean(session.data?.user),
      retry: false,
    },
    request: cookieRequest,
  });

  useEffect(() => {
    const robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const priorContent = robots?.content;
    const meta = robots ?? document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    if (!robots) document.head.append(meta);
    return () => {
      if (robots) robots.content = priorContent ?? '';
      else meta.remove();
    };
  }, []);

  if (session.isLoading || (session.data?.user && profile.isLoading)) {
    return <div className="route-loading" role="status" aria-live="polite">Loading…</div>;
  }
  if (!session.data?.user || profile.data?.role !== 'admin' || profile.data.isAdmin !== true) {
    return <NotFound />;
  }
  return <Workspace><AdminHub /></Workspace>;
}

function AppRouter() {
  const [location] = useLocation();
  return <><ReferralAttribution /><AgentAttribution /><ErrorBoundary resetKey={location}><Suspense fallback={<div className="route-loading" role="status" aria-live="polite">Loading…</div>}><Switch>
    <Route path="/" component={RootRedirect} />
    <Route path="/welcome" component={RootRedirect} />
    <Route path="/onboarding" component={OnboardingRoute} />
    <Route path="/privacy"><PublicInfoRoute kind="privacy" /></Route>
    <Route path="/terms"><PublicInfoRoute kind="terms" /></Route>
    <Route path="/pricing"><PublicInfoRoute kind="pricing" /></Route>
    <Route path="/blog"><PublicInfoRoute kind="blog" /></Route>
    <Route path="/signup">{DEV_AUTH_BYPASS ? <DevModeRedirect /> : <AuthPage mode="signup" />}</Route>
    <Route path="/login">{DEV_AUTH_BYPASS ? <DevModeRedirect /> : <AuthPage mode="login" />}</Route>
    <Route path="/forgot-password" component={PasswordRecoveryRoute} />
    <Route path="/reset-password" component={PasswordRecoveryRoute} />
    <Route path="/auth/forgot-password" component={PasswordRecoveryRoute} />
    <Route path="/auth/reset-password" component={PasswordRecoveryRoute} />
    <Route path="/auth/google/callback"><GoogleOAuthCallback /></Route>
    <Route path="/auth/callback"><SupabaseAuthCallback /></Route>
    <Route path="/dashboard" component={DashboardRoute} />
    <Route path="/calendar">{DEV_AUTH_BYPASS ? <Workspace><DevWorkflowPage mode="calendar" /></Workspace> : <Workspace><Phase2Calendar /></Workspace>}</Route>
    <Route path="/posts">{DEV_AUTH_BYPASS ? <Workspace><DevWorkflowPage mode="posts" /></Workspace> : <Workspace><Phase2Posts /></Workspace>}</Route>
    <Route path="/queue">{DEV_AUTH_BYPASS ? <Workspace><DevWorkflowPage mode="posts" /></Workspace> : <Workspace><Phase2Posts mode="queue" /></Workspace>}</Route>
    <Route path="/approvals">{DEV_AUTH_BYPASS ? <Workspace><DevWorkflowPage mode="approvals" /></Workspace> : <Workspace><Phase2Approvals /></Workspace>}</Route>
    <Route path="/analytics">{DEV_AUTH_BYPASS ? <Workspace><DevWorkflowPage mode="analytics" /></Workspace> : <Workspace><Phase2Analytics /></Workspace>}</Route>
    <Route path="/leaderboard">{DEV_AUTH_BYPASS ? <Workspace><DevLeaderboardPage /></Workspace> : <Workspace><Phase2Analytics /></Workspace>}</Route>
    <Route path="/integrations"><Workspace><Phase2Integrations /></Workspace></Route>
    <Route path="/media"><Workspace><MediaLibraryPanel /></Workspace></Route>
    <Route path="/campaigns"><Workspace><CampaignsPage /></Workspace></Route>
    <Route path="/ads"><Workspace><PaidAdsDashboard /></Workspace></Route>
    <Route path="/admin" component={AdminRoute} />
    <Route path="/admin/businesses/:workspaceId">{DEV_AUTH_BYPASS ? <Workspace><DevAdminBusinessDetailPage /></Workspace> : <NotFound />}</Route>
    <Route path="/admin/businesses">{DEV_AUTH_BYPASS ? <Workspace><DevAdminBusinessesPage /></Workspace> : <NotFound />}</Route>
    <Route path="/admin/automation">{DEV_AUTH_BYPASS ? <Workspace><DevAdminAutomationPage /></Workspace> : <NotFound />}</Route>
    <Route path="/admin/settings">{DEV_AUTH_BYPASS ? <Workspace><DevAdminSettingsPage /></Workspace> : <NotFound />}</Route>
    <Route path="/admin/payments">{DEV_AUTH_BYPASS ? <Workspace><DevPaymentsAdminPage /></Workspace> : <NotFound />}</Route>
    <Route path="/agent"><Workspace><AgentDashboard /></Workspace></Route>
    <Route path="/billing">{DEV_AUTH_BYPASS ? <Workspace><DevBillingPage /></Workspace> : <Workspace><BillingPage /></Workspace>}</Route>
    <Route path="/billing/payment">{DEV_AUTH_BYPASS ? <Workspace><DevPaymentPage /></Workspace> : <NotFound />}</Route>
    <Route path="/ideas"><Workspace><IdeasPage /></Workspace></Route>
    <Route path="/flow" component={FlowWorkspacePage} />
    <Route path="/repurpose/:postId"><Workspace><RepurposePage /></Workspace></Route>
    <Route path="/editor"><Workspace><BrowserEditor /></Workspace></Route>
    <Route path="/orders"><Workspace><OrdersPage /></Workspace></Route>
    <Route path="/shop"><Workspace><ProductCatalog /></Workspace></Route>
    <Route path="/create" component={CreatePostContent} />
    <Route path="/video-studio" component={CreatePostContent} />
    <Route path="/settings">{DEV_AUTH_BYPASS ? <Workspace><DevWorkspaceSettingsPage /></Workspace> : <SettingsContent />}</Route>
    <Route component={NotFound} />
  </Switch></Suspense></ErrorBoundary></>;
}

function App() {
  return <QueryClientProvider client={queryClient}><TooltipProvider><WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}><AppRouter /></WouterRouter><Toaster /></TooltipProvider></QueryClientProvider>;
}

export default App;
