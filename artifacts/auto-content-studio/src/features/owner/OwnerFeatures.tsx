import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeDollarSign, BellRing, Copy, Link2, UserPlus, Users } from "lucide-react";
import { Link } from "wouter";
import { MediaLibraryPanel } from "@/features/media/MediaLibraryPanel";
import { useAuthSession } from "@/lib/auth-session";

type OwnerFeaturesResponse = {
  businessPhotos: Array<{ id: string; mediaUrl: string; mediaType: string }>;
  businessPhotoLimit: number;
  reminder: { message: string; whatsappUrl: string | null; status: string } | null;
  agent: { code: string; active: boolean } | null;
};
type AgentSummary = {
  code: string;
  active: boolean;
  commissionPercent: number;
  clientsReferred: number;
  sales: number;
  commissionUsdCents: number;
};
type AdminAgent = {
  id: string;
  email: string | null;
  businessName: string | null;
  code: string;
  active: boolean;
  commissionPercent: number;
  referredClients: number;
  demoCheckouts: number;
  demoCommissionUsdCents: number | null;
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init,
    credentials: "include",
    headers: { "content-type": "application/json", ...(init?.headers || {}) },
  });
  const body = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) throw new Error(body.error || "The request could not be completed.");
  return body as T;
}

export function SmartReminder() {
  const features = useQuery({ queryKey: ["owner-features"], queryFn: () => api<OwnerFeaturesResponse>("/owner-features"), retry: false });
  if (!features.data?.reminder) return null;
  return <section className="owner-reminder" role="status">
    <BellRing size={17} />
    <div><strong>{features.data.reminder.message}</strong><span>Demo Mode prepares the WhatsApp reminder for you to send; it never sends without your action.</span></div>
    <div className="owner-reminder-actions">
      <Link className="p2-button primary" href="/create">Create today’s post</Link>
      {features.data.reminder.whatsappUrl && <a className="p2-button secondary" href={features.data.reminder.whatsappUrl} target="_blank" rel="noreferrer">Open WhatsApp</a>}
    </div>
  </section>;
}

export function BusinessPhotosPanel() {
  const queryClient = useQueryClient();
  return <section className="settings-card owner-photo-card">
    <div className="panel-head"><div><h2>Your five business photos</h2><p className="subcopy">Add up to five real shop or product photos once. They stay private and are prioritized in future post plans; unused images come first.</p></div></div>
    <MediaLibraryPanel
      businessOnly
      maxItems={5}
      onUploaded={() => void queryClient.invalidateQueries({ queryKey: ["owner-features"] })}
    />
  </section>;
}

export function AgentDashboard() {
  const summary = useQuery({ queryKey: ["agent-summary"], queryFn: () => api<AgentSummary>("/agents/me"), retry: false });
  const link = summary.data ? `${window.location.origin}/signup?agent=${encodeURIComponent(summary.data.code)}` : "";
  const copy = async () => { if (link) await navigator.clipboard.writeText(link); };
  return <div className="p2-page">
    <header className="p2-heading"><div><span className="p2-kicker">AGENT / RESELLER MODE</span><h1>Agent dashboard</h1><p>Your unique link, referred clients, Demo Mode checkouts, and estimated commission.</p></div></header>
    {summary.isLoading ? <div className="p2-loading">Loading agent account…</div> : summary.isError ? <div className="p2-error" role="alert">{summary.error instanceof Error ? summary.error.message : "Agent account unavailable."}</div> : summary.data && <>
      <section className="p2-kpi-grid">
        <article className="p2-kpi"><span className="p2-kpi-icon"><Users size={16} /></span><span className="p2-kpi-label">Clients referred</span><strong>{summary.data.clientsReferred}</strong></article>
        <article className="p2-kpi"><span className="p2-kpi-icon"><BadgeDollarSign size={16} /></span><span className="p2-kpi-label">Demo checkouts</span><strong>{summary.data.sales}</strong></article>
        <article className="p2-kpi"><span className="p2-kpi-icon"><BadgeDollarSign size={16} /></span><span className="p2-kpi-label">Demo commission estimate</span><strong>${(summary.data.commissionUsdCents / 100).toFixed(2)}</strong></article>
      </section>
      <section className="p2-panel owner-agent-link"><h2>Your agent link</h2><p>Demo Mode records an estimate only; no money is collected or commission paid.</p><div><input className="field" readOnly value={link} /><button className="p2-button primary" type="button" onClick={copy}><Copy size={14} /> Copy link</button></div></section>
    </>}
  </div>;
}

export function AdminAgentsPanel() {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const agents = useQuery({ queryKey: ["admin-agents"], queryFn: () => api<{ agents: AdminAgent[] }>("/admin/agents"), retry: false });
  const create = useMutation({
    mutationFn: (value: string) => api<AdminAgent>("/admin/agents", { method: "POST", body: JSON.stringify({ email: value }) }),
    onSuccess: () => { setEmail(""); void queryClient.invalidateQueries({ queryKey: ["admin-agents"] }); },
  });
  const submit = (event: FormEvent) => { event.preventDefault(); create.mutate(email); };
  return <section className="admin-panel owner-admin-agents">
    <div className="admin-panel-head"><div><span className="admin-kicker">RESELLER NETWORK</span><h2>Agents</h2></div><UserPlus size={16} /></div>
    <form onSubmit={submit}><input className="field" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Existing account email" /><button className="p2-button primary" disabled={create.isPending}>Create agent</button></form>
    {create.isError && <p className="admin-mutation-error" role="alert">{create.error instanceof Error ? create.error.message : "Agent could not be created."}</p>}
    <div className="owner-agent-list">{agents.data?.agents.map((agent) => <article key={agent.id}><span><strong>{agent.businessName || agent.email || "Agent"}</strong><small>{agent.code} · {agent.commissionPercent}% · {agent.referredClients} referred · {agent.demoCheckouts} demo checkouts · ${(Number(agent.demoCommissionUsdCents || 0) / 100).toFixed(2)} estimated</small></span><i>{agent.active ? "Active" : "Inactive"}</i></article>)}</div>
  </section>;
}

export function AgentAttribution() {
  const session = useAuthSession();
  const claim = useMutation({ mutationFn: (code: string) => api("/agents/claim", { method: "POST", body: JSON.stringify({ code }) }) });
  const attemptedForUser = useRef<string | null>(null);
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("agent");
    if (code) {
      try { window.localStorage.setItem("acs:agent-code", code.toUpperCase()); } catch { /* Optional attribution. */ }
    }
  }, []);
  useEffect(() => {
    const userId = session.data?.user?.id;
    if (!userId || attemptedForUser.current === userId) return;
    let saved: string | null = null;
    try { saved = window.localStorage.getItem("acs:agent-code"); } catch { return; }
    if (!saved) return;
    attemptedForUser.current = userId;
    claim.mutate(saved, { onSuccess: () => { try { window.localStorage.removeItem("acs:agent-code"); } catch { /* Optional attribution. */ } } });
  }, [claim, session.data?.user?.id]);
  return null;
}
