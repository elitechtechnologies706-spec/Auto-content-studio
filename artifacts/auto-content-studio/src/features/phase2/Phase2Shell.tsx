import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { LucideIcon } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import {
  BadgeDollarSign, BarChart3, CalendarDays, CheckCircle2, CreditCard, FileText, ListChecks,
  Instagram, LayoutDashboard, Megaphone, Plus, Settings2, Shield, Sparkles, Video, Lightbulb,
} from 'lucide-react';
import {
  getGetProfileQueryKey, getListClientsQueryKey, useGetProfile, useInitializeClients, useListClients,
} from '@workspace/api-client-react';
import type { Client } from '@workspace/api-client-react';
import { useAuthSession } from '@/lib/auth-session';

const cookieRequest = { credentials: 'include' as RequestCredentials };
const initializedUsers = new Set<string>();
export const workspaceNavItems = [
  { path: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { path: '/calendar', label: 'Calendar', icon: CalendarDays },
  { path: '/posts', label: 'Posts', icon: FileText },
  { path: '/queue', label: 'Queue', icon: ListChecks },
  { path: '/approvals', label: 'Approvals', icon: CheckCircle2 },
  { path: '/analytics', label: 'Analytics', icon: BarChart3 },
  { path: '/create', label: 'Studio', icon: Plus },
  { path: '/ideas', label: 'Ideas', icon: Lightbulb },
  { path: '/flow', label: 'Flow prompts', icon: Video },
  { path: '/video-studio', label: 'Video Studio', icon: Video },
  { path: '/integrations', label: 'Integrations', icon: Instagram },
  { path: '/campaigns', label: 'Campaigns', icon: Megaphone },
  { path: '/ads', label: 'Ads Plus', icon: Sparkles },
  { path: '/billing', label: 'Billing', icon: CreditCard },
  { path: '/agent', label: 'Agent', icon: BadgeDollarSign },
  { path: '/settings', label: 'Settings', icon: Settings2 },
];

export function useWorkspaceNavigation(isAdmin = false) {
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
  return [
    ...workspaceNavItems.filter((item) => item.path !== '/agent' || isAdmin || agentAccess.data?.agent?.active),
    ...(isAdmin ? [{ path: '/admin', label: 'Admin', icon: Shield }] : []),
  ];
}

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
    if (rows.some((client) => client.id === selectedClientId)) return;
    const fallback = rows[0]?.id || '';
    setSelectedClientId(fallback);
    try {
      if (fallback) window.localStorage.setItem('acs:selected-client', fallback);
      else window.localStorage.removeItem('acs:selected-client');
    } catch { /* Storage may be unavailable in private browsing. */ }
  }, [list.data, list.isSuccess, profile.data?.isAdmin, profile.isError, profile.isSuccess, selectedClientId]);

  useEffect(() => {
    const syncSelection = () => {
      try { setSelectedClientId(window.localStorage.getItem('acs:selected-client') || ''); } catch { /* Use in-memory selection. */ }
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

  useEffect(() => {
    const requestGenerateWeek = () => { void generateWeek(); };
    window.addEventListener('acs:generate-week-requested', requestGenerateWeek);
    return () => window.removeEventListener('acs:generate-week-requested', requestGenerateWeek);
  }, [generateWeek]);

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
  const items = useWorkspaceNavigation(isAdmin);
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
