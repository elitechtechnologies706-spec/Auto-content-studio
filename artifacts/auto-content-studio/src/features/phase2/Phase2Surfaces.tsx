import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LucideIcon } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import {
  Activity, ArrowRight, BarChart3, CalendarDays, Check, CheckCircle2, Clock3,
  BadgeDollarSign, CreditCard, FileText, Instagram, LayoutDashboard, Megaphone, Plus, RefreshCw, Send,
  Search, Settings2, Shield, Sparkles, Users, Video, X, Copy, Download, Share2,
} from 'lucide-react';
import {
  getGetDashboardActivityQueryKey, getGetDashboardContentQueryKey,
  getGetDashboardSummaryQueryKey, getGetPlatformResultsQueryKey,
  getGetProfileQueryKey,
  getListSavedQueueQueryKey, getListStockAlertsQueryKey,
  getListClientPostsQueryKey, getListClientsQueryKey, getListSocialAccountsQueryKey,
  useGetDashboardActivity, useGetDashboardContent, useGetDashboardSummary,
  useGetPlatformResults, useGetProfile, useInitializeClients, useListClientPosts, useListClients,
  useListSavedQueue, useListSocialAccounts, useListStockAlerts, usePreviewSmartFollowup,
  useRecordHookFeedback, useSmartGenerate, useUpdatePost, useUpdatePostStatus,
} from '@workspace/api-client-react';
import type { Client, PlatformPublishResult, PostItem, SmartGenerateResult, SocialAccountSummary } from '@workspace/api-client-react';
import { useAuthSession } from '@/lib/auth-session';
import { SmartReminder } from '@/features/owner/OwnerFeatures';
import { PrivateMediaImage, PrivateVideoPreview } from '@/components/private-media';
import { DevDashboardHome } from '@/features/dev/DevBusinessFeatures';

const cookieRequest = { credentials: 'include' as RequestCredentials };
const initializedUsers = new Set<string>();
const navItems = [
  { path: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { path: '/calendar', label: 'Calendar', icon: CalendarDays },
  { path: '/posts', label: 'Posts', icon: FileText },
  { path: '/approvals', label: 'Approvals', icon: CheckCircle2 },
  { path: '/analytics', label: 'Analytics', icon: BarChart3 },
  { path: '/create', label: 'Studio', icon: Plus },
  { path: '/video-studio', label: 'Video Studio', icon: Video },
  { path: '/integrations', label: 'Integrations', icon: Instagram },
  { path: '/campaigns', label: 'Campaigns', icon: Megaphone },
  { path: '/billing', label: 'Billing', icon: CreditCard },
  { path: '/agent', label: 'Agent', icon: BadgeDollarSign },
  { path: '/settings', label: 'Settings', icon: Settings2 },
];
const platformChoices: PostItem['platforms'] = ['instagram', 'facebook', 'tiktok', 'linkedin', 'x'];
const SOCIAL_PLATFORM_ORDER = [
  'instagram', 'facebook', 'twitter', 'linkedin', 'tiktok',
  'youtube', 'whatsapp', 'threads', 'pinterest', 'telegram',
] as const;
type SocialConnectionCardData = {
  id: string | null;
  platform: string;
  username: string | null;
  status: string;
  configured: boolean;
};
const socialPlatformLabels: Record<string, { name: string; mark: string }> = {
  instagram: { name: 'Instagram', mark: 'IG' },
  facebook: { name: 'Facebook', mark: 'f' },
  twitter: { name: 'X / Twitter', mark: 'X' },
  linkedin: { name: 'LinkedIn', mark: 'in' },
  tiktok: { name: 'TikTok', mark: '♪' },
  youtube: { name: 'YouTube', mark: '▶' },
  whatsapp: { name: 'WhatsApp', mark: 'WA' },
  threads: { name: 'Threads', mark: '@' },
  pinterest: { name: 'Pinterest', mark: 'P' },
  telegram: { name: 'Telegram', mark: 'TG' },
};

export function useClientScope(initializeIfEmpty = false) {
  const session = useAuthSession();
  const queryClient = useQueryClient();
  const profile = useGetProfile({
    query: { queryKey: getGetProfileQueryKey(), enabled: !!session.data?.user, retry: false },
    request: cookieRequest,
  });
  const list = useListClients({
    query: { queryKey: getListClientsQueryKey(), enabled: !!session.data?.user },
    request: cookieRequest,
  });
  const initialize = useInitializeClients({ request: cookieRequest });
  const [selectedClientId, setSelectedClientId] = useState(() => {
    try { return window.localStorage.getItem('acs:selected-client') || ''; } catch { return ''; }
  });

  useEffect(() => {
    const userId = session.data?.user?.id;
    if (!initializeIfEmpty || !userId || !list.isSuccess || (list.data || []).length > 0 || initializedUsers.has(userId)) return;
    initializedUsers.add(userId);
    initialize.mutate(undefined, {
      onSuccess: () => { void queryClient.invalidateQueries({ queryKey: getListClientsQueryKey() }); },
      onError: () => { initializedUsers.delete(userId); },
    });
  }, [initializeIfEmpty, initialize, list.data, list.isSuccess, queryClient, session.data?.user?.id]);

  useEffect(() => {
    if (!list.isSuccess || (!profile.isSuccess && !profile.isError)) return;
    const allRows = list.data || [];
    const rows = profile.data?.isAdmin ? allRows : allRows.slice(0, 1);
    const valid = rows.some((client) => client.id === selectedClientId);
    if (valid) return;
    const fallback = rows[0]?.id || '';
    setSelectedClientId(fallback);
    try {
      if (fallback) window.localStorage.setItem('acs:selected-client', fallback);
      else window.localStorage.removeItem('acs:selected-client');
    } catch { /* Storage may be unavailable in private browsing. */ }
  }, [list.data, list.isSuccess, profile.data?.isAdmin, selectedClientId]);

  useEffect(() => {
    const syncSelection = () => {
      try { setSelectedClientId(window.localStorage.getItem('acs:selected-client') || ''); } catch { /* Use the in-memory selection. */ }
    };
    window.addEventListener('acs:client-changed', syncSelection);
    return () => window.removeEventListener('acs:client-changed', syncSelection);
  }, []);

  const allClients = list.data || [];
  const isAdmin = profile.data?.isAdmin === true;
  const clients = isAdmin ? allClients : allClients.slice(0, 1);
  const selectedClient = clients.find((client) => client.id === selectedClientId);
  const selectClient = (id: string) => {
    if (!clients.some((client) => client.id === id)) return;
    setSelectedClientId(id);
    try { window.localStorage.setItem('acs:selected-client', id); } catch { /* Keep in-memory selection. */ }
    window.dispatchEvent(new Event('acs:client-changed'));
  };
  return { clients, list, selectedClient, selectedClientId: selectedClient?.id || '', selectClient, isAdmin };
}

export function ClientSwitcher({ isAdmin: isAdminProp }: { isAdmin?: boolean }) {
  const queryClient = useQueryClient();
  const { clients, list, selectedClient, selectClient, isAdmin: scopeIsAdmin } = useClientScope(true);
  const isAdmin = isAdminProp ?? scopeIsAdmin;
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [niche, setNiche] = useState('');
  const [services, setServices] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    const openCreate = () => {
      if (!isAdmin) return;
      setShowCreate(true);
      setError('');
    };
    window.addEventListener('acs:add-client-requested', openCreate);
    return () => window.removeEventListener('acs:add-client-requested', openCreate);
  }, [isAdmin]);

  const createClient = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAdmin) {
      setError('Only administrators can add client workspaces.');
      return;
    }
    setError('');
    setNotice('');
    setPending(true);
    try {
      const response = await fetch('/api/clients', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          niche: niche.trim(),
          services: services.split(',').map((service) => service.trim()).filter(Boolean),
        }),
      });
      const result = await response.json() as Client & { error?: string };
      if (!response.ok) throw new Error(result.error || 'Client could not be created.');
      await queryClient.invalidateQueries();
      selectClient(result.id);
      setName('');
      setNiche('');
      setServices('');
      setShowCreate(false);
      setNotice(`${result.name} is ready. Its Brand Brain has been saved.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Client could not be created.');
    } finally {
      setPending(false);
    }
  };

  const generateWeek = async () => {
    if (!selectedClient) return;
    setError('');
    setNotice('');
    setGenerating(true);
    try {
      const response = await fetch(`/api/clients/${encodeURIComponent(selectedClient.id)}/generate-week`, {
        method: 'POST',
        credentials: 'include',
      });
      const result = await response.json() as { postsCreated?: number; error?: string };
      if (!response.ok) throw new Error(result.error || 'Weekly drafts could not be generated.');
      await queryClient.invalidateQueries();
      setNotice(`${result.postsCreated ?? 0} draft posts created for ${selectedClient.name}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Weekly drafts could not be generated.');
    } finally {
      setGenerating(false);
    }
  };

  return <div className="p2-client-switcher">
    <span className="p2-overline">Client workspace</span>
    {list.isLoading ? <span className="p2-select-loading">Loading clients…</span> : list.isError
      ? <span className="p2-select-error">Client list unavailable</span>
      : clients.length ? isAdmin
        ? <select value={selectedClient?.id || ''} onChange={(event) => selectClient(event.target.value)} aria-label="Select client workspace">
          {clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
        </select>
        : <span className="p2-select-loading" data-testid="current-business-workspace">{selectedClient?.name || clients[0]?.name}</span>
      : <span className="p2-select-loading">{list.isFetching ? 'Setting up workspace…' : 'No client workspaces'}</span>}
    <div className="p2-client-actions">
      {selectedClient && <button type="button" className="p2-button subtle" disabled={generating} onClick={() => void generateWeek()}>
        <Sparkles size={13} /> {generating ? 'Creating drafts…' : 'Generate 7 posts'}
      </button>}
      {isAdmin && <button type="button" className="p2-button subtle" onClick={() => { setShowCreate((open) => !open); setError(''); }}>{showCreate ? 'Close' : '+ Add client'}</button>}
    </div>
    {showCreate && isAdmin && <form className="p2-client-create" onSubmit={(event) => void createClient(event)}>
      <label>Business name<input required minLength={2} maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label>Business niche<input required minLength={2} maxLength={120} value={niche} onChange={(event) => setNiche(event.target.value)} placeholder="e.g. Restaurant" /></label>
      <label>Services or products<input required value={services} onChange={(event) => setServices(event.target.value)} placeholder="Separate items with commas" /></label>
      <button type="submit" className="p2-button primary" disabled={pending}>{pending ? 'Saving client…' : 'Save client and create Brand Brain'}</button>
    </form>}
    {error && <span className="p2-select-error" role="alert">{error}</span>}
    {notice && <span className="p2-select-notice" role="status">{notice}</span>}
  </div>;
}

