import { useState } from 'react';
import { CreditCard, Link2, Megaphone, RefreshCw, Target } from 'lucide-react';
import {
  getGetAdminServiceAccessQueryKey,
  useGetAdminServiceAccess,
} from '@workspace/api-client-react';

const request = { credentials: 'include' as RequestCredentials };
type ServiceTab = 'billing' | 'social' | 'campaigns' | 'ads';

function displayDate(value: string | Date | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function Owner({ businessName, email }: { businessName: string | null; email: string | null }) {
  return <span className="admin-service-owner"><strong>{businessName || 'Unnamed business'}</strong><small>{email || 'Email unavailable'}</small></span>;
}

function EmptyRows({ children }: { children: string }) {
  return <div className="admin-service-empty">{children}</div>;
}

export function AdminServiceAccess() {
  const [tab, setTab] = useState<ServiceTab>('billing');
  const access = useGetAdminServiceAccess({
    query: { queryKey: getGetAdminServiceAccessQueryKey(), retry: false, refetchOnMount: 'always' },
    request,
  });
  const data = access.data;
  const tabs: { id: ServiceTab; label: string; icon: typeof CreditCard; count: number }[] = [
    { id: 'billing', label: 'Billing', icon: CreditCard, count: (data?.subscriptions.length ?? 0) + (data?.payments.length ?? 0) },
    { id: 'social', label: 'Social accounts', icon: Link2, count: data?.socialAccounts.length ?? 0 },
    { id: 'campaigns', label: 'Campaigns', icon: Target, count: data?.campaigns.length ?? 0 },
    { id: 'ads', label: 'Ads Plus', icon: Megaphone, count: data?.paidCampaigns.length ?? 0 },
  ];

  return <section className="admin-panel admin-service-access" aria-labelledby="admin-service-access-title">
    <div className="admin-panel-head">
      <div><span className="admin-kicker">ALL CLIENT WORKSPACES</span><h2 id="admin-service-access-title">Service access</h2></div>
      <button type="button" className="admin-service-refresh" onClick={() => void access.refetch()} disabled={access.isFetching} aria-label="Refresh cross-client service data"><RefreshCw size={14} /></button>
    </div>
    <p className="admin-service-note">Global client records for billing, connected accounts, campaigns, and Ads Plus. Social credentials and provider tokens are never shown here.</p>
    <div className="admin-service-tabs" role="tablist" aria-label="Cross-client service data">
      {tabs.map(({ id, label, icon: Icon, count }) => <button type="button" role="tab" aria-selected={tab === id} className={`admin-service-tab${tab === id ? ' active' : ''}`} key={id} onClick={() => setTab(id)}><Icon size={14} /><span>{label}</span><small>{count}</small></button>)}
    </div>
    {access.isLoading ? <div className="admin-service-empty" role="status">Loading cross-client records…</div>
      : access.isError ? <div className="admin-service-error" role="alert"><span>Cross-client service data could not be loaded.</span><button type="button" onClick={() => void access.refetch()}>Retry</button></div>
      : tab === 'billing' ? <div role="tabpanel" className="admin-service-billing">
        <h3>Subscriptions</h3>
        {data?.subscriptions.length ? <div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Business</th><th>Plan</th><th>Status</th><th>Lifetime</th><th>Renews / ends</th></tr></thead><tbody>{data.subscriptions.map((item) => <tr key={item.userId}><td><Owner businessName={item.businessName} email={item.email} /></td><td>{item.plan || '—'}</td><td><span className="admin-status">{item.status.replaceAll('_', ' ')}</span></td><td>{item.lifetimeAccess ? 'Yes' : 'No'}</td><td>{displayDate(item.currentPeriodEnd)}</td></tr>)}</tbody></table></div> : <EmptyRows>No subscriptions are recorded.</EmptyRows>}
        <h3>Payment history</h3>
        {data?.payments.length ? <div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Business</th><th>Plan</th><th>Amount</th><th>Status</th><th>Method</th><th>Date</th></tr></thead><tbody>{data.payments.map((item) => <tr key={item.id}><td><Owner businessName={item.businessName} email={item.email} /></td><td>{item.plan}</td><td>{item.currency} {(item.amountUsdCents / 100).toFixed(2)}</td><td><span className="admin-status">{item.status.replaceAll('_', ' ')}</span></td><td>{item.paymentMethod.replaceAll('_', ' ')}</td><td>{displayDate(item.createdAt)}</td></tr>)}</tbody></table></div> : <EmptyRows>No payments are recorded.</EmptyRows>}
      </div>
      : tab === 'social' ? <div role="tabpanel" className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Business</th><th>Platform</th><th>Account</th><th>Status</th><th>Connected</th></tr></thead><tbody>{data?.socialAccounts.map((item) => <tr key={item.id}><td><Owner businessName={item.businessName} email={item.email} /></td><td>{item.platform}</td><td>{item.accountName}</td><td><span className={`admin-status ${item.status.toLowerCase() === 'connected' ? 'admin-status-lifetime' : ''}`}>{item.status}</span></td><td>{displayDate(item.connectedAt)}</td></tr>)}</tbody></table>{!data?.socialAccounts.length && <EmptyRows>No social account connections are recorded.</EmptyRows>}</div>
      : tab === 'campaigns' ? <div role="tabpanel" className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Business</th><th>Campaign</th><th>Objective</th><th>Status</th><th>Dates</th></tr></thead><tbody>{data?.campaigns.map((item) => <tr key={item.id}><td><Owner businessName={item.businessName} email={item.email} /></td><td>{item.name}</td><td>{item.objective.replaceAll('_', ' ')}</td><td><span className="admin-status">{item.status}</span></td><td>{displayDate(item.startsAt)} – {displayDate(item.endsAt)}</td></tr>)}</tbody></table>{!data?.campaigns.length && <EmptyRows>No campaigns are recorded.</EmptyRows>}</div>
      : <div role="tabpanel" className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Business</th><th>Campaign</th><th>Platform</th><th>Status</th><th>Daily budget</th><th>Clicks / spend</th></tr></thead><tbody>{data?.paidCampaigns.map((item) => <tr key={item.id}><td><Owner businessName={item.businessName} email={item.email} /></td><td>{item.campaignName}</td><td>{item.platform}</td><td><span className="admin-status">{item.status}</span></td><td>${(item.dailyBudgetCents / 100).toFixed(2)}</td><td>{item.clicks} / ${(item.spendCents / 100).toFixed(2)}</td></tr>)}</tbody></table>{!data?.paidCampaigns.length && <EmptyRows>No Ads Plus campaigns are recorded.</EmptyRows>}</div>}
  </section>;
}
