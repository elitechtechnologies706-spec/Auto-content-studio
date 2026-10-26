import { useQueryClient } from '@tanstack/react-query';
import {
  Activity, ArrowUpRight, BadgeCheck, Building2, CalendarClock, Check, Clock3,
  CreditCard, DollarSign, FileText, RefreshCw, Shield, Users,
} from 'lucide-react';
import {
  getGetAdminOverviewQueryKey, getListAdminActivityQueryKey, getListAdminClientsQueryKey,
  getGetProfileQueryKey, getUpdateAdminClientLifetimeAccessMutationKey,
  setAdminWorkspaceId, useGetAdminOverview, useGetProfile, useListAdminActivity,
  useListAdminClients, useUpdateAdminClientLifetimeAccess,
} from '@workspace/api-client-react';
import type { AdminClient } from '@workspace/api-client-react';
import { useLocation } from 'wouter';
import { useAuthSession } from '@/lib/auth-session';
import { AdminAgentsPanel } from '@/features/owner/OwnerFeatures';
import { AdminServiceAccess } from '@/features/admin/AdminServiceAccess';
import { AdminSupportInbox } from '@/features/admin/AdminSupportInbox';
import fullLogo from '@/assets/logo-full-transparent.webp';

const request = { credentials: 'include' as RequestCredentials };

function dateLabel(value: string | null | undefined) {
  if (!value) return 'No end date';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function AdminLoading() {
  return <div className="admin-skeletons" role="status" aria-label="Loading admin workspace">
    <div className="admin-skeleton admin-skeleton-hero" />
    <div className="admin-skeleton-row">{[0, 1, 2, 3].map((item) => <div className="admin-skeleton" key={item} />)}</div>
    <div className="admin-skeleton admin-skeleton-table" />
  </div>;
}

function ErrorNotice({ retry, children }: { retry: () => void; children: string }) {
  return <div className="admin-error" role="alert"><span>{children}</span><button type="button" onClick={retry}><RefreshCw size={13} /> Retry</button></div>;
}

function ClientRow({ client, ownId }: { client: AdminClient; ownId: string | undefined }) {
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const lifetime = useUpdateAdminClientLifetimeAccess({
    request,
    mutation: {
      mutationKey: getUpdateAdminClientLifetimeAccessMutationKey(),
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: getListAdminClientsQueryKey() });
        void queryClient.invalidateQueries({ queryKey: getGetAdminOverviewQueryKey() });
      },
    },
  });
  const isOwn = client.id === ownId;
  const pending = lifetime.isPending && lifetime.variables?.clientId === client.id;
  const openWorkspace = () => {
    setAdminWorkspaceId(client.id);
    queryClient.clear();
    setLocation('/dashboard');
  };
  return <tr data-testid={`admin-client-${client.id}`}>
    <td><div className="admin-account-name"><span className="admin-account-avatar">{(client.businessName || client.email || 'B').slice(0, 1).toUpperCase()}</span><span><strong>{client.businessName || 'Unnamed business'}</strong><small>{client.email || client.phone || 'Contact not provided'}</small></span></div></td>
    <td><span className={`admin-status ${client.isAdmin ? 'admin-status-lifetime' : `admin-status-${client.subscriptionStatus.toLowerCase().replaceAll('_', '-')}`}`}>{client.isAdmin ? 'Admin access' : client.subscriptionStatus.replaceAll('_', ' ')}</span>{client.plan && <small className="admin-plan">{client.plan}</small>}{client.isAdmin && <span className="admin-role"><Shield size={11} /> Lifetime usage included</span>}</td>
    <td><span className="admin-usage">{client.isAdmin ? 'Unlimited' : client.demosUsed} {!client.isAdmin && <small>uses</small>}</span><small className="admin-date">{client.isAdmin ? 'Free system access' : `Trial ends ${dateLabel(client.trialEndsAt)}`}</small></td>
    <td><label className={`admin-toggle${isOwn ? ' disabled' : ''}`} title={isOwn ? 'Lifetime access cannot be changed for your own account' : undefined}>
      <input type="checkbox" checked={client.lifetimeAccess || (isOwn && client.isAdmin)} disabled={isOwn || pending} onChange={(event) => lifetime.mutate({ clientId: client.id, data: { lifetimeAccess: event.target.checked } })} aria-label={`${client.lifetimeAccess ? 'Remove' : 'Grant'} lifetime access for ${client.businessName || client.email || 'account'}`} />
      <span className="admin-toggle-track"><i /></span><span>{pending ? 'Saving…' : isOwn && client.isAdmin ? 'Admin access' : client.lifetimeAccess ? 'Remove lifetime' : 'Grant access'}</span>
    </label>{isOwn && <small className="admin-own-note">{client.isAdmin ? 'Your admin account · unlimited' : 'Your account'}</small>}{lifetime.isError && lifetime.variables?.clientId === client.id && <small className="admin-mutation-error" role="alert">Could not update access. Try again.</small>}</td>
    <td><button className="admin-open-button" type="button" onClick={openWorkspace}>Open workspace <ArrowUpRight size={13} /></button></td>
  </tr>;
}