export function Phase2NavigationLinks({ mobileOnly = false, isAdmin = false }: { mobileOnly?: boolean; isAdmin?: boolean }) {
  const [location] = useLocation();
  const session = useAuthSession();
  const agentAccess = useQuery({
    queryKey: ['owner-features'],
    enabled: !!session.data?.user,
    queryFn: async () => {
      const response = await fetch('/api/owner-features', { credentials: 'include' });
      if (!response.ok) throw new Error('Agent access could not be loaded.');
      return response.json() as Promise<{ agent: { code: string; active: boolean } | null }>;
    },
    retry: false,
  });
  const items = [
    ...navItems.filter((item) => item.path !== '/agent' || isAdmin || agentAccess.data?.agent?.active),
    ...(isAdmin ? [{ path: '/admin', label: 'Admin', icon: Shield }] : []),
  ];
  return <>
    {!mobileOnly && <nav className="p2-desktop-nav" aria-label="Workspace navigation">
      {items.map(({ path, label, icon: Icon }) =>
        <Link key={path} href={path} className={`side-link${location === path ? ' active' : ''}`} aria-current={location === path ? 'page' : undefined}><Icon size={16} />{label}</Link>)}
    </nav>}
    {mobileOnly && <nav className="p2-mobile-nav" aria-label="Mobile workspace navigation">
      {items.map(({ path, label, icon: Icon }) =>
        <Link key={path} href={path} className={location === path ? 'active' : ''} aria-current={location === path ? 'page' : undefined}><Icon size={14} /><span>{label}</span></Link>)}
    </nav>}
  </>;
}

function PageFrame({ title, intro, children, action }: { title: string; intro: string; children: ReactNode; action?: ReactNode }) {
  return <div className="p2-page">
    <header className="p2-heading"><div><span className="p2-kicker">AUTO CONTENT STUDIO / WORKSPACE</span><h1>{title}</h1><p>{intro}</p></div>{action}</header>
    {children}
  </div>;
}

function LoadingBlock({ label = 'Loading workspace data' }: { label?: string }) {
  return <div className="p2-loading" role="status" aria-label={label}><span className="p2-skeleton wide" /><span className="p2-skeleton" /><span className="p2-skeleton" /></div>;
}

function ErrorBlock({ text, retry }: { text: string; retry: () => void }) {
  return <div className="p2-error" role="alert"><span>{text}</span><button className="p2-button subtle" onClick={retry}><RefreshCw size={14} /> Retry</button></div>;
}

function EmptyBlock({ title, detail, link }: { title: string; detail: string; link?: string }) {
  return <div className="p2-empty"><span className="p2-empty-icon"><Sparkles size={18} /></span><strong>{title}</strong><p>{detail}</p>{link && <Link href={link} className="p2-button secondary">Create a post <ArrowRight size={14} /></Link>}</div>;
}

function StatusPill({ status }: { status: string }) {
  const readable = status.toLowerCase().replaceAll('_', ' ');
  return <span className={`p2-status p2-status-${status.toLowerCase()}`}>{readable}</span>;
}

function formatDate(value: string | null | undefined, time = false) {
  if (!value) return 'Not scheduled';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'Date unavailable';
  return parsed.toLocaleString('en-UG', {
    timeZone: 'Africa/Kampala', weekday: time ? undefined : 'short', month: 'short', day: 'numeric',
    ...(time ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

function PostTile({ post, client, actions }: { post: PostItem; client?: Client; actions?: React.ReactNode }) {
  return <article className="p2-post">
    <div className="p2-post-top"><span className="p2-post-client">{client?.name || 'Client post'}</span><StatusPill status={post.status} /></div>
    {post.mediaUrl && post.mediaType?.startsWith('image/') && <PrivateMediaImage className="p2-post-image" src={post.mediaUrl} alt="" />}
    {post.mediaUrl && post.mediaType?.startsWith('video/') && <PrivateVideoPreview className="p2-video-preview" src={post.mediaUrl} poster={post.thumbnailUrl || undefined} title={post.title} />}
    <h3>{post.title}</h3><p className="p2-caption">{post.caption || 'No caption added yet.'}</p>
    {!!post.hashtags.length && <p className="p2-hashtags">{post.hashtags.join(' ')}</p>}
    <div className="p2-post-meta"><span>{post.platforms.join(' · ') || 'No platform selected'}</span><span>{post.scheduledAt ? formatDate(post.scheduledAt, true) : formatDate(post.createdAt)}</span></div>
    <div className="p2-post-actions">
      <Link className="p2-button secondary" href={`/repurpose/${encodeURIComponent(post.id)}`} data-testid={`link-repurpose-post-${post.id}`}><Sparkles size={13} /> Repurpose</Link>
      {actions}
    </div>
  </article>;
}

function nextKampalaMorning() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value || 0);
  const tomorrow = new Date(Date.UTC(part('year'), part('month') - 1, part('day') + 1));
  return `${tomorrow.getUTCFullYear()}-${String(tomorrow.getUTCMonth() + 1).padStart(2, '0')}-${String(tomorrow.getUTCDate()).padStart(2, '0')}T07:00`;
}

function SchedulePostControl({ post, onScheduled }: { post: PostItem; onScheduled: () => void }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [scheduledAt, setScheduledAt] = useState(nextKampalaMorning);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setMessage('');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(scheduledAt)) {
      setError('Choose a valid Kampala date and time.');
      return;
    }
    const date = new Date(`${scheduledAt}:00+03:00`);
    if (!Number.isFinite(date.getTime()) || date <= new Date()) {
      setError('Choose a future Kampala time.');
      return;
    }
    setPending(true);
    try {
      const response = await fetch(`/api/posts/${encodeURIComponent(post.id)}/schedule`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ scheduledAt: date.toISOString(), platforms: post.platforms }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || 'The post could not be scheduled.');
      setMessage(`Scheduled for ${date.toLocaleString('en-UG', { timeZone: 'Africa/Kampala', dateStyle: 'medium', timeStyle: 'short' })} EAT.`);
      setOpen(false);
      await queryClient.invalidateQueries();
      onScheduled();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The post could not be scheduled.');
    } finally {
      setPending(false);
    }
  };
  return <div className="p2-schedule-control">
    <button type="button" className="p2-button secondary" onClick={() => { setOpen((value) => !value); setError(''); }}>{open ? 'Cancel schedule' : post.status === 'SCHEDULED' ? 'Reschedule' : 'Schedule'}</button>
    {open && <form className="p2-schedule-form" onSubmit={(event) => void submit(event)}>
      <label htmlFor={`schedule-${post.id}`}>Date and time · Kampala (EAT)</label>
      <input id={`schedule-${post.id}`} type="datetime-local" value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} required />
      <button type="submit" className="p2-button primary" disabled={pending}>{pending ? 'Saving…' : 'Confirm schedule'}</button>
      {error && <small className="p2-field-error" role="alert">{error}</small>}
    </form>}
    {message && <small className="p2-success" role="status">{message}</small>}
  </div>;
}

function PublishNowControl({ post, onPublished, alreadyPublished = false }: { post: PostItem; onPublished: () => void; alreadyPublished?: boolean }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [manualPending, setManualPending] = useState(false);
  const captionText = [post.caption || post.title, ...post.hashtags].filter(Boolean).join('\n\n');
  const publishNow = async () => {
    setPending(true);
    setMessage('');
    setError('');
    try {
      const response = await fetch(`/api/posts/${encodeURIComponent(post.id)}/publish-now`, {
        method: 'POST',
        credentials: 'include',
      });
      const result = await response.json() as PostItem & { error?: string };
      if (!response.ok) throw new Error(result.error || 'The post could not be published.');
      setMessage(result.status === 'PUBLISHED' ? 'Platform confirmed the post was published.' : result.status === 'FAILED' ? 'Automatic publishing failed. Use the manual share options below.' : 'Publishing was queued. Check status before retrying.');
      if (result.status === 'FAILED') setError('Automatic publishing failed. You can share manually and confirm after posting.');
      onPublished();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The post could not be published.');
    } finally {
      setPending(false);
    }
  };
  const copyCaption = async () => {
    try {
      await navigator.clipboard.writeText(captionText);
      setMessage('Caption copied.');
    } catch {
      setError('Clipboard access is unavailable. Select and copy the caption from the post card.');
    }
  };
  const downloadMedia = async () => {
    if (!post.mediaUrl) {
      setError('This post has no media to download.');
      return;
    }
    try {
      const response = await fetch(post.mediaUrl, { credentials: 'include' });
      if (!response.ok) throw new Error();
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = `${post.title.replace(/[^a-z0-9-_]+/gi, '-').slice(0, 60) || 'auto-content-post'}`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
      setMessage('Media downloaded. Copy the caption before sharing.');
    } catch {
      setError('Media download failed. Open the post and try downloading again.');
    }
  };
  const shareOnDevice = async () => {
    try {
      const shareData: ShareData = { title: post.title, text: captionText };
      if (post.mediaUrl && navigator.canShare) {
        const response = await fetch(post.mediaUrl, { credentials: 'include' });
        if (response.ok) {
          const file = new File([await response.blob()], 'auto-content-media', {
            type: post.mediaType || 'application/octet-stream',
          });
          if (navigator.canShare({ files: [file] })) shareData.files = [file];
        }
      }
      if (navigator.share) {
        await navigator.share(shareData);
        setMessage('Share sheet opened. Confirm below after you finish posting.');
      } else {
        await copyCaption();
        setError('This browser has no share sheet. Use the platform buttons below.');
      }
    } catch {
      setError('Sharing was cancelled or unavailable. You can still copy and download manually.');
    }
  };
  const confirmManualPost = async () => {
    setManualPending(true);
    setError('');
    try {
      const response = await fetch(`/api/posts/${encodeURIComponent(post.id)}/confirm-manual-posted`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Post status could not be saved.');
      setMessage('Marked as posted and saved to your account analytics.');
      onPublished();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Post status could not be saved.');
    } finally {
      setManualPending(false);
    }
  };
  return <div className="p2-publish-now">
    {!alreadyPublished && <button type="button" className="p2-button primary" onClick={() => void publishNow()} disabled={pending}>{pending ? 'Publishing…' : 'Publish via connected account'}</button>}
    <div className="p2-post-actions">
      <button type="button" className="p2-button secondary" onClick={() => void copyCaption()}><Copy size={13} /> Copy caption</button>
      {post.mediaUrl && <button type="button" className="p2-button secondary" onClick={() => void downloadMedia()}><Download size={13} /> Download media</button>}
      <button type="button" className="p2-button secondary" onClick={() => void shareOnDevice()}><Share2 size={13} /> Share from this device</button>
      <a className="p2-button secondary" href="https://www.tiktok.com/upload" target="_blank" rel="noreferrer">Open TikTok</a>
      <a className="p2-button secondary" href="https://www.instagram.com/" target="_blank" rel="noreferrer">Open Instagram</a>
      <a className="p2-button secondary" href={`https://wa.me/?text=${encodeURIComponent(captionText)}`} target="_blank" rel="noreferrer">Open WhatsApp</a>
      {!alreadyPublished && <button type="button" className="p2-button secondary" onClick={() => void confirmManualPost()} disabled={manualPending}>{manualPending ? 'Saving…' : 'I posted it · Save status'}</button>}
    </div>
    {message && <small className="p2-success" role="status">{message}</small>}
    {error && <small className="p2-field-error" role="alert">{error}</small>}
  </div>;
}

function ManualResultsControl({ post, onSaved }: { post: PostItem; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [values, setValues] = useState({ views: '', likes: '', comments: '', orders: '', revenueUgx: '' });
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setMessage('');
    setError('');
    try {
      const response = await fetch(`/api/posts/${encodeURIComponent(post.id)}/results`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(Object.entries(values).map(([key, value]) => [key, Number(value || 0)]))),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Results could not be saved.');
      setMessage('Real results saved to Supabase.');
      setOpen(false);
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Results could not be saved.');
    } finally {
      setPending(false);
    }
  };
  return <div className="p2-manual-results">
    <button type="button" className="p2-button secondary" onClick={() => setOpen((current) => !current)}>{open ? 'Cancel results' : 'Add real result'}</button>
    {open && <form className="p2-schedule-form" onSubmit={(event) => void submit(event)}>
      <strong>Enter results from your platform</strong>
      <div className="p2-results-inputs">
        {([
          ['views', 'Views'], ['likes', 'Likes'], ['comments', 'Comments'],
          ['orders', 'Orders'], ['revenueUgx', 'Revenue UGX'],
        ] as const).map(([key, label]) => <label key={key}>{label}<input type="number" min="0" step="1" inputMode="numeric" value={values[key]} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} /></label>)}
      </div>
      <button type="submit" className="p2-button primary" disabled={pending}>{pending ? 'Saving…' : 'Save real results'}</button>
    </form>}
    {message && <small className="p2-success" role="status">{message}</small>}
    {error && <small className="p2-field-error" role="alert">{error}</small>}
  </div>;
}

function WorkspaceDataState({ scope }: { scope: ReturnType<typeof useClientScope> }) {
  if (scope.list.isLoading) return <LoadingBlock label="Loading client workspaces" />;
  if (scope.list.isError) return <ErrorBlock text="Client workspaces could not be loaded." retry={() => void scope.list.refetch()} />;
  if (!scope.clients.length) return <EmptyBlock title="No client workspaces yet" detail="Your workspace has no client records. Refresh to check again." />;
  return null;
}