export function AdminHub() {
  const queryClient = useQueryClient();
  const session = useAuthSession();
  const profile = useGetProfile({ query: { queryKey: getGetProfileQueryKey(), retry: false }, request });
  const overview = useGetAdminOverview({ query: { queryKey: getGetAdminOverviewQueryKey(), enabled: profile.data?.isAdmin === true, retry: false, refetchOnMount: 'always' }, request });
  const clients = useListAdminClients({ query: { queryKey: getListAdminClientsQueryKey(), enabled: profile.data?.isAdmin === true, retry: false, refetchOnMount: 'always' }, request });
  const activity = useListAdminActivity({ query: { queryKey: getListAdminActivityQueryKey(), enabled: profile.data?.isAdmin === true, retry: false, refetchOnMount: 'always' }, request });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: getGetAdminOverviewQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getListAdminClientsQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getListAdminActivityQueryKey() });
  };
  if (profile.isLoading) return <div className="admin-page"><AdminLoading /></div>;
  if (!profile.data?.isAdmin) return <div className="admin-page"><div className="admin-denied"><Shield size={22} /><h1>Admin access required</h1><p>This workspace is only available to approved administrators.</p></div></div>;
  if (overview.isLoading || clients.isLoading || activity.isLoading) return <div className="admin-page"><AdminLoading /></div>;
  return <div className="admin-page">
    <header className="admin-heading"><div><img className="admin-system-logo" src={fullLogo} alt="Auto Content Studio — Create. Post. Sell." /><span className="admin-eyebrow"><span /> OPERATIONS / GLOBAL OVERVIEW</span><h1>Admin hub</h1><p>Accounts, publishing activity, and access across the studio.</p></div><div className="admin-live"><i /> Live workspace</div></header>
    {(overview.isError || clients.isError || activity.isError) && <ErrorNotice retry={refresh}>Some admin data could not be loaded. Retry to refresh the workspace.</ErrorNotice>}
    {overview.isError && <ErrorNotice retry={() => void overview.refetch()}>Overview metrics are unavailable.</ErrorNotice>}
    {clients.isError && <ErrorNotice retry={() => void clients.refetch()}>The account directory is unavailable.</ErrorNotice>}
    {activity.isError && <ErrorNotice retry={() => void activity.refetch()}>Recent activity is unavailable.</ErrorNotice>}
    <section className="admin-overview">
      <div className="admin-overview-copy"><span className="admin-kicker">CEO DASHBOARD</span><strong>Studio-wide business health.</strong><p>Live accounts and operations; demo checkouts are labeled as simulated, not cash received.</p></div>
      <div className="admin-stat-grid">
        {[
          { name: 'Accounts', value: overview.data?.accounts, icon: Users, tone: 'orange' },
          { name: 'Lifetime members', value: overview.data?.lifetimeMembers, icon: BadgeCheck, tone: 'green' },
          { name: 'Demo accounts', value: overview.data?.demoAccounts, icon: Building2, tone: 'violet' },
          { name: 'Posts created', value: overview.data?.totalPosts, icon: FileText, tone: 'gold' },
        ].map(({ name, value, icon: Icon, tone }) => <article className={`admin-stat admin-stat-${tone}`} key={name}><span><Icon size={15} /></span><small>{name}</small><strong>{value ?? '—'}</strong></article>)}
      </div>
    </section>
    <AdminAgentsPanel />
    <section className="admin-throughput" aria-label="Content workflow totals">
      {[
        { name: 'Drafts', value: overview.data?.drafts, icon: FileText },
        { name: 'Awaiting approval', value: overview.data?.awaitingApproval, icon: Check },
        { name: 'Scheduled', value: overview.data?.scheduled, icon: CalendarClock },
        { name: 'Published', value: overview.data?.published, icon: ArrowUpRight },
        { name: 'Failed', value: overview.data?.failed, icon: Activity },
      ].map(({ name, value, icon: Icon }) => <div className="admin-throughput-item" key={name}><Icon size={14} /><span>{name}</span><strong>{value ?? '—'}</strong></div>)}
    </section>
    <section className="admin-panel admin-ceo-finance">
      <div className="admin-panel-head"><div><span className="admin-kicker">REVENUE & RETENTION</span><h2>CEO snapshot</h2></div><DollarSign size={16} /></div>
      {!overview.data?.billingSchemaReady && <div className="admin-billing-schema-notice" role="status">Demo billing tables are not installed yet. Apply the included migration manually to enable payment history and receipts.</div>}
      <div className="admin-ceo-metrics">
        <article><span>Demo-mode checkout value this month</span><strong>${((overview.data?.simulatedSalesUsdCents ?? 0) / 100).toFixed(2)}</strong><small>Simulated only · $0 real cash collected</small></article>
        <article><span>Checkouts this month</span><strong>{overview.data?.paymentsThisMonth ?? 0}</strong><small>Recorded in Demo Mode</small></article>
        <article><span>Subscriptions expiring in 7 days</span><strong>{overview.data?.expiringWithin7Days ?? 0}</strong><small>Lifetime accounts excluded</small></article>
        <article><span>PLUS waitlist</span><strong>{overview.data?.plusWaitlistCount ?? 0}</strong><small>Businesses waiting for paid ads</small></article>
      </div>
      <div className="admin-recent-payments">
        <h3><CreditCard size={14} /> Recent demo checkouts</h3>
        {overview.data?.recentPayments.length
          ? overview.data.recentPayments.map((payment) => <div className="admin-payment-row" key={payment.id}>
              <div><strong>{payment.businessName || payment.email || "Business account"}</strong><small>{payment.plan} · {payment.status.replaceAll("_", " ")} · {dateLabel(payment.createdAt)}</small></div>
              <span>${(payment.amountUsdCents / 100).toFixed(2)}</span>
            </div>)
          : <p className="admin-no-payments">{overview.data?.billingSchemaReady ? "No demo checkouts recorded yet." : "Apply the billing migration to load checkout records."}</p>}
      </div>
    </section>
    <AdminServiceAccess />
    <AdminSupportInbox />
    <div className="admin-main-grid">
      <section className="admin-panel admin-clients-panel">
        <div className="admin-panel-head"><div><span className="admin-kicker">ACCOUNT DIRECTORY</span><h2>Businesses</h2></div><span className="admin-count">{clients.data?.clients.length ?? 0} accounts</span></div>
        {clients.isLoading ? <AdminLoading /> : clients.isError ? <ErrorNotice retry={() => void clients.refetch()}>Could not load accounts.</ErrorNotice> : clients.data?.clients.length
          ? <div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Business</th><th>Access</th><th>Trial usage</th><th>Membership</th><th /></tr></thead><tbody>{clients.data.clients.map((client) => <ClientRow client={client} ownId={session.data?.user?.id} key={client.id} />)}</tbody></table></div>
          : <div className="admin-empty"><Building2 size={19} /><strong>No accounts yet</strong><span>Accounts will appear here as businesses join.</span></div>}
      </section>
      <aside className="admin-panel admin-activity-panel">
        <div className="admin-panel-head"><div><span className="admin-kicker">RECENT EVENTS</span><h2>Activity</h2></div><Activity size={15} /></div>
        {activity.isLoading ? <div className="admin-activity-skeleton"><i /><i /><i /></div> : activity.isError ? <ErrorNotice retry={() => void activity.refetch()}>Could not load activity.</ErrorNotice> : activity.data?.activity.length
          ? <div className="admin-activity-list">{activity.data.activity.map((item) => <article className="admin-activity" key={item.id}><span className="admin-activity-dot" /><div><strong>{item.businessName || item.email || 'Business account'}</strong><p>{item.message}</p><small><Clock3 size={11} /> {dateLabel(item.createdAt)} · {item.action}</small></div></article>)}</div>
          : <div className="admin-empty"><Activity size={18} /><strong>Nothing recent</strong><span>Account activity will show up here.</span></div>}
      </aside>
    </div>
  </div>;
}