export function Phase2Dashboard() {
  const scope = useClientScope();
  const session = useAuthSession();
  const clientId = scope.selectedClientId;
  const profile = useGetProfile({ query: { queryKey: getGetProfileQueryKey(), enabled: !!clientId }, request: cookieRequest });
  const summary = useGetDashboardSummary({ clientId }, { query: { queryKey: getGetDashboardSummaryQueryKey({ clientId }), enabled: !!clientId }, request: cookieRequest });
  const content = useGetDashboardContent({ clientId }, { query: { queryKey: getGetDashboardContentQueryKey({ clientId }), enabled: !!clientId }, request: cookieRequest });
  const activity = useGetDashboardActivity({ query: { queryKey: getGetDashboardActivityQueryKey(), enabled: !!clientId && profile.data?.isAdmin === true }, request: cookieRequest });
  const results = useGetPlatformResults({ clientId }, { query: { queryKey: getGetPlatformResultsQueryKey({ clientId }), enabled: !!clientId }, request: cookieRequest });
  const accounts = useListSocialAccounts({ query: { queryKey: getListSocialAccountsQueryKey(), enabled: !!clientId }, request: cookieRequest });
  useEffect(() => {
    if (profile.data?.isAdmin !== true || window.location.hash !== '#workspace-activity' || scope.list.isLoading || scope.list.isError) return;
    const timer = window.setTimeout(() => document.getElementById('workspace-activity')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
    return () => window.clearTimeout(timer);
  }, [profile.data?.isAdmin, scope.list.isError, scope.list.isLoading, clientId]);
  if (import.meta.env.DEV && !session.data?.user) return <DevDashboardPreview />;
  if (scope.list.isLoading || scope.list.isError || (scope.list.isSuccess && !scope.clients.length)) {
    return <PageFrame title="Dashboard" intro="The pulse of your content workspace"><WorkspaceDataState scope={scope} /></PageFrame>;
  }
  const counts = summary.data;
  return <PageFrame title="Dashboard" intro={`A clear view of ${scope.selectedClient?.name || 'your client'} and what is moving.`} action={<ClientBadge name={scope.selectedClient?.name || ''} />}>
    <SmartReminder />
    {profile.data?.isLifetimeMember && <div className="lifetime-member-badge" data-testid="badge-lifetime-member"><Shield size={13} /> Lifetime member</div>}
    {scope.isAdmin && <div className="p2-client-pills" role="group" aria-label="Choose a client workspace">
      {scope.clients.map((client) => <button type="button" className={scope.selectedClientId === client.id ? 'active' : ''} aria-pressed={scope.selectedClientId === client.id} onClick={() => scope.selectClient(client.id)} key={client.id}>{client.name}</button>)}
    </div>}
      <section className="p2-welcome"><div><span className="p2-overline">KAMPALA TIME · AFRICA/KAMPALA</span><h2>Good work travels when it shows up.</h2><p>Your content, review, and publishing activity in one place.</p></div><div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
       <Link href="/create" className="p2-button primary"><Plus size={15} /> Create post</Link>
     </div></section>
     <SocialConnectionsPanel compact />
    {summary.isLoading ? <div className="p2-kpi-grid">{[0,1,2,3].map((item) => <div className="p2-kpi" key={item}><span className="p2-skeleton" /><span className="p2-skeleton wide" /></div>)}</div>
      : summary.isError ? <ErrorBlock text="Summary metrics could not be loaded." retry={() => void summary.refetch()} />
      : <section className="p2-kpi-grid" aria-label="Client content summary">
        {([
          { label: 'Awaiting approval', number: counts?.needsReview, detail: 'Your decision', icon: CheckCircle2 },
          { label: 'Scheduled', number: counts?.scheduled, detail: 'In the queue', icon: CalendarDays },
          { label: 'Published this month', number: counts?.publishedThisMonth, detail: 'This client', icon: Send },
          { label: 'Failed', number: counts?.failed, detail: 'Needs attention', icon: X },
        ] satisfies { label: string; number: number | undefined; detail: string; icon: LucideIcon }[]).map(({ label, number, detail, icon: Icon }) =>
          <article className="p2-kpi" key={label}><span className="p2-kpi-icon"><Icon size={16} /></span><span className="p2-kpi-label">{label}</span><strong>{number ?? '—'}</strong><small>{detail}</small></article>)}
      </section>}
    <ManualResultsSummary clientId={clientId} />
    <div className="p2-dashboard-grid">
      <section className="p2-panel"><div className="p2-section-head"><div><span className="p2-overline">WORK IN MOTION</span><h2>Recent posts</h2></div><Link href="/posts">All posts <ArrowRight size={13} /></Link></div>
        {content.isLoading ? <LoadingBlock /> : content.isError ? <ErrorBlock text="Recent client content could not be loaded." retry={() => void content.refetch()} />
          : (content.data?.posts || []).length ? <div className="p2-post-stack">{content.data?.posts.slice(0, 3).map((post) => <PostTile key={post.id} post={post} client={scope.selectedClient} />)}</div>
            : <EmptyBlock title="A fresh page" detail="There are no posts for this client yet." link="/create" />}
      </section>
      <aside className="p2-side-stack">
        <section className="p2-panel"><div className="p2-section-head"><div><span className="p2-overline">CONNECTED DESTINATIONS</span><h2>Social accounts</h2></div><Link href="/integrations">Manage</Link></div>
          {accounts.isLoading ? <LoadingBlock /> : accounts.isError ? <ErrorBlock text="Social accounts could not be loaded." retry={() => void accounts.refetch()} /> : accounts.data?.length
            ? <div className="p2-account-list">{accounts.data.slice(0, 4).map((account) => <AccountLine key={account.id} account={account} />)}</div>
            : <EmptyBlock title="No accounts connected" detail="Connect a social account before sending approved posts." link="/integrations" />}
        </section>
        {scope.isAdmin && <section className="p2-panel" id="workspace-activity" tabIndex={-1}><div className="p2-section-head"><div><span className="p2-overline">LATEST ACTIVITY</span><h2>Workspace activity</h2></div><Activity size={16} /></div>
          {activity.isLoading ? <LoadingBlock /> : activity.isError ? <ErrorBlock text="Activity could not be loaded." retry={() => void activity.refetch()} /> : activity.data?.length
            ? <div className="p2-activity-list">{activity.data.slice(0, 5).map((item) => <div className="p2-activity" key={item.id}><span /><div><strong>{item.message}</strong><small>{formatDate(item.createdAt, true)}</small></div></div>)}</div>
            : <div className="p2-inline-empty">No recent activity to show.</div>}
        </section>}
      </aside>
    </div>
    <section className="p2-panel p2-plan-panel"><div className="p2-section-head"><div><span className="p2-overline">CLIENT CONTENT PLAN</span><h2>{content.data?.plan?.title || 'Content direction'}</h2></div><Sparkles size={16} /></div>
      {content.isLoading ? <LoadingBlock /> : content.isError ? <ErrorBlock text="The client content plan could not be loaded." retry={() => void content.refetch()} />
        : content.data?.plan ? <><p className="p2-plan-summary">{content.data.plan.summary}</p><div className="p2-plan-items">{content.data.plan.items.slice(0, 4).map((item) => <article key={`${item.day}-${item.topic}`}><span>DAY {item.day} · {item.category}</span><strong>{item.topic}</strong><small>{item.objective}</small></article>)}</div></>
          : <div className="p2-inline-empty">No saved content plan is available for this client.</div>}
    </section>
    <section className="p2-panel p2-results-panel"><div className="p2-section-head"><div><span className="p2-overline">REAL PUBLISHING DATA</span><h2>Platform results</h2></div><Link href="/analytics">View analytics <ArrowRight size={13} /></Link></div>
      <Results data={results.data || []} loading={results.isLoading} error={results.isError} retry={() => void results.refetch()} />
    </section>
    <SmartEnginePanel clientId={clientId} />
  </PageFrame>;
}

function DevDashboardPreview() {
  return <DevDashboardHome />;
}

function SmartEnginePanel({ clientId }: { clientId: string }) {
  const queryClient = useQueryClient();
  const [topic, setTopic] = useState('');
  const [language, setLanguage] = useState<'en' | 'lg' | 'sw'>('en');
  const [generated, setGenerated] = useState<SmartGenerateResult | null>(null);
  const [followMessage, setFollowMessage] = useState('');
  const [notice, setNotice] = useState('');
  const generate = useSmartGenerate({ request: cookieRequest });
  const followup = usePreviewSmartFollowup({ request: cookieRequest });
  const feedback = useRecordHookFeedback({ request: cookieRequest });
  const stock = useListStockAlerts(
    { clientId },
    { query: { queryKey: getListStockAlertsQueryKey({ clientId }), enabled: !!clientId }, request: cookieRequest },
  );
  const savedQueue = useListSavedQueue(
    { clientId },
    { query: { queryKey: getListSavedQueueQueryKey({ clientId }), enabled: !!clientId }, request: cookieRequest },
  );

  function submitSmartPost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanTopic = topic.trim();
    if (!cleanTopic) return;
    setNotice('');
    generate.mutate(
      { data: { clientId, topic: cleanTopic, language } },
      {
        onSuccess: (post) => {
          setGenerated(post);
          setNotice('Draft saved. Review it before approval.');
          void queryClient.invalidateQueries({ queryKey: getListClientPostsQueryKey(clientId) });
          void queryClient.invalidateQueries({ queryKey: getGetDashboardContentQueryKey({ clientId }) });
          void queryClient.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey({ clientId }) });
          void savedQueue.refetch();
        },
        onError: (error) => setNotice(error instanceof Error ? error.message : 'The draft could not be generated.'),
      },
    );
  }

  function submitFollowup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = followMessage.trim();
    if (!message) return;
    setNotice('');
    followup.mutate(
      { data: { message } },
      { onError: (error) => setNotice(error instanceof Error ? error.message : 'Follow-up preview could not be created.') },
    );
  }

  function submitFeedback(result: 'effective' | 'not_effective') {
    if (!generated) return;
    setNotice('');
    feedback.mutate(
      { data: { contentPieceId: generated.id, result } },
      {
        onSuccess: () => setNotice('Feedback saved. Future hook ranking will use this owner-marked result.'),
        onError: (error) => setNotice(error instanceof Error ? error.message : 'Hook feedback could not be saved.'),
      },
    );
  }

  return <section className="p2-panel p2-smart-engine" aria-labelledby="smart-engine-heading">
    <div className="p2-section-head">
      <div><span className="p2-overline">CLIENT-SCOPED CONTENT TOOLS</span><h2 id="smart-engine-heading">Smart Engine</h2></div>
      <Sparkles size={16} />
    </div>
    <p className="p2-plan-summary">Use saved product facts, the selected client’s profile, and owner feedback. Prices, stock, urgency, and customer claims are never invented.</p>
    <form className="p2-smart-form" onSubmit={submitSmartPost}>
      <label className="p2-field"><span>Post topic</span><input value={topic} maxLength={200} onChange={(event) => setTopic(event.target.value)} placeholder="What should this client post about?" required /></label>
      <label className="p2-field"><span>Caption language</span>
        <select value={language} onChange={(event) => setLanguage(event.target.value as 'en' | 'lg' | 'sw')}>
          <option value="en">English</option><option value="lg">Luganda</option><option value="sw">Swahili</option>
        </select>
      </label>
      <button className="p2-button primary" type="submit" disabled={generate.isPending || !topic.trim()}>
        <Sparkles size={14} /> {generate.isPending ? 'Saving draft…' : 'Smart Generate'}
      </button>
    </form>
    {generate.isError && <div className="p2-error" role="alert">{generate.error instanceof Error ? generate.error.message : 'The draft could not be generated.'}</div>}
    {generated && <article className="p2-smart-result">
      <div className="p2-section-head"><div><span className="p2-overline">SAVED {generated.status}</span><h3>{generated.title}</h3></div><Link href="/posts" className="p2-button subtle">Open posts <ArrowRight size={13} /></Link></div>
      <p>{generated.caption}</p>
      {!!generated.hashtags?.length && <small>{generated.hashtags.join(' ')}</small>}
      <div className="p2-smart-meta">
        <span>{generated.smartEngine.stockStatus === 'out_of_stock' ? 'Confirmed out of stock · human review' : generated.smartEngine.stockStatus === 'in_stock' ? 'Saved stock record found' : 'Stock not tracked'}</span>
        <span>{generated.smartEngine.hooks.length} hook options · {generated.smartEngine.hooks.reduce((sum, hook) => sum + hook.feedbackCount, 0)} owner feedback records</span>
      </div>
      <div className="p2-toolbar-actions">
        <button type="button" className="p2-button secondary" disabled={feedback.isPending || generated.smartEngine.selectedHookId === 'none'} onClick={() => submitFeedback('effective')}>Worked</button>
        <button type="button" className="p2-button subtle" disabled={feedback.isPending || generated.smartEngine.selectedHookId === 'none'} onClick={() => submitFeedback('not_effective')}>Didn’t work</button>
      </div>
    </article>}
    {notice && <p className="p2-inline-empty" role="status">{notice}</p>}
    <div className="p2-smart-grid">
      <form className="p2-smart-subpanel" onSubmit={submitFollowup}>
        <strong><Clock3 size={14} /> Smart Follow-up Test</strong>
        <label className="p2-field"><span>Customer message</span><textarea value={followMessage} maxLength={1000} onChange={(event) => setFollowMessage(event.target.value)} placeholder="Paste a customer question to preview a response" required /></label>
        <button className="p2-button secondary" type="submit" disabled={followup.isPending || !followMessage.trim()}>{followup.isPending ? 'Preparing…' : 'Preview follow-up'}</button>
        {followup.data && <div className="p2-inline-empty"><strong>{followup.data.when}</strong><p>{followup.data.message}</p><small>Preview only. Nothing is sent.</small></div>}
      </form>
      <div className="p2-smart-subpanel">
        <strong><CheckCircle2 size={14} /> Stock Alerts</strong>
        {stock.isLoading ? <LoadingBlock label="Checking saved product stock" /> : stock.isError ? <ErrorBlock text="Stock alerts could not be loaded." retry={() => void stock.refetch()} />
          : stock.data?.length ? <ul>{stock.data.map((item) => <li key={item.productId}>{item.clientName ? `${item.clientName} · ` : ''}{item.productName} is marked out of stock.</li>)}</ul>
            : <p className="p2-inline-empty">No products are confirmed out of stock. Untracked stock is not treated as available.</p>}
        <strong><FileText size={14} /> Saved publishing queue</strong>
        {savedQueue.isLoading ? <LoadingBlock label="Loading approved and scheduled posts" /> : savedQueue.isError ? <ErrorBlock text="Saved queue could not be loaded." retry={() => void savedQueue.refetch()} />
          : <p className="p2-inline-empty">{savedQueue.data?.length ?? 0} approved or scheduled posts for this client. <Link href="/calendar">Open calendar <ArrowRight size={12} /></Link></p>}
      </div>
    </div>
  </section>;
}

function ClientBadge({ name }: { name: string }) {
  return <div className="p2-client-badge"><Users size={14} /><span>{name}</span></div>;
}

function AccountLine({ account }: { account: SocialAccountSummary }) {
  return <div className="p2-account-line"><span className={`p2-platform-mark ${account.platform}`}>{account.platform.slice(0, 1).toUpperCase()}</span><span><strong>{account.accountName}</strong><small>{account.platform}</small></span><StatusPill status={account.status.toUpperCase()} /></div>;
}

function Results({ data, loading, error, retry }: { data: PlatformPublishResult[]; loading: boolean; error: boolean; retry: () => void }) {
  if (loading) return <LoadingBlock />;
  if (error) return <ErrorBlock text="Platform results could not be loaded." retry={retry} />;
  if (!data.length) return <div className="p2-inline-empty">No publishing results have been returned yet.</div>;
  return <div className="p2-results-table"><div className="p2-results-row header"><span>Post / Platform</span><span>Reach</span><span>Views</span><span>Likes</span><span>Comments</span><span>Updated</span></div>
    {data.slice(0, 7).map((item) => <div className="p2-results-row" key={item.id}><span><strong>{item.title || 'Published post'}</strong><small>{item.platform || 'Platform'} · {item.insightsStatus.replaceAll('_', ' ')}</small></span><b>{item.reach ?? '—'}</b><b>{item.views ?? '—'}</b><b>{item.likes ?? '—'}</b><b>{item.comments ?? '—'}</b><small>{formatDate(item.metricsCheckedAt || item.createdAt)}</small></div>)}
  </div>;
}

type ManualResultsSummaryData = {
  views: number;
  likes: number;
  comments: number;
  orders: number;
  revenueUgx: number;
  todayRevenueUgx: number;
  postCount: number;
  revenuePerPostUgx: number;
  whatWorked: { title: string; views: number; orders: number; revenueUgx: number } | null;
};

function ManualResultsSummary({ clientId }: { clientId?: string }) {
  const summary = useQuery({
    queryKey: ['manual-results-summary', clientId],
    enabled: Boolean(clientId),
    queryFn: async () => {
      const url = new URL('/api/analytics/manual-summary', window.location.origin);
      if (clientId) url.searchParams.set('clientId', clientId);
      const response = await fetch(url, cookieRequest);
      if (!response.ok) throw new Error('Manual results are not available right now.');
      return await response.json() as ManualResultsSummaryData;
    },
  });
  if (summary.isLoading) return null;
  if (summary.isError) return <div className="p2-inline-empty" role="status">Results are not synced right now. Your saved posts are unchanged.</div>;
  const data = summary.data;
  if (!data || !data.postCount) return <div className="p2-inline-empty">No results yet — mark a post as posted, then add real results from its platform.</div>;
  return <section className="p2-panel p2-manual-summary">
    <div className="p2-section-head"><div><span className="p2-overline">OWNER-REPORTED RESULTS</span><h2>Sales from your posts</h2></div><Link href="/analytics">Analytics <ArrowRight size={13} /></Link></div>
    <div className="p2-kpi-grid">
      <article className="p2-kpi"><span className="p2-kpi-label">Money today</span><strong>{new Intl.NumberFormat('en-UG').format(data.todayRevenueUgx)} UGX</strong></article>
      <article className="p2-kpi"><span className="p2-kpi-label">Money per post</span><strong>{new Intl.NumberFormat('en-UG').format(data.revenuePerPostUgx)} UGX</strong></article>
      <article className="p2-kpi"><span className="p2-kpi-label">Real views recorded</span><strong>{new Intl.NumberFormat('en-UG').format(data.views)}</strong></article>
    </div>
    {data.whatWorked && <p className="p2-inline-empty"><strong>What worked:</strong> “{data.whatWorked.title}” · {data.whatWorked.views.toLocaleString()} views · {data.whatWorked.orders} orders · {new Intl.NumberFormat('en-UG').format(data.whatWorked.revenueUgx)} UGX</p>}
    <small className="p2-caption">Values are entered by you from platform insights; nothing is estimated.</small>
  </section>;
}

export function Phase2Posts({ mode = 'all' }: { mode?: 'all' | 'queue' | 'approvals' }) {
  const scope = useClientScope();
  const clientId = scope.selectedClientId;
  const posts = useListClientPosts(clientId, { query: { queryKey: getListClientPostsQueryKey(clientId), enabled: !!clientId, refetchInterval: 30000 }, request: cookieRequest });
  const [search, setSearch] = useState('');
  const modeConfig = {
    all: { title: 'Posts', intro: 'Every draft, review, and published story for this client.', filter: () => true },
    queue: { title: 'Queue', intro: 'Approved content waiting for its scheduled moment.', filter: (post: PostItem) => post.status === 'SCHEDULED' || post.status === 'APPROVED' },
    approvals: { title: 'Approvals', intro: 'Review content before it moves toward publishing.', filter: (post: PostItem) => post.status === 'AWAITING_APPROVAL' },
  }[mode];
  const filtered = useMemo(() => (posts.data || []).filter(modeConfig.filter).filter((post) => `${post.title} ${post.caption || ''} ${post.hashtags.join(' ')}`.toLowerCase().includes(search.trim().toLowerCase())), [posts.data, modeConfig.filter, search]);
  if (scope.list.isLoading || (scope.list.isSuccess && !scope.clients.length)) return <PageFrame title={modeConfig.title} intro={modeConfig.intro}><WorkspaceDataState scope={scope} /></PageFrame>;
  return <PageFrame title={modeConfig.title} intro={modeConfig.intro} action={<ClientBadge name={scope.selectedClient?.name || ''} />}>
    {mode === 'all' && <label className="p2-post-search" htmlFor="posts-search"><Search size={17} /><input id="posts-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search posts, captions, or hashtags" aria-label="Search posts" data-testid="input-post-search" />{search && <button type="button" onClick={() => setSearch('')} aria-label="Clear post search" data-testid="clear-post-search">Clear</button>}</label>}
    {posts.isLoading ? <LoadingBlock /> : posts.isError ? <ErrorBlock text="Posts could not be loaded for this client." retry={() => void posts.refetch()} />
      : filtered.length ? <div className="p2-post-grid">{filtered.map((post) => <PostTile key={post.id} post={post} client={scope.selectedClient} actions={<>{mode === 'approvals' && <Link className="p2-button secondary" href="/approvals">Review actions <ArrowRight size={13} /></Link>}{['DRAFT', 'REVIEW', 'APPROVED', 'SCHEDULED'].includes(post.status) && <SchedulePostControl post={post} onScheduled={() => void posts.refetch()} />}{['APPROVED', 'SCHEDULED'].includes(post.status) && <PublishNowControl post={post} onPublished={() => void posts.refetch()} />}{post.status === 'PUBLISHED' && <PublishNowControl post={post} onPublished={() => void posts.refetch()} alreadyPublished />}<ManualResultsControl post={post} onSaved={() => void posts.refetch()} /></>} />)}</div>
        : <EmptyBlock title={mode === 'approvals' ? 'Nothing waiting for your review' : mode === 'queue' ? 'Queue is clear' : 'No posts for this client'} detail={mode === 'all' ? 'Create a post for this client to begin.' : 'When client posts enter this stage, they will appear here.'} link="/create" />}
  </PageFrame>;
}

const pipeline = [
  'Business context', 'Audience & objective', 'Topic selection', 'Brand voice', 'Content angle', 'Caption draft', 'Hashtag set',
  'Visual direction', 'Media preparation', 'Quality review', 'WhatsApp CTA', 'Human approval', 'Destination selection', 'Local-time schedule',
];

export function CreatePipeline() {
  return <section className="p2-pipeline" aria-label="The 14-step content pipeline"><div className="p2-section-head"><div><span className="p2-overline">THE WORKFLOW</span><h2>From idea to the right moment</h2></div><span className="p2-step-count">14 steps · your approval stays in control</span></div>
    <ol>{pipeline.map((step, index) => <li key={step}><span>{String(index + 1).padStart(2, '0')}</span><strong>{step}</strong></li>)}</ol>
  </section>;
}

export function Phase2Calendar() {
  const scope = useClientScope();
  const clientId = scope.selectedClientId;
  const posts = useListClientPosts(clientId, { query: { queryKey: getListClientPostsQueryKey(clientId), enabled: !!clientId, refetchInterval: 30000 }, request: cookieRequest });
  const [weekOffset, setWeekOffset] = useState(0);
  const [monthOffset, setMonthOffset] = useState(0);
  const [calendarMode, setCalendarMode] = useState<'week' | 'month'>('week');
  const week = useMemo(() => {
    const localParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const value = (type: string) => Number(localParts.find((part) => part.type === type)?.value || 0);
    const start = new Date(Date.UTC(value('year'), value('month') - 1, value('day') + weekOffset * 7));
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    return Array.from({ length: 7 }, (_, index) => { const date = new Date(start); date.setUTCDate(start.getUTCDate() + index); return date; });
  }, [weekOffset]);
  const monthDays = useMemo(() => {
    const localParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const value = (type: string) => Number(localParts.find((part) => part.type === type)?.value || 0);
    const first = new Date(Date.UTC(value('year'), value('month') - 1 + monthOffset, 1));
    const startOffset = (first.getUTCDay() + 6) % 7;
    const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    const cells: Array<Date | null> = Array.from({ length: startOffset }, () => null);
    for (let day = 1; day <= count; day += 1) cells.push(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), day)));
    while (cells.length % 7) cells.push(null);
    return { first, cells };
  }, [monthOffset]);
  const calendarPosts = (posts.data || []).filter((post) => !Number.isNaN(new Date(post.scheduledAt || post.createdAt).getTime()));
  const postsByDate = (day: Date) => calendarPosts.filter((post) => {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(post.scheduledAt || post.createdAt));
    const key = parts.filter((part) => ['year','month','day'].includes(part.type)).map((part) => part.value).join('-');
    const dayKey = `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, '0')}-${String(day.getUTCDate()).padStart(2, '0')}`;
    return key === dayKey;
  });
  const dateKey = (day: Date) => `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, '0')}-${String(day.getUTCDate()).padStart(2, '0')}`;
  const isBestTimeSlot = (post: PostItem) => {
    if (!post.scheduledAt) return false;
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Kampala', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(post.scheduledAt));
    const hour = Number(parts.find((part) => part.type === 'hour')?.value || -1);
    const minute = Number(parts.find((part) => part.type === 'minute')?.value || -1);
    return (hour === 7 && minute === 0) || (hour === 12 && minute === 30) || (hour === 19 && minute === 0);
  };
  if (scope.list.isLoading || (scope.list.isSuccess && !scope.clients.length)) return <PageFrame title="Calendar" intro="Scheduled moments in Kampala time"><WorkspaceDataState scope={scope} /></PageFrame>;
  return <PageFrame title="Calendar" intro={`Scheduled content for ${scope.selectedClient?.name || 'this client'} · Africa/Kampala`} action={<ClientBadge name={scope.selectedClient?.name || ''} />}>
    <div className="p2-calendar-toolbar"><div><span className="p2-overline">{calendarMode === 'week' ? 'WEEK OF' : 'MONTH VIEW'}</span><strong>{calendarMode === 'week' ? week[0].toLocaleDateString('en-UG', { timeZone: 'Africa/Kampala', month: 'long', day: 'numeric' }) : monthDays.first.toLocaleDateString('en-UG', { timeZone: 'Africa/Kampala', month: 'long', year: 'numeric' })}</strong></div><div className="p2-toolbar-actions"><button className={`p2-button ${calendarMode === 'week' ? 'primary' : 'subtle'}`} onClick={() => setCalendarMode('week')}>Week</button><button className={`p2-button ${calendarMode === 'month' ? 'primary' : 'subtle'}`} onClick={() => setCalendarMode('month')}>Month</button><button className="p2-button subtle" onClick={() => calendarMode === 'week' ? setWeekOffset((value) => value - 1) : setMonthOffset((value) => value - 1)}>Previous</button><button className="p2-button subtle" onClick={() => { setWeekOffset(0); setMonthOffset(0); }}>Today</button><button className="p2-button subtle" onClick={() => calendarMode === 'week' ? setWeekOffset((value) => value + 1) : setMonthOffset((value) => value + 1)}>Next</button></div></div>
    {posts.isLoading ? <LoadingBlock /> : posts.isError ? <ErrorBlock text="Calendar posts could not be loaded." retry={() => void posts.refetch()} />
       : !calendarPosts.length ? <EmptyBlock title="Nothing on this week's calendar" detail="Drafts, scheduled posts, published posts, and failures appear here by their saved date." link="/create" />
         : calendarMode === 'month' ? <div className="p2-month-calendar">
           <div className="p2-month-weekdays">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => <span key={day}>{day}</span>)}</div>
           <div className="p2-month-grid">{monthDays.cells.map((day, index) => day
             ? <section className="p2-month-day" key={dateKey(day)}>
                 <header><strong>{day.getUTCDate()}</strong><Link aria-label={`Create a post for ${dateKey(day)}`} href={`/create?date=${dateKey(day)}`}><Plus size={13} /> Add</Link></header>
                 <div className="p2-month-posts">{postsByDate(day).map((post) => <Link key={post.id} className={`p2-month-post status-${post.status.toLowerCase()}`} href="/posts"><span>{post.scheduledAt ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kampala', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(post.scheduledAt)) : post.status}</span><strong>{post.title}</strong></Link>)}</div>
               </section>
             : <span className="p2-month-day is-empty" key={`empty-${index}`} />)}</div>
         </div> : <div className="p2-calendar">
          {week.map((day) => {
             const dayPosts = postsByDate(day);
            return <section className="p2-day" key={day.toISOString()}><header><span>{day.toLocaleDateString('en-UG', { timeZone: 'Africa/Kampala', weekday: 'short' })}</span><strong>{day.toLocaleDateString('en-UG', { timeZone: 'Africa/Kampala', day: '2-digit' })}</strong></header>
              {[['07:00', 7, 0], ['12:30', 12, 30], ['19:00', 19, 0]].map(([slot, hour, minute]) => {
                  const items = dayPosts.filter((post) => {
                    if (!post.scheduledAt) return false;
                    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kampala', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(post.scheduledAt));
                    return Number(parts.find((part) => part.type === 'hour')?.value) === hour
                      && Number(parts.find((part) => part.type === 'minute')?.value) === minute;
                  });
                 return <div className="p2-slot" key={String(slot)}><span>{slot}</span>{items.length ? items.map((item) => <Link key={item.id} href="/posts" className="p2-slot-post"><strong>{item.title}</strong><small>{item.status} · {item.platforms.join(' · ')}</small></Link>) : <span className="p2-slot-open">Available</span>}</div>;
              })}
                {dayPosts.filter((post) => !isBestTimeSlot(post)).map((post) => <Link className="p2-unslotted" href="/posts" key={post.id}><StatusPill status={post.status} /> <strong>{formatDate(post.scheduledAt || post.createdAt, true)}</strong> {post.title}</Link>)}
            </section>;
          })}
        </div>}
     <p className="p2-calendar-note"><Clock3 size={14} /> Use Schedule on a draft or add a post to a day. All dates and times are shown in Africa/Kampala (EAT).</p>
  </PageFrame>;
}

function ApprovalCard({ post, client, accounts, onRefresh }: { post: PostItem; client?: Client; accounts: SocialAccountSummary[]; onRefresh: () => void }) {
  const queryClient = useQueryClient();
  const updateStatus = useUpdatePostStatus({ request: cookieRequest });
  const updatePost = useUpdatePost({ request: cookieRequest });
  const [editOpen, setEditOpen] = useState(false);
  const [caption, setCaption] = useState(post.caption || '');
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const [destinationsOpen, setDestinationsOpen] = useState(false);
  const [platforms, setPlatforms] = useState<PostItem['platforms']>(post.platforms || []);
  const [accountIds, setAccountIds] = useState<string[]>(post.socialAccountIds ?? []);
  const [accountSelectionChanged, setAccountSelectionChanged] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: getListClientPostsQueryKey(post.clientId || '') });
    void queryClient.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey({ clientId: post.clientId || '' }) });
    void queryClient.invalidateQueries({ queryKey: getGetDashboardContentQueryKey({ clientId: post.clientId || '' }) });
    onRefresh();
  };
  const performStatus = (status: 'APPROVED' | 'REJECTED' | 'REQUEST_CHANGES', changeNote?: string) => {
    setError(''); setMessage('');
    updateStatus.mutate({ id: post.id, data: { status, ...(changeNote ? { changeNote } : {}), platforms, ...(post.socialAccountIds === null && !accountSelectionChanged ? {} : { socialAccountIds: accountIds }) } }, {
      onSuccess: () => { setMessage(status === 'APPROVED' ? 'Approved and moved forward.' : status === 'REJECTED' ? 'Post rejected.' : 'Changes requested.'); invalidate(); },
      onError: () => setError('That review action could not be saved. Try again.'),
    });
  };
  const requestChanges = () => {
    if (note.trim().length < 3) { setNoteError('Add a short note (at least 3 characters).'); return; }
    setNoteError(''); performStatus('REQUEST_CHANGES', note.trim());
  };
  const saveEdit = (event: FormEvent) => {
    event.preventDefault();
    updatePost.mutate({ id: post.id, data: { caption } }, {
      onSuccess: () => { setEditOpen(false); setMessage('Caption updated.'); invalidate(); },
      onError: () => setError('Caption could not be saved. Try again.'),
    });
  };
  const changeRequest = typeof post.qualityReport.changeRequest === 'string' ? post.qualityReport.changeRequest : '';
  return <article className="p2-approval-card"><PostTile post={post} client={client} />
    {changeRequest && <p className="p2-change-request"><strong>Requested changes:</strong> {changeRequest}</p>}
    <div className="p2-approval-controls">
      <div className="p2-approval-actions">
        <button className="p2-button secondary" onClick={() => { setCaption(post.caption || ''); setEditOpen(true); }}><FileText size={14} /> Edit</button>
        <button className="p2-button primary" onClick={() => setDestinationsOpen((value) => !value)} disabled={updateStatus.isPending}><Check size={14} /> Approve</button>
        <button className="p2-button danger" onClick={() => performStatus('REJECTED')} disabled={updateStatus.isPending}><X size={14} /> Reject</button>
      </div>
      {destinationsOpen && <div className="p2-destination-box"><strong>Keep the selected publishing destinations</strong>
        {post.socialAccountIds === null && !accountSelectionChanged && <small>Using the saved default destination selection.</small>}
        <span className="p2-overline">Platforms</span>
        <div className="p2-choice-list">{platformChoices.map((platform) => <label key={platform}><input type="checkbox" checked={platforms.includes(platform)} onChange={() => {
          const next = platforms.includes(platform) ? platforms.filter((item) => item !== platform) : [...platforms, platform];
          setPlatforms(next);
          if (post.socialAccountIds !== null) {
            setAccountSelectionChanged(true);
            setAccountIds((items) => items.filter((id) => accounts.some((account) => account.id === id && next.includes(account.platform as (typeof next)[number]))));
          }
        }} />{platform}</label>)}</div>
        {accounts.filter((account) => account.status === 'connected' && platforms.includes(account.platform as (typeof platforms)[number])).length ? <div className="p2-choice-list">{accounts.filter((account) => account.status === 'connected' && platforms.includes(account.platform as (typeof platforms)[number])).map((account) => <label key={account.id}><input type="checkbox" checked={accountIds.includes(account.id)} onChange={() => { setAccountSelectionChanged(true); setAccountIds((items) => items.includes(account.id) ? items.filter((id) => id !== account.id) : [...items, account.id]); }} />{account.accountName} · {account.platform}</label>)}</div> : <small>No connected account is available for these platforms. You can still use saved destination defaults.</small>}
        <button className="p2-button primary" onClick={() => { performStatus('APPROVED'); setDestinationsOpen(false); }} disabled={updateStatus.isPending}>Approve with these destinations</button>
      </div>}
      <div className="p2-request-box"><label htmlFor={`change-${post.id}`}>Request changes</label><div><input id={`change-${post.id}`} value={note} onChange={(event) => setNote(event.target.value)} placeholder="A short note for the next edit" maxLength={1000} /><button className="p2-button secondary" onClick={requestChanges} disabled={updateStatus.isPending}>Send note</button></div>{noteError && <small className="p2-field-error">{noteError}</small>}</div>
      {message && <p className="p2-success" role="status">{message}</p>}{error && <p className="p2-field-error" role="alert">{error}</p>}
    </div>
    {editOpen && <div className="p2-modal-backdrop" role="presentation"><form className="p2-modal" onSubmit={saveEdit} aria-label="Edit post caption"><button className="p2-modal-close" type="button" onClick={() => setEditOpen(false)} aria-label="Close edit"><X size={18} /></button><span className="p2-overline">POST EDITOR</span><h2>Refine the caption</h2><label htmlFor={`caption-${post.id}`}>Caption</label><textarea id={`caption-${post.id}`} value={caption} onChange={(event) => setCaption(event.target.value)} required maxLength={5000} /><div className="p2-modal-actions"><button className="p2-button subtle" type="button" onClick={() => setEditOpen(false)}>Cancel</button><button className="p2-button primary" disabled={updatePost.isPending}>{updatePost.isPending ? 'Saving…' : 'Save changes'}</button></div></form></div>}
  </article>;
}

export function Phase2Approvals() {
  const scope = useClientScope();
  const clientId = scope.selectedClientId;
  const posts = useListClientPosts(clientId, { query: { queryKey: getListClientPostsQueryKey(clientId), enabled: !!clientId, refetchInterval: 30000 }, request: cookieRequest });
  const accounts = useListSocialAccounts({ query: { queryKey: getListSocialAccountsQueryKey(), enabled: !!clientId }, request: cookieRequest });
  if (scope.list.isLoading || (scope.list.isSuccess && !scope.clients.length)) return <PageFrame title="Approvals" intro="Your decision comes before publishing"><WorkspaceDataState scope={scope} /></PageFrame>;
  return <PageFrame title="Approvals" intro="Review each client post before it moves toward publishing." action={<ClientBadge name={scope.selectedClient?.name || ''} />}>
    {posts.isLoading ? <LoadingBlock /> : posts.isError ? <ErrorBlock text="Approval posts could not be loaded." retry={() => void posts.refetch()} /> : (() => {
      const pending = (posts.data || []).filter((post) => post.status === 'AWAITING_APPROVAL');
      return pending.length ? <div className="p2-approval-grid">{pending.map((post) => <ApprovalCard key={post.id} post={post} client={scope.selectedClient} accounts={accounts.data || []} onRefresh={() => void posts.refetch()} />)}</div>
        : <EmptyBlock title="All clear for now" detail="There are no posts waiting for approval in this client workspace." link="/posts" />;
    })()}
  </PageFrame>;
}

export function Phase2Analytics() {
  const scope = useClientScope();
  const results = useGetPlatformResults({ clientId: scope.selectedClientId }, { query: { queryKey: getGetPlatformResultsQueryKey({ clientId: scope.selectedClientId }), enabled: !!scope.selectedClientId }, request: cookieRequest });
  if (scope.list.isLoading || (scope.list.isSuccess && !scope.clients.length)) return <PageFrame title="Analytics" intro="Measured from published content"><WorkspaceDataState scope={scope} /></PageFrame>;
  const total = (key: 'reach' | 'views' | 'likes' | 'comments') => (results.data || []).reduce((sum, row) => sum + (row[key] || 0), 0);
  return <PageFrame title="Analytics" intro={`Real platform insights returned for ${scope.selectedClient?.name || 'this client'}.`} action={<ClientBadge name={scope.selectedClient?.name || ''} />}>
    {results.isLoading ? <LoadingBlock /> : results.isError ? <ErrorBlock text="Analytics could not be loaded." retry={() => void results.refetch()} /> : results.data?.length
      ? <>
        <div className="p2-analytics-highlight"><div><span className="p2-overline">RECORDED PERFORMANCE</span><h2>What landed with your audience</h2><p>Only metrics returned by connected platforms are included. Unsupported or unavailable values stay blank.</p></div><BarChart3 size={34} /></div>
        <div className="p2-kpi-grid p2-analytics-kpis">{[['Reach', total('reach')], ['Views', total('views')], ['Likes', total('likes')], ['Comments', total('comments')]].map(([label, value]) => <article className="p2-kpi" key={String(label)}><span className="p2-kpi-label">{label}</span><strong>{Number(value).toLocaleString()}</strong><small>Returned insight values</small></article>)}</div>
        <section className="p2-panel"><div className="p2-section-head"><div><span className="p2-overline">BY PUBLICATION</span><h2>Post results</h2></div></div><Results data={results.data || []} loading={false} error={false} retry={() => void results.refetch()} /></section>
      </>
      : <EmptyBlock title="Insights arrive after publishing" detail="There are no platform metric records available yet. Once connected platforms return results, they will appear here." />}
  </PageFrame>;
}

export function SocialConnectionsPanel({ compact = false }: { compact?: boolean }) {
  const queryClient = useQueryClient();
  const accounts = useQuery({
    queryKey: ['social-connection-cards'],
    queryFn: async () => {
      const response = await fetch('/api/accounts', cookieRequest);
      if (!response.ok) throw new Error('Unable to load account status.');
      return await response.json() as SocialConnectionCardData[];
    },
    refetchInterval: 30_000,
    retry: false,
  });
  const [checking, setChecking] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [checkResults, setCheckResults] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('social') === 'connected') {
      const platform = params.get('platform');
      setMessage(`${socialPlatformLabels[platform || '']?.name || 'Social account'} connected.`);
      void queryClient.invalidateQueries({ queryKey: ['social-connection-cards'] });
      void queryClient.invalidateQueries({ queryKey: getListSocialAccountsQueryKey() });
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`);
    } else if (params.get('social') === 'error') {
      setMessage(params.get('error') === 'access_denied'
        ? 'Connection cancelled. You can try again when ready.'
        : 'Could not connect this account. Check its setup and try again.');
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash}`);
    }
  }, [queryClient]);

  async function checkAccount(platform: string) {
    setChecking((current) => ({ ...current, [platform]: true }));
    setMessage('');
    try {
      const response = await fetch(`/api/${encodeURIComponent(platform)}/test`, cookieRequest);
      const data = await response.json().catch(() => ({})) as { result?: string; statusCode?: number | null };
      setCheckResults((previous) => ({
        ...previous,
        [platform]: `${data.result === 'PASS' ? 'PASS' : 'FAIL'}${data.statusCode ? ` · HTTP ${data.statusCode}` : ''}`,
      }));
    } catch {
      setCheckResults((previous) => ({ ...previous, [platform]: 'FAIL' }));
    } finally {
      setChecking((current) => ({ ...current, [platform]: false }));
    }
  }

  async function disconnectAccount(id: string) {
    setMessage('');
    try {
      const response = await fetch(`/api/accounts/${encodeURIComponent(id)}/disconnect`, {
        method: 'POST',
        ...cookieRequest,
      });
      if (!response.ok) throw new Error('Disconnect failed.');
      setMessage('Account disconnected.');
      await queryClient.invalidateQueries({ queryKey: ['social-connection-cards'] });
      await queryClient.invalidateQueries({ queryKey: getListSocialAccountsQueryKey() });
    } catch {
      setMessage('Could not disconnect this account. Please retry.');
    }
  }

  async function saveManual(platform: 'whatsapp' | 'telegram', event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const payload = platform === 'whatsapp'
      ? {
          phoneNumberId: String(values.get('phoneNumberId') || ''),
          accessToken: String(values.get('accessToken') || ''),
          businessName: String(values.get('businessName') || ''),
        }
      : {
          botToken: String(values.get('botToken') || ''),
          chatId: String(values.get('chatId') || ''),
          businessName: String(values.get('businessName') || ''),
        };
    setSaving((current) => ({ ...current, [platform]: true }));
    setMessage('');
    try {
      const response = await fetch(`/api/accounts/${platform}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Connection could not be verified.');
      form.reset();
      setMessage(`${socialPlatformLabels[platform].name} connected.`);
      await queryClient.invalidateQueries({ queryKey: ['social-connection-cards'] });
      await queryClient.invalidateQueries({ queryKey: getListSocialAccountsQueryKey() });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Connection could not be verified.');
    } finally {
      setSaving((current) => ({ ...current, [platform]: false }));
    }
  }

  const content = accounts.data || [];
  return <section className={`p2-panel p2-social-connections${compact ? ' compact' : ''}`} aria-label="Social account connections">
    <div className="p2-section-head">
      <div><span className="p2-overline">CONNECTED DESTINATIONS</span><h2>Social accounts</h2><p className="p2-caption">Connect and check each account. Credentials stay encrypted on the server.</p></div>
      <Link href="/integrations">Manage</Link>
    </div>
    {message && <p className="p2-social-message" role="status">{message}</p>}
    {accounts.isLoading ? <LoadingBlock /> : accounts.isError ? <ErrorBlock text="Social accounts could not be loaded." retry={() => void accounts.refetch()} /> : (
      <div className="p2-social-grid">
        {SOCIAL_PLATFORM_ORDER.map((platform) => {
          const item = content.find((account) => account.platform === platform);
          const meta = socialPlatformLabels[platform];
          const isConnected = item?.id && item.status === 'connected';
          const setupNeeded = item?.status === 'setup_needed';
          const manual = platform === 'whatsapp' || platform === 'telegram';
          const needsReconnect = item?.status === 'needs_reconnect';
          return <article className="p2-social-card" key={platform} data-testid={`social-card-${platform}`}>
            <div className="p2-social-card-head">
              <span className={`p2-social-mark ${platform}`} aria-hidden="true">{meta.mark}</span>
              <div className="p2-social-title"><strong>{meta.name}</strong><span className={`p2-social-status ${isConnected ? 'connected' : setupNeeded ? 'setup' : needsReconnect ? 'reconnect' : ''}`}>
                {isConnected ? 'Connected' : item?.status === 'setup_needed_manual' ? 'Setup needed · Manual' : needsReconnect ? 'Needs reconnect' : setupNeeded ? 'Setup needed · Add keys' : 'Not connected'}
              </span></div>
            </div>
            <p className="p2-social-username">{item?.username || (manual ? 'Manual setup required' : 'No account connected')}</p>
            {checkResults[platform] && <small className={`p2-social-check ${checkResults[platform].startsWith('PASS') ? 'pass' : 'fail'}`} role="status">{checkResults[platform]}</small>}
            {setupNeeded && <small className="p2-social-help">Add this platform’s OAuth credentials and production redirect URI to Netlify, then redeploy.</small>}
            <div className="p2-social-actions">
              {manual ? <details className="p2-social-manual">
                <summary>{isConnected ? 'Update setup' : 'Enter account details'}</summary>
                {platform === 'whatsapp'
                  ? <form onSubmit={(event) => void saveManual('whatsapp', event)}>
                    <label>Business name<input name="businessName" required maxLength={120} autoComplete="organization" /></label>
                    <label>Phone Number ID<input name="phoneNumberId" required inputMode="numeric" /></label>
                    <label>WhatsApp access token<input name="accessToken" type="password" required minLength={20} autoComplete="new-password" /></label>
                    <button className="p2-button primary" type="submit" disabled={saving.whatsapp}>{saving.whatsapp ? 'Verifying…' : 'Save and verify'}</button>
                  </form>
                  : <form onSubmit={(event) => void saveManual('telegram', event)}>
                    <label>Business name<input name="businessName" required maxLength={120} autoComplete="organization" /></label>
                    <label>Telegram bot token<input name="botToken" type="password" required minLength={20} autoComplete="new-password" /></label>
                    <label>Chat ID<input name="chatId" required placeholder="Group/user ID or @channel" /></label>
                    <button className="p2-button primary" type="submit" disabled={saving.telegram}>{saving.telegram ? 'Verifying…' : 'Save and verify'}</button>
                  </form>}
              </details> : setupNeeded
                ? <button className="p2-button secondary" type="button" disabled>Setup needed</button>
                : <a className="p2-button primary" href={`/api/auth/${platform}`} data-testid={`button-connect-${platform}`}>
                  {needsReconnect ? 'Reconnect' : isConnected ? 'Connect another' : 'Connect'}
                </a>}
              {item?.id && <button className="p2-button secondary" type="button" disabled={checking[platform]} onClick={() => void checkAccount(platform)}>{checking[platform] ? 'Testing…' : 'Test'}</button>}
              {item?.id && <button className="p2-button secondary" type="button" onClick={() => void disconnectAccount(item.id!)}>Disconnect</button>}
            </div>
          </article>;
        })}
      </div>
    )}
  </section>;
}

export function Phase2Integrations() {
  return <PageFrame title="Integrations" intro="Social destinations connected to your workspace." action={<Link href="/settings" className="p2-button secondary"><Settings2 size={14} /> Account settings</Link>}>
    <SocialConnectionsPanel />
  </PageFrame>;
}
