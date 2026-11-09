import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import {
  ArrowLeft, ArrowRight, BadgeCheck, Building2, Check, CheckCircle2, ImagePlus,
  CircleAlert, Clock3, Copy, CreditCard, ExternalLink, FileImage, FileText, Instagram, Link2, LockKeyhole,
  Palette, RefreshCw, ShieldCheck, Upload, WalletCards, X, Facebook, Youtube,
  Linkedin, Music2, MessageCircle, BriefcaseBusiness, AtSign, Sparkles, CalendarDays, Package,
} from 'lucide-react';
import { VoiceCommandButton, type SpeechLanguage } from '@/features/editor/VoiceCommandTools';

type Plan = 'silver' | 'gold' | 'platinum';
type BillingType = 'monthly' | 'yearly' | 'lifetime';
type Subscription = {
  plan: Plan | null;
  billingType: BillingType | null;
  status: 'inactive' | 'pending' | 'active' | 'rejected';
  amount: number | null;
  renewalAt: string | null;
  reference: string | null;
};
type DevDashboard = {
  workspaceId: string;
  workspaceName: string;
  subscription: Subscription;
  usage: { used: number; limit: number };
  platforms: { connected: number; limit: number; accounts: DevAccount[] };
  summary: { drafts: number; needsReview: number; scheduled: number; publishedThisMonth: number; failed: number };
  posts: Array<{ id: string; title: string; caption: string; status: string; scheduledAt: string; createdAt: string; platforms: string[]; formats: Record<string, string>; mediaFileId?: string | null; reviewStatus?: string; qualityScore?: number; qualityFlags?: string[]; changeRequest?: string }>;
};
type DevBrand = {
  businessName: string;
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
  bio: string;
  phone: string;
  whatsappNumber: string;
  location: string;
  productsServices: string;
  prices: string;
  tone: 'funny' | 'professional' | 'luxury';
  targetAudience: string;
};
type DevAccount = { platform: string; status: 'connected' | 'needs_reconnect'; followers: number };
type AdminPayment = { id: string; workspaceId: string; client: string; plan: Plan; billingType: BillingType; amount: number; fullAmount: number; balance: number; reference: string; proofUrl: string; createdAt: string; status: string; rejectionReason?: string; paymentMethod: string; reconciliationStatus: string };
type ApiError = { error?: string };
type SavedDevPost = DevDashboard['posts'][number] & { mediaFileId?: string | null };
type DevWhatsAppProduct = { id: string; name: string; price: string; imageFileId: string; hidePrice: boolean; orderEnabled: boolean; imageUrl: string };
type DevWhatsAppStats = {
  clicksThisMonth: number;
  topProduct: string | null;
  topProductClicks: number;
  followupCount: number;
  followups: Array<{ id: string; productName: string; platform: string; postId: string | null; createdAt: string }>;
  recent: Array<{ id: string; productName: string; platform: string; postId: string | null; soldAt: string | null; createdAt: string }>;
};
type DevContentTemplate = {
  id: string;
  name: string;
  price: string;
  hashtags: string;
  imageRequiredForOrder: boolean;
};
type DevTemplatePreview = {
  template: DevContentTemplate;
  formats: Record<string, string>;
};

const DEV_WORKSPACE_KEY = 'acs-dev-workspace-id';
const DEV_WORKSPACE_NAME_KEY = 'acs-dev-workspace-name';
const DEFAULT_DEV_WORKSPACE_ID = 'dev-workspace-1';

function DevHomeVoiceAction() {
  const [, setLocation] = useLocation();
  const [language, setLanguage] = useState<SpeechLanguage>('en-UG');
  return <div className="dev-home-voice">
    <span>Speak an idea</span>
    <VoiceCommandButton
      language={language}
      setLanguage={setLanguage}
      label="Use voice on Home"
      onCommand={(topic) => {
        window.sessionStorage.setItem('acs:content-idea', JSON.stringify({ topic }));
        setLocation('/editor');
      }}
    />
  </div>;
}

function selectedDevWorkspaceId() {
  if (typeof window === 'undefined') return DEFAULT_DEV_WORKSPACE_ID;
  const adminDetail = window.location.pathname.match(/^\/admin\/businesses\/([^/]+)$/);
  if (adminDetail?.[1] && adminDetail[1] !== 'bulk') return decodeURIComponent(adminDetail[1]);
  return window.localStorage.getItem(DEV_WORKSPACE_KEY) || DEFAULT_DEV_WORKSPACE_ID;
}

async function devRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('x-acs-dev-workspace')) headers.set('x-acs-dev-workspace', selectedDevWorkspaceId());
  if (init.body && !(init.body instanceof Blob) && !(init.body instanceof FormData) && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  const response = await fetch(url, { ...init, headers });
  const result = response.status === 204 ? undefined : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((result as ApiError)?.error || `Request failed (${response.status}).`);
  return result as T;
}

type LocalOrderSnapshot = {
  todayLeads: number;
  todayOrders: number;
  todayUgx: number;
  totalOrders: number;
  totalUgx: number;
  topProduct: string;
  topProductUgx: number;
  weekTopProduct: string;
  weekTopUgx: number;
  weekTopOrders: number;
};
type LocalOrderItem = { product?: string; amount?: number; amount_ugx?: number; status?: string; createdAt?: string; created_at?: string };
function readLocalOrderSnapshot(): LocalOrderSnapshot {
  const empty: LocalOrderSnapshot = {
    todayLeads: 0, todayOrders: 0, todayUgx: 0, totalOrders: 0, totalUgx: 0,
    topProduct: "", topProductUgx: 0, weekTopProduct: "", weekTopUgx: 0, weekTopOrders: 0,
  };
  try {
    const raw = JSON.parse(window.localStorage.getItem("acs:manual-orders:v1:dev-user-1") || "[]") as LocalOrderItem[];
    const orders = Array.isArray(raw) ? raw : [];
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kampala", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const todayOrders = orders.filter((order) => {
      const created = order.createdAt || order.created_at;
      return created && new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kampala", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(created)) === today;
    });
    const salesByProduct = new Map<string, { amount: number; orders: number }>();
    const weeklySales = new Map<string, { amount: number; orders: number }>();
    const weekCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    for (const order of orders) {
      if (!order.product) continue;
      const amount = Number(order.amount_ugx ?? order.amount ?? 0);
      const total = salesByProduct.get(order.product) || { amount: 0, orders: 0 };
      total.amount += amount;
      total.orders += 1;
      salesByProduct.set(order.product, total);
      const created = order.createdAt || order.created_at;
      if (created && new Date(created).getTime() >= weekCutoff) {
        const weekly = weeklySales.get(order.product) || { amount: 0, orders: 0 };
        weekly.amount += amount;
        weekly.orders += 1;
        weeklySales.set(order.product, weekly);
      }
    }
    const [topProduct, topProductTotals] = [...salesByProduct.entries()].sort((a, b) => b[1].amount - a[1].amount)[0] || ["", { amount: 0, orders: 0 }];
    const [weekTopProduct, weekTopTotals] = [...weeklySales.entries()].sort((a, b) => b[1].amount - a[1].amount)[0] || ["", { amount: 0, orders: 0 }];
    const todayUgx = todayOrders.reduce((sum, order) => sum + Number(order.amount_ugx ?? order.amount ?? 0), 0);
    return {
      todayLeads: todayOrders.filter((order) => (order.status || "pending").toLowerCase() === "pending").length,
      todayOrders: todayOrders.length,
      todayUgx,
      totalOrders: orders.length,
      totalUgx: orders.reduce((sum, order) => sum + Number(order.amount_ugx ?? order.amount ?? 0), 0),
      topProduct,
      topProductUgx: topProductTotals.amount,
      weekTopProduct,
      weekTopUgx: weekTopTotals.amount,
      weekTopOrders: weekTopTotals.orders,
    };
  } catch {
    return empty;
  }
}

type LocalLeaderboardItem = { product: string; orders: number; revenue: number };
function readLocalProductLeaderboard(): LocalLeaderboardItem[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem("acs:manual-orders:v1:dev-user-1") || "[]") as LocalOrderItem[];
    const orders = Array.isArray(raw) ? raw : [];
    const totals = new Map<string, LocalLeaderboardItem>();
    for (const order of orders) {
      const product = typeof order.product === "string" ? order.product.trim() : "";
      if (!product) continue;
      const current = totals.get(product) || { product, orders: 0, revenue: 0 };
      current.orders += 1;
      current.revenue += Number(order.amount_ugx ?? order.amount ?? 0);
      totals.set(product, current);
    }
    return [...totals.values()].sort((a, b) => b.revenue - a.revenue || b.orders - a.orders).slice(0, 10);
  } catch {
    return [];
  }
}

type DevWorkspaceOption = { id: string; name: string; businessName: string };

export function DevWorkspaceSwitcher() {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState(selectedDevWorkspaceId);
  const workspaces = useQuery({
    queryKey: ['dev-sandbox-workspaces'],
    queryFn: () => devRequest<{ workspaces: DevWorkspaceOption[] }>('/api/dev-sandbox/workspaces'),
    retry: false,
  });
  const options = workspaces.data?.workspaces || [];
  const switchWorkspace = (id: string) => {
    const next = options.find((workspace) => workspace.id === id);
    if (!next) return;
    window.localStorage.setItem(DEV_WORKSPACE_KEY, id);
    window.localStorage.setItem(DEV_WORKSPACE_NAME_KEY, next.businessName || next.name);
    setSelected(id);
    queryClient.clear();
    const adminDetail = window.location.pathname.match(/^\/admin\/businesses\/([^/]+)$/);
    if (adminDetail?.[1] && adminDetail[1] !== 'bulk') {
      window.location.assign(`/admin/businesses/${encodeURIComponent(id)}`);
    } else {
      window.location.reload();
    }
  };
  return <label className="dev-workspace-picker">
    <span>Business workspace</span>
    <select
      aria-label="Business workspace"
      value={selected}
      onChange={(event) => switchWorkspace(event.target.value)}
      disabled={workspaces.isLoading || options.length < 2}
      data-testid="select-dev-workspace"
    >
      {options.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
      {!options.some((workspace) => workspace.id === selected) && <option value={selected}>Selected workspace</option>}
    </select>
  </label>;
}

export function devSandboxAdminRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  return devRequest<T>(url, init);
}

function useDevDashboard() {
  return useQuery({
    queryKey: ['dev-sandbox-dashboard'],
    queryFn: () => devRequest<DevDashboard>('/api/dev-sandbox/dashboard'),
    retry: false,
    refetchOnWindowFocus: false,
  });
}

function DevStyles() {
  return <style>{`
    .dev-feature{--ink:#24342f;--muted:#77837c;--line:#dce4dc;--paper:#f5f7f1;--surface:#fffefa;--green:#286b58;--green-dark:#194e42;--lime:#d7edaa;--amber:#b27539;--red:#a94f44;color:var(--ink);font-family:var(--app-font-sans,system-ui,sans-serif);min-height:100dvh;padding:clamp(18px,4vw,54px);background:radial-gradient(ellipse at 90% 0%,#e9f1df 0,transparent 35%),var(--paper)}
    .dev-wrap{max-width:1080px;margin:0 auto}.dev-top{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:35px}.dev-brand{display:flex;align-items:center;gap:11px;font-size:13px;font-weight:750;letter-spacing:-.2px}.dev-mark{width:35px;height:35px;border-radius:12px 12px 12px 4px;background:var(--green);color:#f6f7ef;display:grid;place-items:center}.dev-environment{display:inline-flex;align-items:center;gap:7px;padding:8px 11px;border:1px solid #c8d7c5;border-radius:99px;color:#45654f;background:#eef4e7;font:700 10px/1 var(--app-font-mono,monospace);letter-spacing:.4px;text-transform:uppercase}.dev-environment i{width:6px;height:6px;background:#69a16e;border-radius:50%}
    .dev-heading{display:flex;justify-content:space-between;align-items:flex-end;gap:20px;margin-bottom:26px}.dev-kicker{display:flex;align-items:center;gap:7px;color:var(--green);font:700 10px/1.2 var(--app-font-mono,monospace);letter-spacing:1px;text-transform:uppercase}.dev-heading h1{font:700 clamp(30px,5vw,46px)/1.03 var(--app-font-serif,Georgia,serif);letter-spacing:-1.8px;margin:10px 0 9px}.dev-heading p{max-width:600px;color:var(--muted);font-size:13px;line-height:1.65;margin:0}.dev-panel{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:clamp(18px,3vw,28px);box-shadow:0 12px 35px rgba(38,65,49,.045)}.dev-panel-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;margin-bottom:20px}.dev-panel-head h2{margin:0;font:700 17px/1.2 var(--app-font-serif,Georgia,serif);letter-spacing:-.3px}.dev-panel-head p{color:var(--muted);font-size:11px;line-height:1.55;margin:6px 0 0}.dev-back{display:inline-flex;align-items:center;gap:7px;color:#62766a;font-size:11px;font-weight:650;margin-bottom:22px}.dev-back:hover{color:var(--green)}
    .dev-plan-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:13px}.dev-plan{position:relative;min-height:207px;text-align:left;padding:20px;border:1px solid var(--line);border-radius:15px;background:#fffefa;color:var(--ink);cursor:pointer;transition:transform .2s,border-color .2s,background .2s}.dev-plan:hover{transform:translateY(-3px);border-color:#91b49c}.dev-plan.selected{border:2px solid var(--green);padding:19px;background:#f2f7ec}.dev-plan-label{display:flex;justify-content:space-between;align-items:center;color:var(--muted);font:700 9px var(--app-font-mono,monospace);letter-spacing:.8px;text-transform:uppercase}.dev-plan h3{margin:17px 0 5px;font:700 23px var(--app-font-serif,Georgia,serif);letter-spacing:-.6px}.dev-plan p{color:var(--muted);font-size:11px;line-height:1.5;margin:0}.dev-plan-check{color:var(--green)}.dev-plan-detail{display:flex;gap:7px;align-items:center;margin-top:18px;padding-top:13px;border-top:1px solid var(--line);font-size:10px;color:#54685c}
    .dev-billing-types{display:flex;flex-wrap:wrap;gap:8px;margin:21px 0 17px}.dev-choice{border:1px solid var(--line);background:transparent;border-radius:9px;padding:10px 14px;color:#54645b;font-size:11px;font-weight:650;cursor:pointer}.dev-choice[aria-pressed=true]{color:var(--green-dark);border-color:#84a991;background:#edf4e8}.dev-actions{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:20px}.dev-btn{display:inline-flex;justify-content:center;align-items:center;gap:8px;min-height:42px;border:1px solid transparent;border-radius:10px;padding:0 16px;background:var(--green);color:#fff;font-size:11px;font-weight:700;cursor:pointer;transition:background .18s,transform .18s}.dev-btn:hover:not(:disabled){background:var(--green-dark);transform:translateY(-1px)}.dev-btn:disabled{opacity:.55;cursor:not-allowed}.dev-btn.secondary{background:transparent;color:#4e6257;border-color:var(--line)}.dev-btn.secondary:hover:not(:disabled){background:#f2f5ed}.dev-btn.danger{background:#fff;color:var(--red);border-color:#ecd1cb}.dev-btn.danger:hover:not(:disabled){background:#fff5f2}.dev-note{display:flex;align-items:flex-start;gap:9px;padding:13px 14px;border-radius:11px;background:#eef4e8;color:#536e59;font-size:10px;line-height:1.55}.dev-note svg{flex:0 0 auto;margin-top:1px}.dev-notice{padding:11px 13px;border:1px solid #d4e5cd;background:#f0f6eb;color:#42634b;border-radius:10px;font-size:11px;margin:0 0 15px}.dev-error{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;border:1px solid #ebd0c8;background:#fff3ef;color:#984e42;border-radius:10px;font-size:11px;margin:0 0 15px}.dev-error button{display:flex;align-items:center;gap:5px;border:0;background:transparent;color:inherit;cursor:pointer;font-size:10px;font-weight:700}
    .dev-payment-grid{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(250px,.8fr);gap:15px;align-items:start}.dev-summary{padding:20px;border:1px solid var(--line);border-radius:14px;background:#f8f9f3}.dev-summary-row{display:flex;justify-content:space-between;gap:14px;padding:11px 0;border-bottom:1px solid #e7ebe2;font-size:11px}.dev-summary-row:last-child{border-bottom:0}.dev-summary-row span{color:var(--muted)}.dev-summary-row strong{text-align:right}.dev-amount{font:700 26px var(--app-font-serif,Georgia,serif);letter-spacing:-.7px;color:var(--green-dark)}.dev-tabs{display:flex;gap:8px;margin:16px 0}.dev-radio{display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:10px;padding:10px 12px;font-size:10px;cursor:pointer}.dev-radio.active{border-color:#7eaa8d;background:#f0f6eb;color:var(--green-dark)}.dev-upload{position:relative;display:flex;align-items:center;justify-content:center;gap:10px;min-height:92px;border:1px dashed #a8b8a7;border-radius:12px;background:#fafbf6;color:#647367;font-size:11px;cursor:pointer}.dev-upload:hover{background:#f3f7ee}.dev-upload input{position:absolute;inset:0;opacity:0;cursor:pointer}.dev-file{margin-top:9px;color:#597361;font-size:10px;overflow-wrap:anywhere}.dev-receipt{width:100%;max-height:190px;object-fit:contain;border-radius:9px;background:#f0f1eb;margin-top:10px}
    .dev-form-grid{display:grid;grid-template-columns:1fr 1fr;gap:15px}.dev-field{min-width:0}.dev-field.full{grid-column:1/-1}.dev-field label{display:block;margin-bottom:7px;color:#5a6b60;font-size:10px;font-weight:700}.dev-input,.dev-field textarea,.dev-field select{width:100%;border:1px solid #d7e0d7;border-radius:9px;background:#fffefa;color:var(--ink);outline:0;padding:11px 12px;font:500 11px/1.45 var(--app-font-sans,system-ui,sans-serif);transition:border-color .18s,box-shadow .18s}.dev-input:focus,.dev-field textarea:focus,.dev-field select:focus{border-color:#6d9c7e;box-shadow:0 0 0 3px #6d9c7e1b}.dev-field textarea{min-height:88px;resize:vertical}.dev-field textarea.dev-short{min-height:64px}.dev-color{height:41px;padding:4px!important}.dev-logo-row{display:flex;align-items:center;gap:14px}.dev-logo-preview{width:58px;height:58px;object-fit:cover;border:1px solid var(--line);border-radius:12px;background:#f3f5ee}.dev-logo-empty{display:grid;place-items:center;color:#819084}.dev-upload-inline{position:relative;display:inline-flex;align-items:center;gap:7px;border:1px solid var(--line);border-radius:9px;padding:10px 12px;color:#52685a;font-size:10px;font-weight:700;cursor:pointer}.dev-upload-inline input{position:absolute;inset:0;opacity:0;cursor:pointer}
    .dev-list{display:grid;gap:10px}.dev-row{display:grid;grid-template-columns:minmax(150px,1fr) minmax(100px,.65fr) minmax(120px,.8fr) auto;gap:15px;align-items:center;padding:15px;border:1px solid var(--line);border-radius:12px;background:#fffefa}.dev-row-main{min-width:0}.dev-row-main strong{display:block;font-size:11px}.dev-row-main small{display:block;color:var(--muted);margin-top:5px;font-size:9px}.dev-status{display:inline-flex;align-items:center;gap:5px;width:max-content;border-radius:99px;background:#eef4e8;color:#4d7158;padding:6px 9px;font-size:9px;font-weight:700;text-transform:capitalize}.dev-status.pending{color:#946633;background:#fbf1de}.dev-status.rejected,.dev-status.needs_reconnect{color:#9b5046;background:#fff0ed}.dev-row-actions{display:flex;gap:7px}.dev-row-actions .dev-btn{min-height:34px;padding:0 10px;font-size:10px}.dev-proof{display:inline-flex;align-items:center;gap:5px;color:var(--green);font-size:10px;font-weight:700}.dev-account-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px}.dev-account{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:15px;border:1px solid var(--line);border-radius:12px;background:#fffefa}.dev-account-id{display:flex;align-items:center;gap:11px;min-width:0}.dev-platform-icon{width:34px;height:34px;display:grid;place-items:center;background:#edf3e8;color:var(--green);border-radius:10px}.dev-account strong{display:block;font-size:11px;text-transform:capitalize}.dev-account small{display:block;color:var(--muted);font-size:9px;margin-top:4px}.dev-account .dev-btn{min-height:34px;padding:0 11px;font-size:10px}
    .dev-loading{display:grid;gap:10px}.dev-skeleton{height:54px;border-radius:10px;background:linear-gradient(100deg,#e9eee6 25%,#f3f5ef 42%,#e9eee6 60%);background-size:200% 100%;animation:dev-shimmer 1.3s infinite}.dev-empty{text-align:center;padding:30px 18px;border:1px dashed #d5dfd4;border-radius:12px;color:#728075;font-size:11px;line-height:1.6}.dev-empty svg{color:#779782;margin-bottom:9px}.dev-empty strong{display:block;color:#465c4d;font-size:12px}.dev-footer{display:flex;align-items:center;gap:8px;color:#829087;font-size:9px;margin-top:20px}.dev-footer svg{color:#648a6d}
    .dev-plan-price{display:block;margin-top:14px;color:var(--green-dark);font-size:16px}.dev-plan-price small{color:var(--muted);font-size:9px;font-weight:500}.dev-savings{display:block;margin-top:5px;color:#3e7752;font-size:9px;font-weight:700}.dev-radio input{accent-color:var(--green)}
    .dev-inline-dashboard{display:grid;gap:14px;color:var(--ink)}.dev-inline-heading{display:flex;justify-content:space-between;align-items:end;gap:15px}.dev-inline-heading h1{margin:7px 0 5px;font:700 clamp(25px,4vw,36px)/1.05 var(--app-font-serif,Georgia,serif);letter-spacing:-1px}.dev-inline-heading p{margin:0;color:var(--muted);font-size:11px}.dev-inline-summary{padding:17px 19px;border:1px solid var(--line);border-radius:15px;background:var(--surface)}.dev-inline-plan,.dev-inline-platforms{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.dev-inline-plan > div:first-of-type{display:grid;gap:6px;flex:1;min-width:220px}.dev-inline-plan strong{font-size:12px}.dev-inline-logo{width:40px;height:40px;object-fit:contain;border:1px solid var(--line);border-radius:10px;background:var(--paper)}.dev-inline-logo-empty{display:grid;place-items:center;color:var(--green)}.dev-inline-platforms{justify-content:space-between;padding-top:13px;margin-top:13px;border-top:1px solid var(--line)}.dev-inline-platforms > div{display:grid;gap:5px}.dev-inline-platforms strong{font-size:11px}.dev-inline-icons{display:flex;gap:5px}.dev-inline-icons span{display:grid;place-items:center;width:25px;height:25px;border:1px solid var(--line);border-radius:8px;color:var(--green);background:var(--paper)}.dev-inline-pending{margin:12px 0 0;color:#966629;font-size:10px}.dev-inline-pending a{font-weight:700;text-decoration:underline}.dev-inline-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.dev-inline-stats article{display:grid;gap:6px;padding:14px;border:1px solid var(--line);border-radius:12px;background:var(--surface)}.dev-inline-stats span{color:var(--muted);font-size:10px}.dev-inline-stats strong{font-size:22px}.dev-inline-stats small{color:var(--muted);font-size:9px;line-height:1.4}.dev-brand-facts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.dev-brand-facts span{display:grid;gap:5px;color:var(--muted);font-size:10px;overflow-wrap:anywhere}.dev-brand-facts strong{color:var(--ink);font-size:9px;text-transform:uppercase;letter-spacing:.4px}.dev-create-form{display:grid;gap:13px;padding-top:10px}.dev-field>span,.dev-post-platforms legend{display:block;margin-bottom:6px;color:#5a6b60;font-size:10px;font-weight:700}.dev-post-upload{width:max-content;max-width:100%;position:relative}.dev-post-upload input{position:absolute;inset:0;width:100%;opacity:0;cursor:pointer}.dev-post-platforms{display:flex;flex-wrap:wrap;gap:8px 13px;margin:0;padding:12px;border:1px solid var(--line);border-radius:10px}.dev-post-platforms legend{padding:0 4px}.dev-post-platforms label{display:inline-flex;align-items:center;gap:5px;color:var(--ink);font-size:10px}.dev-post-platforms input{accent-color:var(--green)}.dev-post-platforms p{margin:0;color:var(--muted);font-size:10px}.dev-formats{margin-top:17px;padding-top:17px;border-top:1px solid var(--line)}.dev-formats h3{margin:0;font-size:12px}.dev-format-tabs{display:flex;flex-wrap:wrap;gap:6px}.dev-format-tabs button{border:1px solid var(--line);border-radius:8px;background:transparent;color:var(--muted);padding:8px 10px;font-size:9px;cursor:pointer}.dev-format-tabs button.active{background:#edf4e8;border-color:#9bb9a0;color:var(--green-dark)}.dev-format-copy{padding:14px;border:1px solid var(--line);border-radius:10px;background:var(--paper);font-size:11px;line-height:1.6;white-space:pre-wrap}.dev-list details{grid-column:1/-1;color:var(--muted);font-size:10px}.dev-list details p{padding:9px;border-radius:8px;background:var(--paper);line-height:1.5;white-space:pre-wrap}.dev-list summary{cursor:pointer}.dev-inline-dashboard .dev-panel{background:var(--surface);border-color:var(--line);color:var(--ink)}.dev-inline-dashboard .dev-account,.dev-inline-dashboard .dev-row{background:var(--surface);border-color:var(--line)}.dev-inline-dashboard .dev-status{color:#42634b}
    .dev-template-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}.dev-template-card{display:grid;gap:8px;min-width:0;padding:12px;border:1px solid var(--line);border-radius:11px;background:var(--paper)}.dev-template-card strong{font-size:11px}.dev-template-card small{color:var(--muted);font-size:9px;line-height:1.45;overflow-wrap:anywhere}.dev-template-preview{display:grid;gap:12px;margin-top:14px;padding-top:14px;border-top:1px solid var(--line)}.dev-template-preview article{padding:11px;border:1px solid var(--line);border-radius:9px;background:var(--paper)}.dev-template-preview article strong{font-size:10px}.dev-template-preview article p{margin:7px 0 0;font-size:10px;line-height:1.5;white-space:pre-wrap}.dev-template-actions{display:flex;gap:8px;flex-wrap:wrap}.dev-template-idea{min-height:58px!important}
    .dark .dev-feature{--ink:#e4ece7;--muted:#a0aca4;--line:#33443b;--paper:#101a17;--surface:#17231e;--green:#62b991;--green-dark:#9dd9b4;--amber:#dab071;--red:#e29a8e;background:radial-gradient(ellipse at 90% 0%,#21352a 0,transparent 35%),var(--paper);color:var(--ink)}.dark .dev-plan,.dark .dev-account,.dark .dev-row,.dark .dev-summary,.dark .dev-input,.dark .dev-field textarea,.dark .dev-field select{background:#17231e;color:#e4ece7;border-color:#33443b}.dark .dev-plan.selected,.dark .dev-choice[aria-pressed=true],.dark .dev-radio.active{background:#21382b}.dark .dev-input::placeholder,.dark .dev-field textarea::placeholder{color:#96a69b}.dark .dev-plan-detail,.dark .dev-post-platforms label,.dark .dev-brand-facts strong{color:#ccd8ce}.dark .dev-inline-summary,.dark .dev-inline-stats article,.dark .dev-format-copy,.dark .dev-list details p{background:#17231e;border-color:#33443b}.dark .dev-inline-dashboard .dev-panel,.dark .dark .dev-feature .dev-panel{background:#17231e;border-color:#33443b;color:#e4ece7}.dark .dev-upload,.dark .dev-upload-inline{background:#17231e;border-color:#44564b;color:#c6d4ca}
     .dev-workspace-picker{display:grid;gap:4px;min-width:150px}.dev-workspace-picker span{color:var(--muted);font-size:9px;font-weight:700}.dev-workspace-picker select{height:34px;max-width:220px;padding:0 9px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--ink);font:650 10px var(--app-font-sans,system-ui,sans-serif)}.dev-workspace-picker select:disabled{opacity:.7}
      .dev-home-today-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.dev-home-today-grid article{display:grid;gap:6px;min-width:0;padding:13px;border:1px solid var(--line);border-radius:11px;background:var(--paper)}.dev-home-today-grid article span{color:var(--muted);font-size:9px;font-weight:700}.dev-home-today-grid article strong{font-size:12px;overflow-wrap:anywhere}.dev-home-today-grid article small{color:var(--muted);font-size:9px;line-height:1.45}.dev-weekly-learning{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:11px;padding:11px;border:1px solid #d4e5cd;border-radius:10px;background:#f0f6eb;color:#42634b;font-size:10px}.dev-home-recent-list{display:grid;gap:7px}.dev-home-recent-list article{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px;border:1px solid var(--line);border-radius:10px;background:var(--paper)}.dev-home-recent-list article>span{display:grid;gap:4px;min-width:0}.dev-home-recent-list strong{font-size:10px}.dev-home-recent-list small{color:var(--muted);font-size:9px}.dev-home-tools{display:grid;gap:12px}.dev-home-tools>summary{cursor:pointer;list-style:none;padding:13px 15px;border:1px solid var(--line);border-radius:12px;background:var(--surface);font-size:11px;font-weight:700}.dev-home-tools>summary::-webkit-details-marker{display:none}.dev-home-tools>summary:after{content:"+";float:right;color:var(--green);font-size:16px}.dev-home-tools[open]>summary:after{content:"−"}.dev-auto-plan-list{display:grid;gap:8px;margin:14px 0}.dev-auto-plan-list article,.dev-workflow-list article{display:grid;gap:8px;padding:13px;border:1px solid var(--line);border-radius:11px;background:var(--paper)}.dev-auto-plan-list article>strong{font-size:11px}.dev-auto-plan-list article>small{color:var(--muted);font-size:9px}.dev-auto-plan-list article>p,.dev-workflow-list article>p{margin:0;white-space:pre-wrap;font-size:10px;line-height:1.55}.dev-hook-list{margin-top:12px;padding:11px;border:1px solid var(--line);border-radius:10px;font-size:10px}.dev-hook-list summary,.dev-workflow-list summary{cursor:pointer;font-weight:700}.dev-hook-list ol{columns:2;column-gap:28px;padding-left:20px;color:var(--muted);font-size:9px;line-height:1.7}.dev-workflow-kpis{margin-bottom:12px}.dev-workflow-list{display:grid;gap:10px}.dev-workflow-post-title{display:grid;justify-items:start;gap:5px}.dev-workflow-post-title>strong{font-size:12px}.dev-workflow-post-title>small{color:var(--muted);font-size:9px}.dev-workflow-list details{font-size:10px}.dev-workflow-list details p{padding:8px;border-radius:8px;background:var(--surface);font-size:9px;line-height:1.5;white-space:pre-wrap}.dev-quality-flags{margin:0;padding-left:17px;color:#9a642f;font-size:9px;line-height:1.55}.dev-quality-warning{color:#9a642f;font-size:9px}.dev-calendar-day{display:grid;gap:8px;padding:12px 0;border-bottom:1px solid var(--line)}.dev-calendar-day>strong{font-size:11px}.dev-calendar-post{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:8px;padding:9px;border:1px solid var(--line);border-radius:9px;background:var(--paper)}.dev-calendar-post>strong{font-size:10px}.dev-calendar-post>small{grid-column:2;color:var(--muted);font-size:9px}.dev-calendar-empty{color:var(--muted);font-size:9px}.dev-automation-options{display:grid;gap:10px}.dev-automation-options>label{display:flex;align-items:flex-start;gap:10px;padding:13px;border:1px solid var(--line);border-radius:10px;background:var(--paper)}.dev-automation-options input{margin-top:2px;accent-color:var(--green)}.dev-automation-options span{display:grid;gap:5px}.dev-automation-options strong{font-size:10px}.dev-automation-options small{color:var(--muted);font-size:9px;line-height:1.5}
      .dark .dev-home-today-grid article,.dark .dev-home-recent-list article,.dark .dev-auto-plan-list article,.dark .dev-workflow-list article,.dark .dev-calendar-post,.dark .dev-automation-options>label{background:#17231e;border-color:#33443b}.dark .dev-weekly-learning{background:#21382b;border-color:#3c5b47;color:#d0e4d2}
      @keyframes dev-shimmer{to{background-position:-200% 0}}@media(max-width:720px){.dev-feature{padding:20px 15px 35px}.dev-top{margin-bottom:27px;flex-wrap:wrap}.dev-top .dev-workspace-picker{order:3;width:100%}.dev-top .dev-workspace-picker select{max-width:100%}.dev-heading{align-items:flex-start;flex-direction:column}.dev-plan-grid{grid-template-columns:1fr}.dev-plan{min-height:0}.dev-payment-grid{grid-template-columns:1fr}.dev-form-grid{grid-template-columns:1fr}.dev-field.full{grid-column:auto}.dev-row{grid-template-columns:1fr 1fr;gap:11px}.dev-row-actions{grid-column:1/-1}.dev-account-grid,.dev-home-today-grid{grid-template-columns:1fr}.dev-actions{align-items:stretch;flex-direction:column-reverse}.dev-actions .dev-btn{width:100%}.dev-template-grid{grid-template-columns:1fr}.dev-calendar-post{grid-template-columns:auto minmax(0,1fr)}.dev-calendar-post>.dev-proof{grid-column:1/-1}.dev-hook-list ol{columns:1}}@media(prefers-reduced-motion:reduce){.dev-feature *{animation-duration:.01ms!important;transition-duration:.01ms!important}}
    .dev-social-preview{display:grid;grid-template-columns:minmax(100px,.55fr) minmax(0,1fr);gap:10px;max-width:540px;padding:10px;border:1px solid var(--line);border-radius:12px;background:var(--surface)}.dev-social-preview>img{width:100%;max-height:240px;object-fit:cover;border-radius:8px;background:#161616}.dev-social-preview>div{display:grid;align-content:start;gap:6px}.dev-social-preview span,.dev-social-preview small{color:var(--muted);font-size:9px}.dev-social-preview strong{font-size:11px}.dev-social-preview p{margin:0;color:var(--ink);font-size:10px;line-height:1.55;white-space:pre-wrap}.dark .dev-social-preview{background:#17231e;border-color:#33443b}.dev-followup-list{display:grid;gap:7px;margin-top:12px}.dev-followup-list>div{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px;border:1px solid var(--line);border-radius:9px;background:var(--paper)}.dev-followup-list span{display:grid;gap:3px}.dev-followup-list strong{font-size:10px}.dev-followup-list small{color:var(--muted);font-size:9px}.dev-product-leaderboard{display:grid;gap:8px;list-style:none;margin:0;padding:0}.dev-product-leaderboard li{display:grid;grid-template-columns:28px minmax(0,1fr) auto;align-items:center;gap:10px;padding:11px;border:1px solid var(--line);border-radius:10px;background:var(--paper)}.dev-product-leaderboard li>div{display:grid;gap:4px}.dev-product-leaderboard strong{font-size:10px}.dev-product-leaderboard small{color:var(--muted);font-size:9px}.dev-leader-rank{display:grid;width:25px;height:25px;place-items:center;border-radius:8px;background:#edf4e8;color:var(--green);font-size:10px;font-weight:700}.dark .dev-product-leaderboard li{background:#17231e;border-color:#33443b}
    .dev-home-voice{display:grid;gap:6px;margin-top:12px;padding:10px;border:1px solid var(--line);border-radius:10px;background:var(--paper)}.dev-home-voice>span{color:var(--muted);font-size:9px;font-weight:700}.dev-home-voice .local-voice-actions{display:flex;align-items:flex-end;gap:8px}.dev-home-voice .local-voice-actions>.btn{flex:1 1 140px}.dev-home-voice .local-voice-language{color:var(--muted);font-size:9px}
    `}</style>;
}

function DevWhatsAppStyles() {
  return <style>{`
    .dev-wa-dashboard{display:grid;gap:14px}
    .dev-wa-summary{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:14px;border:1px solid var(--line);border-radius:11px;background:var(--paper)}
    .dev-wa-summary strong{font-size:12px}.dev-wa-summary span{color:var(--muted);font-size:10px}
    .dev-wa-post-actions{grid-column:1/-1;display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px;border:1px solid var(--line);border-radius:10px;background:var(--paper)}
    .dev-wa-post-actions>img,.dev-wa-product>img{width:44px;height:44px;flex:0 0 auto;object-fit:cover;border-radius:9px;background:var(--surface)}
    .dev-wa-post-actions>div:nth-child(2){display:grid;gap:4px;min-width:120px;flex:1}.dev-wa-post-actions strong,.dev-wa-product strong{font-size:10px}.dev-wa-post-actions small,.dev-wa-product small{color:var(--muted);font-size:9px;line-height:1.45}
    .dev-wa-link-row,.dev-wa-quick-replies,.dev-wa-catalogue{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    .dev-wa-order{min-height:36px;padding:0 11px;background:#168c69;color:#fff!important;border-color:#168c69}
    .dev-wa-order:hover:not(:disabled){background:#0c6c52}
    .dev-wa-setup-hint,.dev-wa-no-followups{grid-column:1/-1;margin:0;color:var(--muted);font-size:10px;line-height:1.5}
    .dev-wa-catalogue{padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--paper)}
    .dev-wa-catalogue>div{display:grid;gap:4px;min-width:180px;flex:1}.dev-wa-catalogue strong{font-size:10px}.dev-wa-catalogue small{color:var(--muted);font-size:9px}
    .dev-wa-followups{display:grid;gap:8px;padding:13px;border:1px solid #e8d9b7;border-radius:10px;background:#fff8e9;color:#624f30}
    .dev-wa-followups>strong{font-size:11px}.dev-wa-followups>span{font-size:9px;line-height:1.5}
    .dev-wa-lead{display:flex;align-items:center;justify-content:space-between;gap:9px;padding-top:8px;border-top:1px solid #ebdfc6;font-size:9px}
    .dev-wa-product-form{margin-bottom:17px;padding-bottom:17px;border-bottom:1px solid var(--line)}
    .dev-wa-check{display:inline-flex;align-items:center;gap:7px;color:var(--ink);font-size:10px}
    .dev-wa-check input{accent-color:var(--green)}
    .dev-wa-product-list{display:grid;gap:9px}
    .dev-wa-product{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:11px;border:1px solid var(--line);border-radius:11px;background:var(--surface)}
    .dev-wa-product-copy{display:grid;gap:4px;min-width:120px;flex:1}
    .dev-wa-product .dev-btn{min-height:32px;padding:0 9px;font-size:9px}
    .dark .dev-wa-summary,.dark .dev-wa-post-actions,.dark .dev-wa-catalogue,.dark .dev-wa-product{background:#17231e;border-color:#33443b}
    .dark .dev-wa-followups{background:#392d1d;border-color:#5d4a2d;color:#f0d49f}
    .dark .dev-wa-lead{border-color:#5d4a2d}
    @media(max-width:720px){.dev-wa-summary{align-items:flex-start;flex-direction:column}.dev-wa-link-row,.dev-wa-quick-replies{width:100%}.dev-wa-link-row .dev-btn,.dev-wa-quick-replies .dev-btn{flex:1}.dev-wa-catalogue{align-items:stretch;flex-direction:column}.dev-wa-catalogue .dev-btn{width:100%}.dev-wa-product{align-items:flex-start}.dev-wa-product .dev-wa-check{width:calc(50% - 6px)}.dev-wa-product .dev-btn{width:100%}.dev-wa-lead{align-items:flex-start;flex-direction:column}.dev-wa-lead .dev-btn{width:100%}}
  `}</style>;
}

function DevFrame({ title, description, children, back }: { title: string; description: string; children: ReactNode; back?: ReactNode }) {
  return <main className="dev-feature"><DevStyles /><div className="dev-wrap">
    <div className="dev-top"><div className="dev-brand"><span className="dev-mark"><Building2 size={18} /></span><span>Auto Content Studio</span></div><DevWorkspaceSwitcher /><span className="dev-environment"><i /> Isolated dev sandbox</span></div>
    {back}
    <header className="dev-heading"><div><span className="dev-kicker"><ShieldCheck size={13} /> Local development workspace</span><h1>{title}</h1><p>{description}</p></div></header>
    {children}
    <footer className="dev-footer"><LockKeyhole size={13} /> Local SQLite sandbox · No production accounts or payment processing</footer>
  </div></main>;
}

function DevLoading() {
  return <div className="dev-panel dev-loading" role="status" aria-label="Loading sandbox data"><span className="dev-skeleton" /><span className="dev-skeleton" /><span className="dev-skeleton" /></div>;
}

function DevError({ error, retry }: { error: string; retry: () => void }) {
  return <div className="dev-error" role="alert"><span>{error}</span><button type="button" onClick={retry} data-testid="button-retry"><RefreshCw size={12} /> Retry</button></div>;
}

function DevBack({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} className="dev-back"><ArrowLeft size={14} />{children}</Link>;
}

const plans: Array<{ key: Plan; description: string; detail: string }> = [
  { key: 'silver', description: 'A steady start for a growing business.', detail: 'Essential content tools' },
  { key: 'gold', description: 'More room to publish and build a rhythm.', detail: 'Expanded content capacity' },
  { key: 'platinum', description: 'The full workspace, without limits.', detail: 'Everything in one place' },
];
const billingTypes: Array<{ key: BillingType; label: string; note: string }> = [
  { key: 'monthly', label: 'Monthly', note: 'Billed each month' },
  { key: 'yearly', label: 'Yearly', note: 'Pay 10, get 12' },
  { key: 'lifetime', label: 'Lifetime', note: 'Founder · first 10 · 36 months' },
];
const planPrices: Record<Plan, Record<BillingType, number>> = {
  silver: { monthly: 300_000, yearly: 3_000_000, lifetime: 3_000_000 },
  gold: { monthly: 700_000, yearly: 7_000_000, lifetime: 7_000_000 },
  platinum: { monthly: 2_000_000, yearly: 20_000_000, lifetime: 20_000_000 },
};
const formatUGX = (amount: number) => `${amount.toLocaleString('en-UG')} UGX`;
const paymentMethodLabel = (method: string) => ({
  mtn_momo: 'MTN MoMo',
  airtel_momo: 'Airtel Money',
  card: 'Card',
  pesapal: 'Pesapal test',
}[method] || method);

export function DevBillingPage() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const dashboard = useDevDashboard();
  const packagePricesQuery = useQuery({
    queryKey: ['dev-sandbox-package-prices'],
    queryFn: () => devRequest<{ packagePrices: Record<Plan, Record<BillingType, number>> }>('/api/dev-sandbox/prices'),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [plan, setPlan] = useState<Plan>('gold');
  const [billingType, setBillingType] = useState<BillingType>('monthly');
  const [error, setError] = useState('');
  const choose = useMutation({
    mutationFn: () => devRequest<{ subscription: Subscription; amount: number; reference: string }>('/api/dev-sandbox/billing/select', {
      method: 'POST', body: JSON.stringify({ plan, billingType }),
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['dev-sandbox-dashboard'] });
      setLocation('/billing/payment');
    },
    onError: (cause: Error) => setError(cause.message),
  });
  if (!import.meta.env.DEV) return <DevFrame title="Development only" description="This billing workspace is available only in local development."><div className="dev-panel">Sandbox features are disabled in this environment.</div></DevFrame>;
  return <DevFrame title="Choose your plan" description="A clear package for the way your business creates and shares content." back={<DevBack href="/dashboard">Back to workspace</DevBack>}>
    {dashboard.isLoading ? <DevLoading /> : dashboard.isError ? <DevError error={dashboard.error.message} retry={() => void dashboard.refetch()} /> : <>
      {error && <DevError error={error} retry={() => setError('')} />}
      <section className="dev-panel">
        <div className="dev-panel-head"><div><h2>Packages for {dashboard.data?.workspaceName || 'your business'}</h2><p>Choose a package, then set the billing period that works for you.</p></div><WalletCards size={19} color="#587766" /></div>
        <div className="dev-plan-grid" role="group" aria-label="Select a package">
          {plans.map((item) => <button type="button" key={item.key} className={`dev-plan${plan === item.key ? ' selected' : ''}`} aria-pressed={plan === item.key} onClick={() => setPlan(item.key)} data-testid={`select-plan-${item.key}`}>
            <span className="dev-plan-label">{item.key} package{plan === item.key && <CheckCircle2 size={15} className="dev-plan-check" />}</span>
             <h3>{item.key[0].toUpperCase() + item.key.slice(1)}</h3><p>{item.description}</p>
              <strong className="dev-plan-price">{formatUGX(packagePricesQuery.data?.packagePrices[item.key][billingType] ?? planPrices[item.key][billingType])}<small> / {billingType === 'monthly' ? 'month' : billingType === 'yearly' ? 'year' : '36 months'}</small></strong>
             <span className="dev-plan-detail"><BadgeCheck size={13} />{item.key === 'silver' ? '20 posts · 3 platforms · 1 brand · Basic analytics' : item.key === 'gold' ? '40 posts · 6 platforms · AI captions · Approval flow' : '80 posts · all 8 platforms · Video Studio · Priority support'}</span>
          </button>)}
        </div>
        <div className="dev-billing-types" role="group" aria-label="Billing period">
           {billingTypes.map((item) => <button type="button" key={item.key} className="dev-choice" aria-pressed={billingType === item.key} onClick={() => setBillingType(item.key)} data-testid={`select-billing-${item.key}`}><strong>{item.label}</strong><br /><span>{item.note}</span>{item.key !== 'monthly' && <small className="dev-savings">You save 2 months</small>}</button>)}
        </div>
        <div className="dev-note"><CircleAlert size={15} /> Prices and payment are handled manually in this local sandbox. The selected amount and reference will appear on the next screen.</div>
        <div className="dev-actions"><span style={{ color: '#78857b', fontSize: 10 }}>Plan changes are stored in this isolated workspace.</span><button type="button" className="dev-btn" onClick={() => { setError(''); choose.mutate(); }} disabled={choose.isPending} data-testid="button-continue-billing">{choose.isPending ? 'Saving selection…' : <>Continue to payment <ArrowRight size={14} /></>}</button></div>
      </section>
    </>}
  </DevFrame>;
}

export function DevPaymentPage() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const dashboard = useDevDashboard();
  const [file, setFile] = useState<File | null>(null);
  const [filePath, setFilePath] = useState('');
  const [halfPayment, setHalfPayment] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'mtn_momo' | 'airtel_momo' | 'card' | 'pesapal'>('mtn_momo');
  const paymentOptions = useQuery({
    queryKey: ['dev-sandbox-payment-options'],
    queryFn: () => devRequest<{ manualMomoNumber: string; airtelMomoNumber: string }>('/api/dev-sandbox/payment-options'),
    retry: false,
  });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const upload = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error('Choose an image of your payment proof first.');
      const uploaded = await devRequest<{ fileId: string; path?: string }>('/api/dev-sandbox/files', {
        method: 'POST',
        headers: { 'x-file-name': file.name, 'x-file-kind': 'payment-proof', 'content-type': file.type || 'application/octet-stream' },
        body: file,
      });
      const path = uploaded.path;
      if (!path) throw new Error('The sandbox upload did not return a file path.');
      setFilePath(path);
      return devRequest<{ status?: string }>('/api/dev-sandbox/payments/proof', {
        method: 'POST',
        body: JSON.stringify({ fileId: uploaded.fileId, payHalf: halfPayment, paymentMethod }),
      });
    },
    onSuccess: async () => {
      setNotice('Proof submitted. Your payment is pending a local admin review.');
      setError('');
      await queryClient.invalidateQueries({ queryKey: ['dev-sandbox-dashboard'] });
    },
    onError: (cause: Error) => setError(cause.message),
  });
  const subscription = dashboard.data?.subscription;
  const amount = subscription?.amount ?? null;
  const displayedAmount = amount !== null && halfPayment && (subscription?.plan === 'silver' || subscription?.plan === 'gold') ? Math.ceil(amount / 2) : amount;
  const canPayHalf = subscription?.plan === 'silver' || subscription?.plan === 'gold';
  if (!import.meta.env.DEV) return <DevFrame title="Development only" description="Manual sandbox payments are disabled outside local development."><div className="dev-panel">Sandbox features are disabled in this environment.</div></DevFrame>;
  return <DevFrame title="Manual payment" description="Review your selection and submit a receipt for the local administrator to review." back={<DevBack href="/billing">Change package</DevBack>}>
    {dashboard.isLoading ? <DevLoading /> : dashboard.isError ? <DevError error={dashboard.error.message} retry={() => void dashboard.refetch()} /> : !subscription?.plan || !subscription.billingType
      ? <section className="dev-panel dev-empty"><FileText size={20} /><strong>No package selected</strong>Choose a package first to create a sandbox payment request.<div style={{ marginTop: 14 }}><Link href="/billing" className="dev-btn">Choose a package <ArrowRight size={13} /></Link></div></section>
      : <div className="dev-payment-grid">
        <section className="dev-panel">
          <div className="dev-panel-head"><div><h2>Payment instructions</h2><p>This is a manual placeholder flow. No real payment credentials are used.</p></div><CreditCard size={18} color="#587766" /></div>
          {error && <DevError error={error} retry={() => setError('')} />}{notice && <div className="dev-notice" role="status">{notice}</div>}
          <div className="dev-note" style={{ marginBottom: 17 }}><LockKeyhole size={15} /> Use your usual payment method outside this app. Upload an image of the receipt here; the local admin will mark it approved or rejected.</div>
          <div className="dev-field" style={{ marginBottom: 14 }}>
            <label htmlFor="payment-method">Payment method</label>
            <select id="payment-method" className="dev-input" value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value as typeof paymentMethod)}>
              <option value="mtn_momo">MTN MoMo</option>
              <option value="airtel_momo">Airtel Money</option>
              <option value="card">Card (manual record)</option>
              <option value="pesapal">Pesapal test (not connected)</option>
            </select>
            {(paymentMethod === 'card' || paymentMethod === 'pesapal') && <small style={{ display: 'block', marginTop: 7, color: '#77837c' }}>No card or Pesapal transaction will be created. This selection only labels the sandbox payment record.</small>}
          </div>
          <label className="dev-upload"><Upload size={17} /><span>{file ? 'Choose a different image' : 'Select payment proof image'}</span><input type="file" accept="image/*" onChange={(event) => { setFile(event.target.files?.[0] || null); setNotice(''); }} data-testid="input-payment-proof" /></label>
          {file && <div className="dev-file" data-testid="text-payment-proof-file">{file.name}</div>}
          {file && file.type.startsWith('image/') && <img className="dev-receipt" src={URL.createObjectURL(file)} alt="Selected payment proof preview" />}
          {filePath && <div className="dev-file">Uploaded proof: {filePath}</div>}
          <div className="dev-actions"><span style={{ color: '#78857b', fontSize: 10 }}>Payment status remains pending until reviewed.</span><button type="button" className="dev-btn" onClick={() => { setError(''); upload.mutate(); }} disabled={upload.isPending || !file} data-testid="button-submit-proof">{upload.isPending ? 'Uploading proof…' : <>Submit proof <ArrowRight size={14} /></>}</button></div>
        </section>
        <aside className="dev-panel">
          <div className="dev-panel-head"><div><h2>Your selection</h2><p>Sandbox payment summary</p></div><WalletCards size={18} color="#587766" /></div>
          <div className="dev-summary">
            <div className="dev-summary-row"><span>Package</span><strong>{subscription.plan[0].toUpperCase() + subscription.plan.slice(1)}</strong></div>
            <div className="dev-summary-row"><span>Billing</span><strong>{subscription.billingType}</strong></div>
            <div className="dev-summary-row"><span>Reference</span><strong>{subscription.reference || 'Pending'}</strong></div>
            <div className="dev-summary-row"><span>Amount to submit</span><strong className="dev-amount">{displayedAmount === null ? 'Set by sandbox' : formatUGX(displayedAmount)}</strong></div>
             <div className="dev-summary-row"><span>Pay to</span><strong>{paymentMethod === 'mtn_momo' ? `MTN MoMo · ${paymentOptions.data?.manualMomoNumber || '07XX XXX XXX'}` : paymentMethod === 'airtel_momo' ? `Airtel · ${paymentOptions.data?.airtelMomoNumber || '07XX XXX XXX'}` : paymentMethod === 'pesapal' ? 'Pesapal test · Not connected' : 'Card · Manual record only'}</strong></div>
            <div className="dev-summary-row"><span>Steps</span><strong>1. Pay to the placeholder number<br />2. Upload screenshot below</strong></div>
          </div>
          {canPayHalf && <label className={`dev-radio${halfPayment ? ' active' : ''}`} style={{ marginTop: 16 }}>
            <input type="checkbox" checked={halfPayment} onChange={(event) => setHalfPayment(event.target.checked)} data-testid="checkbox-pay-half" />
            Pay 50% now to start, balance in 7 days
          </label>}
        </aside>
      </div>}
  </DevFrame>;
}

export function DevPaymentsAdminPage() {
  const payments = useQuery({
    queryKey: ['dev-sandbox-admin-payments'],
    queryFn: () => devRequest<{
      payments: AdminPayment[];
      methodTotals: { mtn: number; airtel: number; card: number; pesapal: number };
      totalRevenue: number;
      pendingCount: number;
    }>('/api/dev-sandbox/admin/payments'),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const queryClient = useQueryClient();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const review = useMutation({
    mutationFn: ({ id, workspaceId, action }: { id: string; workspaceId: string; action: 'approve' | 'reject' }) => devRequest(`/api/dev-sandbox/admin/payments/${encodeURIComponent(id)}/review`, {
      method: 'POST',
      headers: { 'x-acs-dev-workspace': workspaceId },
      body: JSON.stringify({ action, ...(action === 'reject' && reasons[id]?.trim() ? { reason: reasons[id].trim() } : {}) }),
    }),
    onSuccess: async (_data, variables) => {
      setNotice(`Payment ${variables.action === 'approve' ? 'approved' : 'rejected'} in the development sandbox.`);
      setError('');
      await queryClient.invalidateQueries({ queryKey: ['dev-sandbox-admin-payments'] });
      await queryClient.invalidateQueries({ queryKey: ['dev-sandbox-dashboard'] });
    },
    onError: (cause: Error) => setError(cause.message),
  });
  const refund = useMutation({
    mutationFn: ({ id, workspaceId }: { id: string; workspaceId: string }) => devRequest<{ message: string }>(
      `/api/dev-sandbox/admin/payments/${encodeURIComponent(id)}/refund`,
      { method: 'POST', headers: { 'x-acs-dev-workspace': workspaceId }, body: JSON.stringify({}) },
    ),
    onSuccess: async (result) => {
      setNotice(result.message);
      setError('');
      await queryClient.invalidateQueries({ queryKey: ['dev-sandbox-admin-payments'] });
      await queryClient.invalidateQueries({ queryKey: ['dev-sandbox-dashboard'] });
      await queryClient.invalidateQueries({ queryKey: ['dev-sandbox-admin-overview'] });
    },
    onError: (cause: Error) => setError(cause.message),
  });
  const methodTotals = payments.data?.methodTotals;
  const revenueTotal = Math.max(1, payments.data?.totalRevenue || 0);
  const mtnStop = (methodTotals?.mtn || 0) / revenueTotal * 100;
  const airtelStop = mtnStop + (methodTotals?.airtel || 0) / revenueTotal * 100;
  const cardStop = airtelStop + (methodTotals?.card || 0) / revenueTotal * 100;
  if (!import.meta.env.DEV) return <DevFrame title="Development only" description="Payment review is available only in local development."><div className="dev-panel">Sandbox features are disabled in this environment.</div></DevFrame>;
  return <DevFrame title="Payment review" description="Review proof images and update subscription status in the isolated local sandbox." back={<DevBack href="/admin">Back to Admin</DevBack>}>
    {error && <DevError error={error} retry={() => setError('')} />}{notice && <div className="dev-notice" role="status">{notice}</div>}
    {payments.isLoading ? <DevLoading /> : payments.isError ? <DevError error={payments.error.message} retry={() => void payments.refetch()} /> : <>
      <section className="dev-panel" style={{ marginBottom: 14 }}>
        <div className="dev-panel-head"><div><h2>Revenue by payment method</h2><p>Approved local payment records only. This is not a record of money received.</p></div><CreditCard size={18} color="#587766" /></div>
        <div className="dev-payment-grid">
          <div aria-label="Revenue distribution by payment method" style={{
            width: 168, height: 168, borderRadius: '50%', margin: '0 auto',
            background: `conic-gradient(#0F766E 0 ${mtnStop}%, #E86A2C ${mtnStop}% ${airtelStop}%, #6959bd ${airtelStop}% ${cardStop}%, #c8d1cb ${cardStop}% 100%)`,
            border: '1px solid #dce4dc',
          }} />
          <div className="dev-list">
            {[
              ['MTN MoMo', payments.data?.methodTotals.mtn || 0, '#0F766E'],
              ['Airtel', payments.data?.methodTotals.airtel || 0, '#E86A2C'],
              ['Card', payments.data?.methodTotals.card || 0, '#6959bd'],
              ['Pesapal', payments.data?.methodTotals.pesapal || 0, '#c8d1cb'],
            ].map(([label, amount, color]) => <div key={String(label)} className="dev-row" style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><i style={{ width: 10, height: 10, borderRadius: '50%', background: String(color) }} />{label}</span>
              <strong>{formatUGX(Number(amount))}</strong>
            </div>)}
          </div>
        </div>
      </section>
      <section className="dev-panel">
      <div className="dev-panel-head"><div><h2>Submitted payments</h2><p>{payments.data?.payments.length || 0} records in local DEV data</p></div><button type="button" className="dev-btn secondary" onClick={() => void payments.refetch()} data-testid="button-refresh-payments"><RefreshCw size={13} /> Refresh</button></div>
      <div className="dev-note" style={{ marginBottom: 14 }}>Manual proof records show Needs Review. Pesapal is not connected in this sandbox. Refund actions only change local records; they do not return funds.</div>
      {payments.data?.payments.length ? <div className="dev-list">{payments.data.payments.map((payment) => <article className="dev-row" key={payment.id} data-testid={`row-payment-${payment.id}`}>
        <div className="dev-row-main"><strong>{payment.client}</strong><small>{payment.plan} · {payment.billingType} · {payment.reference}</small></div>
         <div><span className={`dev-status ${payment.status}`}>{payment.status}</span><small style={{ display: 'block', color: '#77837c', fontSize: 9, marginTop: 5 }}>{paymentMethodLabel(payment.paymentMethod)} · {payment.reconciliationStatus === 'needs_review' ? 'Needs Review' : payment.reconciliationStatus === 'test_not_connected' ? 'Test not connected' : payment.reconciliationStatus}</small><small style={{ display: 'block', color: '#77837c', fontSize: 9, marginTop: 4 }}>{new Date(payment.createdAt).toLocaleDateString()}</small></div>
       <div><strong style={{ fontSize: 12 }}>{formatUGX(payment.amount)}</strong>{payment.balance > 0 && <small style={{ display: 'block', color: '#77837c', fontSize: 9 }}>Balance: {formatUGX(payment.balance)}</small>}<br />{payment.proofUrl ? <a className="dev-proof" href={payment.proofUrl} target="_blank" rel="noreferrer" data-testid={`link-proof-${payment.id}`}><FileImage size={12} /> View proof</a> : <small style={{ color: '#839087', fontSize: 9 }}>No proof attached</small>}{payment.proofUrl && <img className="dev-receipt" src={payment.proofUrl} alt={`Payment proof for ${payment.client}`} loading="lazy" />}</div>
          {payment.status === 'pending' ? <div className="dev-row-actions"><input className="dev-input" aria-label={`Rejection reason for ${payment.client}`} placeholder="Reason if rejecting" value={reasons[payment.id] || ''} onChange={(event) => setReasons((current) => ({ ...current, [payment.id]: event.target.value }))} style={{ width: 130, padding: '8px' }} data-testid={`input-reason-${payment.id}`} /><button type="button" className="dev-btn" disabled={review.isPending} onClick={() => review.mutate({ id: payment.id, workspaceId: payment.workspaceId, action: 'approve' })} data-testid={`button-approve-${payment.id}`}><Check size={13} /> Approve</button><button type="button" className="dev-btn danger" disabled={review.isPending} onClick={() => review.mutate({ id: payment.id, workspaceId: payment.workspaceId, action: 'reject' })} data-testid={`button-reject-${payment.id}`}><X size={13} /> Reject</button></div> : <div className="dev-row-actions"><span className="dev-status"><CheckCircle2 size={12} /> Reviewed</span>{payment.rejectionReason && <small>{payment.rejectionReason}</small>}{payment.status === 'approved' && <button type="button" className="dev-btn danger" disabled={refund.isPending} onClick={() => { if (window.confirm('Mark this sandbox payment refunded and pause the business? No funds will be returned.')) refund.mutate({ id: payment.id, workspaceId: payment.workspaceId }); }} data-testid={`button-refund-${payment.id}`}>Refund</button>}</div>}
      </article>)}</div> : <div className="dev-empty"><Clock3 size={20} /><strong>No payments waiting</strong>New payment proofs will appear here when submitted.</div>}
      </section>
    </>}
  </DevFrame>;
}

const emptyBrand: DevBrand = { businessName: '', logoUrl: '', primaryColor: '#286b58', secondaryColor: '#d7edaa', bio: '', phone: '', whatsappNumber: '', location: '', productsServices: '', prices: '', tone: 'professional', targetAudience: '' };

export function ConnectedAccountsPanel() {
  const queryClient = useQueryClient();
  const accounts = useQuery({
    queryKey: ['dev-sandbox-accounts'],
    queryFn: () => devRequest<{ accounts: DevAccount[]; platformLimit: number }>('/api/dev-sandbox/accounts'),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [error, setError] = useState('');
  const connect = useMutation({
    mutationFn: (platform: string) => devRequest<{ account: DevAccount; platformLimit: number }>(`/api/dev-sandbox/accounts/${encodeURIComponent(platform)}/connect`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: async () => {
      setError('');
      await queryClient.invalidateQueries({ queryKey: ['dev-sandbox-accounts'] });
      await queryClient.invalidateQueries({ queryKey: ['dev-sandbox-dashboard'] });
    },
    onError: (cause: Error) => setError(cause.message),
  });
  const supported = ['facebook', 'instagram', 'tiktok', 'whatsapp', 'x', 'youtube', 'linkedin', 'google_business'];
  const platformLabels: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', whatsapp: 'WhatsApp', x: 'X', youtube: 'YouTube', linkedin: 'LinkedIn', google_business: 'Google Business' };
  const platformIcon = (platform: string) => {
    const Icon = platform === 'facebook' ? Facebook : platform === 'instagram' ? Instagram : platform === 'tiktok' ? Music2 : platform === 'whatsapp' ? MessageCircle : platform === 'youtube' ? Youtube : platform === 'linkedin' ? Linkedin : platform === 'google_business' ? BriefcaseBusiness : AtSign;
    return <Icon size={16} />;
  };
  return <section className="dev-panel">
    <div className="dev-panel-head"><div><h2>Connected accounts</h2><p>Local connection controls only. No OAuth flow or social credentials are used.</p></div><Link2 size={18} color="#587766" /></div>
    {error && <DevError error={error} retry={() => setError('')} />}
    {accounts.isLoading ? <div className="dev-loading"><span className="dev-skeleton" /><span className="dev-skeleton" /></div> : accounts.isError ? <DevError error={accounts.error.message} retry={() => void accounts.refetch()} /> : <>
      <div className="dev-note" style={{ marginBottom: 14 }}><CircleAlert size={15} /> {accounts.data?.accounts.filter((account) => account.status === 'connected').length || 0} of {accounts.data?.platformLimit ?? 0} account slots used. Connect buttons only update sandbox state.</div>
      <div className="dev-account-grid">{supported.map((platform) => {
        const account = accounts.data?.accounts.find((item) => item.platform.toLowerCase() === platform);
        const connected = account?.status === 'connected';
        return <article key={platform} className="dev-account" data-testid={`account-${platform}`}>
          <div className="dev-account-id"><span className="dev-platform-icon">{platformIcon(platform)}</span><div><strong>{platformLabels[platform]}</strong><small>{connected ? `${(account.followers || 0).toLocaleString()} followers · Connected` : account?.status === 'needs_reconnect' ? 'Needs Reconnect' : 'Not Connected'}</small></div></div>
          <button type="button" className={`dev-btn${connected ? ' secondary' : ''}`} disabled={connect.isPending || (connected && !!account)} onClick={() => connect.mutate(platform)} data-testid={`button-connect-${platform}`}>{connected ? <><Check size={13} /> Connected</> : connect.isPending ? 'Saving…' : account?.status === 'needs_reconnect' ? 'Reconnect' : 'Connect'}</button>
        </article>;
      })}</div>
    </>}
  </section>;
}

function PlatformMark({ platform }: { platform: string }) {
  const Icon = platform === 'facebook' ? Facebook
    : platform === 'instagram' ? Instagram
      : platform === 'tiktok' ? Music2
        : platform === 'whatsapp' ? MessageCircle
          : platform === 'youtube' ? Youtube
            : platform === 'linkedin' ? Linkedin
              : platform === 'google_business' ? BriefcaseBusiness : AtSign;
  return <Icon size={15} aria-hidden="true" />;
}

const platformNames: Record<string, string> = {
  facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', whatsapp: 'WhatsApp',
  x: 'X', youtube: 'YouTube', linkedin: 'LinkedIn', google_business: 'Google Business',
};

type DevGeneratedImage = {
  id: string;
  aspect_ratio: string;
  style: string;
  url: string;
  alt_text?: string;
  provider: string;
  status: string;
  width: number;
  height: number;
};
type DevGeneratedContent = {
  captions: string[];
  hashtags: string[];
  keywords: string[];
  hook: string;
  titles: string[];
  script_outline: string;
  platforms: Record<string, string>;
  provider_used: string;
  status: string;
  warning?: string;
  aeo?: Record<string, unknown>;
  seo?: Record<string, unknown>;
  geo?: Record<string, unknown>;
  viral?: { score?: number; [key: string]: unknown };
  sales?: Record<string, unknown>;
  competitor?: Record<string, unknown>;
};
type DevGeneration = {
  id: string;
  topic: string;
  workspaceId: string;
  ai: DevGeneratedContent;
  images: { images: DevGeneratedImage[]; provider_used: string; status: string };
  createdAt: string;
};

function DevFoundationGenerator() {
  const queryClient = useQueryClient();
  const [topic, setTopic] = useState('');
  const [result, setResult] = useState<DevGeneration | null>(null);
  const [bulkTopics, setBulkTopics] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [historyProvider, setHistoryProvider] = useState('');
  const [language, setLanguage] = useState('English');
  const [includeEmoji, setIncludeEmoji] = useState(false);
  const [activeTab, setActiveTab] = useState('facebook');
  const [scheduleAt, setScheduleAt] = useState(() => {
    const date = new Date(Date.now() + 60 * 60 * 1000);
    date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
    return date.toISOString().slice(0, 16);
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const history = useQuery({
    queryKey: ['dev-sandbox-generation-history', historySearch, historyProvider],
    queryFn: () => devRequest<{ generations: DevGeneration[] }>(
      `/api/history?q=${encodeURIComponent(historySearch)}&provider=${encodeURIComponent(historyProvider)}`,
    ),
    retry: false,
  });
  const schedules = useQuery({
    queryKey: ['dev-content-schedules'],
    queryFn: () => devRequest<{ schedules: Array<{ id: string; topic: string; scheduledAt: string; status: string }> }>('/api/schedules'),
    retry: false,
    refetchInterval: 30_000,
  });
  const stats = useQuery({
    queryKey: ['dev-generation-stats'],
    queryFn: () => devRequest<{ total_generated: number; total_posted: number; total_preview_only: number; success_rate: number; average_viral_score: number }>('/api/stats'),
    retry: false,
  });
  const templates = useQuery({
    queryKey: ['dev-generation-templates'],
    queryFn: () => devRequest<{ templates: Array<{ id: string; name: string; prompt: string }> }>('/api/templates'),
    retry: false,
  });
  const perform = async (path: string, body: Record<string, unknown>) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const payload = await devRequest<Record<string, unknown>>(path, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      const generated = payload.generation as DevGeneration | undefined;
      const batch = payload.generations as DevGeneration[] | undefined;
      if (generated) setResult(generated);
      else if (batch?.length) setResult(batch[0]);
      if (typeof payload.note === 'string') setNotice(payload.note);
      else if (payload.publish && typeof payload.publish === 'object') {
        setNotice((payload.publish as { message?: string }).message || 'Saved in the local preview.');
      } else setNotice('Saved in the isolated development workspace.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['dev-sandbox-generation-history'] }),
        queryClient.invalidateQueries({ queryKey: ['dev-content-schedules'] }),
        queryClient.invalidateQueries({ queryKey: ['dev-generation-stats'] }),
      ]);
      return payload;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The request could not complete.');
      return null;
    } finally {
      setBusy(false);
    }
  };
  const generateNow = () => {
    if (!topic.trim()) return;
    void perform('/api/generate', { topic, language, includeEmoji });
  };
  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice('Copied to clipboard.');
    } catch {
      setError('Clipboard access is unavailable in this browser.');
    }
  };
  const download = (fileName: string, content: string, type: string) => {
    const anchor = document.createElement('a');
    anchor.href = URL.createObjectURL(new Blob([content], { type }));
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
  };
  const contentForTab = () => {
    if (!result) return '';
    if (['facebook', 'instagram', 'tiktok', 'youtube', 'x'].includes(activeTab)) {
      return result.ai.platforms[activeTab] || '';
    }
    if (activeTab === 'aeo-seo') return JSON.stringify({ aeo: result.ai.aeo, seo: result.ai.seo, geo: result.ai.geo }, null, 2);
    if (activeTab === 'viral') return JSON.stringify(result.ai.viral, null, 2);
    if (activeTab === 'sales') return JSON.stringify(result.ai.sales, null, 2);
    return JSON.stringify(result.ai.competitor, null, 2);
  };
  const scheduleCurrent = () => {
    if (!result) return;
    void perform('/api/schedule', { generationId: result.id, scheduledAt: new Date(scheduleAt).toISOString() });
  };
  const useHistoryItem = (entry: DevGeneration) => {
    setResult(entry);
    setTopic(entry.topic);
    setNotice('Loaded this saved generation for reuse.');
  };
  return <section className="dev-panel" aria-labelledby="dev-foundation-title">
    <style>{`
      .dev-generated-result{display:grid;gap:16px;margin-top:15px;padding:14px;border:1px solid #dce4dc;border-radius:11px;background:#f7f9f4;min-width:0}
      .dev-generated-images{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
      .dev-generated-image{display:grid;gap:6px;padding:8px;border:1px solid #dce4dc;border-radius:9px;background:#fff}
      .dev-generated-image img{display:block;width:100%;aspect-ratio:3/2;object-fit:cover;border-radius:6px}
      .dev-generated-image strong{font-size:10px}.dev-generated-image small,.dev-generation-history small{color:#77837c;font-size:10px}
      .dev-generated-copy{display:grid;gap:10px}.dev-generated-copy h3,.dev-generated-copy h4{margin:0;font-size:11px}
      .dev-caption-list,.dev-platform-copy{display:grid;gap:7px}
      .dev-caption-list article,.dev-platform-copy article{padding:9px;border:1px solid #e3e9e1;border-radius:8px;background:#fff;font-size:11px;line-height:1.5}
      .dev-platform-copy{grid-template-columns:repeat(2,minmax(0,1fr))}.dev-generated-copy p{margin:0;color:#53645b;font-size:11px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}
      .dev-generated-meta{display:flex;gap:12px;flex-wrap:wrap;color:#617368;font-size:10px}
      .dev-generation-history small{color:#77837c;font-size:10px}.dev-generation-history{display:grid;gap:8px;margin-top:16px;padding-top:13px;border-top:1px solid #e3e9e1}
      .dev-generation-history article{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:8px;padding:8px 0;border-top:1px solid #edf0eb;font-size:11px}
      .dev-tool-row{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}.dev-tool-row button,.dev-tool-row select,.dev-tool-row input{max-width:100%;min-height:36px}
      .dev-output-tabs{display:flex;gap:6px;overflow-x:auto;padding:5px 1px}.dev-output-tabs button{white-space:nowrap}
      .dev-calendar-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px}.dev-calendar-cell{min-height:58px;padding:5px;border:1px solid #dce4dc;border-radius:7px;font-size:9px;overflow-wrap:anywhere}
      .dev-stat-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;margin:12px 0}.dev-stat-grid article{padding:10px;border:1px solid #dce4dc;border-radius:8px;background:#fff}.dev-stat-grid strong{display:block;font-size:18px}
      @media(max-width:700px){.dev-generated-images{grid-template-columns:repeat(2,minmax(0,1fr))}.dev-platform-copy{grid-template-columns:1fr}.dev-calendar-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.dev-stat-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.dev-generation-history article{grid-template-columns:1fr}}
      .dark .dev-generated-result,.dark .dev-generated-image,.dark .dev-caption-list article,.dark .dev-platform-copy article{background:#17231e;border-color:#33443b}.dark .dev-generated-copy p{color:#ccd8ce}.dark .dev-generation-history{border-color:#33443b}.dark .dev-generation-history article{border-color:#293a31}
      .dark .dev-stat-grid article,.dark .dev-calendar-cell{background:#17231e;border-color:#33443b}
    `}</style>
    <div className="dev-panel-head"><div><h2 id="dev-foundation-title">Content Studio</h2><p>Generate platform copy, AEO/SEO, viral ideas, sales copy and safe competitor research prompts.</p></div><Sparkles size={18} color="#587766" /></div>
    <div className="dev-stat-grid" aria-label="Content statistics">
      <article><small>Total Generated</small><strong>{stats.data?.total_generated ?? 0}</strong></article>
      <article><small>Total Posted</small><strong>{stats.data?.total_posted ?? 0}</strong></article>
      <article><small>Success Rate</small><strong>{stats.data?.success_rate ?? 0}%</strong></article>
      <article><small>Avg Viral Score</small><strong>{stats.data?.average_viral_score ?? 0}</strong></article>
      <article><small>Local Previews</small><strong>{stats.data?.total_preview_only ?? 0}</strong></article>
    </div>
    <form onSubmit={(event) => { event.preventDefault(); generateNow(); }}>
      <label className="dev-field"><span>What is this video about?</span><textarea className="dev-input" value={topic} onChange={(event) => setTopic(event.target.value.slice(0, 500))} maxLength={500} required placeholder="Describe a product, service, or video idea" data-testid="input-foundation-topic" /></label>
      <div className="dev-tool-row">
        <label>Language <select value={language} onChange={(event) => setLanguage(event.target.value)}><option>English</option><option>Luganda</option><option>Swahili</option><option>French</option><option>Spanish</option></select></label>
        <label><input type="checkbox" checked={includeEmoji} onChange={(event) => setIncludeEmoji(event.target.checked)} /> Include emojis</label>
        <label>Template <select defaultValue="" onChange={(event) => { const selected = templates.data?.templates.find((item) => item.id === event.target.value); if (selected) setTopic((current) => current ? `${current}. ${selected.prompt}`.slice(0, 500) : selected.prompt); }}>
          <option value="">Choose a content template</option>{templates.data?.templates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
      </div>
      {error && <DevError error={error} retry={generateNow} />}
      {notice && <p role="status" style={{ color: '#286b58', fontSize: 11 }}>{notice}</p>}
      <div className="dev-tool-row">
        <button className="dev-btn" type="submit" style={{ background: '#286b58', color: '#fff' }} disabled={busy || !topic.trim()} data-testid="button-foundation-generate">
          {busy ? 'Working…' : 'Generate'}
        </button>
        <button type="button" className="dev-btn" disabled={busy || !bulkTopics.trim()} onClick={() => {
          const topics = bulkTopics.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 3);
          void perform('/api/generate-bulk', { topics, language, includeEmoji });
        }}>Generate Bulk (up to 3)</button>
        <button type="button" className="dev-btn" disabled={busy || !topic.trim()} onClick={() => void perform('/api/generate-calendar', { niche: topic, days: 30, language })}>Generate 30-Day Calendar</button>
        <button type="button" className="dev-btn" disabled={busy || !topic.trim()} onClick={() => void perform('/api/generate-series', { topic, days: 7, language })}>Generate 7-Day Series</button>
      </div>
      <label className="dev-field"><span>Bulk topics — one per line, up to 3</span><textarea className="dev-input" value={bulkTopics} onChange={(event) => setBulkTopics(event.target.value)} maxLength={1500} rows={3} placeholder={'New product launch\nCustomer FAQ\nBehind the scenes'} /></label>
      <small style={{ display: 'block', marginTop: 8, color: '#77837c' }}>Image generation may use your account’s Pollen allowance. Requests run only after you click Generate. Local scheduler and Post Now are preview-only; no external platform post is sent.</small>
    </form>
    {result && <div className="dev-generated-result" data-testid="foundation-generation-result">
      <div className="dev-generated-meta">
        <strong>{result.topic}</strong><span>Copy: {result.ai.provider_used} · {result.ai.status}</span><span>Images: {result.images.provider_used} · {result.images.status}</span>
        <span>Viral score: {result.ai.viral?.score ?? 0}/100</span>
      </div>
      {result.ai.warning && <p role="status" style={{ color: '#a23b32', fontSize: 11 }}>{result.ai.warning}</p>}
      <div className="dev-generated-images" aria-label="Generated image variations">
        {result.images.images.map((image) => <article className="dev-generated-image" key={image.id}>
          <img src={image.url} alt={image.alt_text || `${result.topic}, ${image.aspect_ratio}, ${image.style} style`} loading="lazy" />
          <strong>{image.aspect_ratio} · {image.style}</strong><small>{image.status === 'generated' ? image.provider : 'Local placeholder'}</small>
        </article>)}
      </div>
      <div className="dev-tool-row">
        <button type="button" onClick={() => void copyText(JSON.stringify(result.ai, null, 2))}>Copy All Pack</button>
        <label>Schedule at <input type="datetime-local" value={scheduleAt} onChange={(event) => setScheduleAt(event.target.value)} /></label>
        <button type="button" disabled={busy} onClick={scheduleCurrent}>Schedule</button>
        <button type="button" disabled={busy} onClick={() => void perform('/api/post-now', { generationId: result.id })}>Post Now</button>
        <button type="button" disabled={busy} onClick={() => void perform('/api/regenerate', { id: result.id, language, includeEmoji })}>Regenerate</button>
        <button type="button" onClick={() => download('content-pack.json', JSON.stringify(result, null, 2), 'application/json')}>Export JSON</button>
        <button type="button" onClick={() => download('content-pack.txt', JSON.stringify(result.ai, null, 2), 'text/plain')}>Export TXT</button>
        <button type="button" onClick={() => window.print()}>Export PDF</button>
      </div>
      <div className="dev-output-tabs" role="tablist" aria-label="Content output sections">
        {['facebook', 'instagram', 'tiktok', 'youtube', 'x', 'aeo-seo', 'viral', 'sales', 'competitor'].map((tab) =>
          <button type="button" key={tab} role="tab" aria-selected={activeTab === tab} onClick={() => setActiveTab(tab)}>{tab === 'aeo-seo' ? 'AEO / SEO' : tab[0].toUpperCase() + tab.slice(1)}</button>)}
      </div>
      <div className="dev-generated-copy">
        <h3>{activeTab === 'aeo-seo' ? 'AEO / SEO / GEO' : `${activeTab[0].toUpperCase()}${activeTab.slice(1)} output`}</h3>
        <p>{contentForTab()}</p>
        <button type="button" onClick={() => void copyText(contentForTab())}>Copy this section</button>
      </div>
    </div>}
    <div className="dev-generation-history">
      <strong>History</strong>
      <div className="dev-tool-row">
        <input aria-label="Search history" placeholder="Search saved topics" value={historySearch} onChange={(event) => setHistorySearch(event.target.value)} />
        <select aria-label="Filter history by provider" value={historyProvider} onChange={(event) => setHistoryProvider(event.target.value)}><option value="">All providers</option><option value="gemini">Gemini</option><option value="groq">Groq</option><option value="local">Local fallback</option></select>
        <button type="button" onClick={() => download('history.json', JSON.stringify(history.data?.generations || [], null, 2), 'application/json')}>Export History</button>
      </div>
      {history.isLoading ? <span>Loading history…</span> : history.isError ? <span>History is unavailable.</span> : history.data?.generations.length
        ? history.data.generations.slice(0, 20).map((entry) => <article key={entry.id}>
          <span><strong>{entry.topic}</strong><small>{entry.ai?.captions?.[0] || ''}</small><small>{new Date(entry.createdAt).toLocaleString()}</small></span>
          <span className="dev-tool-row">
            <button type="button" onClick={() => useHistoryItem(entry)}>View / Reuse</button>
            <button type="button" onClick={() => void copyText(JSON.stringify(entry, null, 2))}>Copy</button>
            <button type="button" onClick={async () => { if (window.confirm('Delete this local history item?')) { await devRequest(`/api/history/${encodeURIComponent(entry.id)}`, { method: 'DELETE' }); await queryClient.invalidateQueries({ queryKey: ['dev-sandbox-generation-history'] }); if (result?.id === entry.id) setResult(null); } }}>Delete</button>
          </span>
        </article>)
        : <span>No generations yet.</span>}
    </div>
    <div className="dev-generation-history">
      <strong>30-day calendar</strong>
      <div className="dev-calendar-grid">
        {Array.from({ length: 30 }, (_, index) => {
          const date = new Date(); date.setDate(date.getDate() + index);
          const matches = schedules.data?.schedules.filter((item) => new Date(item.scheduledAt).toDateString() === date.toDateString()) || [];
          return <article className="dev-calendar-cell" key={date.toISOString()}><strong>{date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</strong>
            {matches.map((item) => <small key={item.id} style={{ display: 'block' }}>{item.topic} · {item.status}</small>)}
          </article>;
        })}
      </div>
      <div className="dev-tool-row">
        <button type="button" disabled={busy} onClick={() => void perform('/api/schedule-all', { generationIds: history.data?.generations.slice(0, 30).map((entry) => entry.id) || [] })}>Schedule All Saved</button>
        <button type="button" onClick={() => void queryClient.invalidateQueries({ queryKey: ['dev-content-schedules'] })}>Refresh Calendar</button>
      </div>
      <small>Scheduler runs every 5 minutes in the isolated DEV sandbox and marks due items as local previews only.</small>
    </div>
  </section>;
}

export function DevDashboardHome() {
  const queryClient = useQueryClient();
  const dashboard = useDevDashboard();
  const [localOrders, setLocalOrders] = useState<LocalOrderSnapshot>(() => readLocalOrderSnapshot());
  const brandQuery = useQuery({
    queryKey: ['dev-sandbox-brand'],
    queryFn: () => devRequest<{ brand: DevBrand }>('/api/dev-sandbox/brand'),
    retry: false,
  });
  const whatsappProducts = useQuery({
    queryKey: ['dev-sandbox-whatsapp-products'],
    queryFn: () => devRequest<{ products: DevWhatsAppProduct[]; whatsappNumber: string; catalogueAvailable: boolean }>('/api/dev-sandbox/whatsapp/products'),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const whatsappStats = useQuery({
    queryKey: ['dev-sandbox-whatsapp-stats'],
    queryFn: () => devRequest<DevWhatsAppStats>('/api/dev-sandbox/whatsapp/stats'),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const templates = useQuery({
    queryKey: ['dev-sandbox-templates', dashboard.data?.workspaceId],
    queryFn: () => devRequest<{ workspaceId: string; workspaceName: string; templates: DevContentTemplate[] }>('/api/dev-sandbox/templates'),
    enabled: Boolean(dashboard.data?.workspaceId),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [idea, setIdea] = useState('');
  const [templateIdea, setTemplateIdea] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templatePreview, setTemplatePreview] = useState<DevTemplatePreview | null>(null);
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([]);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [saveError, setSaveError] = useState('');
  const [savedPost, setSavedPost] = useState<SavedDevPost | null>(null);
  const [activeFormat, setActiveFormat] = useState('');
  const [copiedReply, setCopiedReply] = useState('');
  const previewTemplate = useMutation({
    mutationFn: ({ id, prompt }: { id: string; prompt: string }) =>
      devRequest<DevTemplatePreview>(`/api/dev-sandbox/templates/${encodeURIComponent(id)}/preview`, {
        method: 'POST',
        body: JSON.stringify({ idea: prompt }),
      }),
    onSuccess: setTemplatePreview,
  });
  const connected = dashboard.data?.platforms.accounts.filter((account) => account.status === 'connected') || [];
  const subscription = dashboard.data?.subscription;
  const enabledOrderProducts = whatsappProducts.data?.products.filter((product) => product.orderEnabled) || [];
  const markSold = useMutation({
    mutationFn: (clickId: string) => devRequest(`/api/dev-sandbox/whatsapp/clicks/${encodeURIComponent(clickId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ action: 'sold' }),
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['dev-sandbox-whatsapp-stats'] });
    },
  });
  const savePost = useMutation({
    mutationFn: async () => {
      let mediaFileId: string | undefined;
      if (mediaFile) {
        const upload = await devRequest<{ fileId: string }>('/api/dev-sandbox/files', {
          method: 'POST',
          headers: { 'x-file-name': mediaFile.name, 'x-file-kind': 'post-media', 'content-type': mediaFile.type },
          body: mediaFile,
        });
        mediaFileId = upload.fileId;
      }
      return devRequest<{ post: SavedDevPost; usage: { used: number; limit: number } }>('/api/dev-sandbox/posts', {
        method: 'POST',
        body: JSON.stringify({ title, idea, platforms: selectedPlatforms, mediaFileId, templateId: selectedTemplateId || undefined }),
      });
    },
    onSuccess: async (result) => {
      setSavedPost(result.post);
      setActiveFormat(Object.keys(result.post.formats)[0] || '');
      setTitle('');
      setIdea('');
      setSelectedTemplateId('');
      setSelectedPlatforms([]);
      setMediaFile(null);
      setSaveError('');
      setFormOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['dev-sandbox-dashboard'] });
    },
    onError: (error: Error) => setSaveError(error.message),
  });
  const togglePlatform = (platform: string) => setSelectedPlatforms((current) =>
    current.includes(platform) ? current.filter((value) => value !== platform) : [...current, platform],
  );
  const useTemplateInPost = (preview: DevTemplatePreview) => {
    setSelectedTemplateId(preview.template.id);
    setTitle(`${preview.template.name} · ${dashboard.data?.workspaceName || 'Business'}`);
    setIdea(templateIdea.trim() || `Promote the ${preview.template.name} service.`);
    setSaveError('');
    setFormOpen(true);
    document.querySelector('.dev-inline-create')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const copyQuickReply = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReply(key);
      window.setTimeout(() => setCopiedReply(''), 1800);
    } catch {
      setCopiedReply('');
    }
  };
  const planName = subscription?.plan ? `${subscription.plan[0].toUpperCase()}${subscription.plan.slice(1)}` : 'No package';
  const billingName = subscription?.billingType ? `${subscription.billingType[0].toUpperCase()}${subscription.billingType.slice(1)}` : 'Not selected';
  const statusLabel = subscription?.status === 'active'
    ? `Active${subscription.renewalAt ? ` — Renews ${new Date(subscription.renewalAt).toLocaleDateString()}` : ''}`
    : subscription?.status === 'pending' ? 'Payment Pending — Waiting Approval'
      : subscription?.status === 'rejected' ? 'Payment rejected — choose a package again' : 'Inactive';
  const posts = dashboard.data?.posts || [];
  const refreshLocalOrders = () => setLocalOrders(readLocalOrderSnapshot());
  useEffect(() => {
    window.addEventListener('storage', refreshLocalOrders);
    window.addEventListener('acs:orders-updated', refreshLocalOrders);
    return () => {
      window.removeEventListener('storage', refreshLocalOrders);
      window.removeEventListener('acs:orders-updated', refreshLocalOrders);
    };
  }, []);
  const nextSuggestion = enabledOrderProducts[0]?.name || brandQuery.data?.brand.productsServices.split(/[,\n]/).map((item) => item.trim()).find(Boolean) || 'your next product or service';
  const kampalaWeekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Kampala', weekday: 'short' }).format(new Date());
  const kampalaHour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Kampala', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));

  return <div className="dev-inline-dashboard">
    <DevStyles />
    <DevWhatsAppStyles />
    <header className="dev-inline-heading">
      <div><span className="dev-kicker"><Building2 size={13} /> Local development workspace</span><h1>{dashboard.data?.workspaceName || 'My Business'}</h1><p>One brand, one content brain, one place to manage publishing.</p></div>
      <div style={{ display: 'flex', alignItems: 'end', gap: 10, flexWrap: 'wrap' }}><DevWorkspaceSwitcher /><Link href="/settings" className="dev-btn secondary"><Palette size={14} /> Edit Brand Profile</Link></div>
    </header>
    {dashboard.isError && <DevError error={dashboard.error.message} retry={() => void dashboard.refetch()} />}
    <section className="dev-inline-summary">
      <div className="dev-inline-plan">
        {brandQuery.data?.brand.logoUrl ? <img src={brandQuery.data.brand.logoUrl} alt="" className="dev-inline-logo" /> : <span className="dev-inline-logo dev-inline-logo-empty"><Building2 size={17} /></span>}
        <div><strong>{dashboard.data?.workspaceName || 'My Business'} — {planName} — {billingName}</strong><span className={`dev-status${subscription?.status === 'pending' ? ' pending' : subscription?.status === 'active' ? '' : ' rejected'}`}>{statusLabel}</span></div>
        <Link href="/billing" className="dev-btn secondary"><CreditCard size={13} /> {subscription?.status === 'active' ? 'Manage package' : 'Choose package'}</Link>
      </div>
      <div className="dev-inline-platforms">
        <div><span className="dev-kicker">PLATFORMS</span><strong>{dashboard.data?.platforms.connected ?? 0}/{dashboard.data?.platforms.limit ?? 0} Connected</strong><span className="dev-inline-icons">{connected.map((account) => <span key={account.platform} title={`${platformNames[account.platform] || account.platform} · ${account.followers.toLocaleString()} followers`}><PlatformMark platform={account.platform} /></span>)}</span></div>
        <Link href="/settings" className="dev-btn secondary">Manage accounts</Link>
      </div>
      <div className="dev-note" style={{ marginTop: 12 }}>
        <Instagram size={15} /> Social account statuses here are simulated local data; live OAuth remains protected outside the DEV sandbox.
      </div>
      {subscription?.status === 'pending' && <p className="dev-inline-pending">Payment Pending — Waiting Approval. <Link href="/billing/payment">View payment details</Link></p>}
    </section>

    <section className="dev-panel dev-home-today" aria-label="Today and next content">
      <div className="dev-panel-head"><div><span className="dev-kicker">GROW · KAMPALA TIME</span><h2>Today and next</h2></div><Link href="/orders" className="dev-proof">Open orders <ArrowRight size={12} /></Link></div>
      <div className="dev-home-today-grid">
        <article><span>Today · Leads / Orders / UGX</span><strong>{localOrders.todayLeads} / {localOrders.todayOrders} / {localOrders.todayUgx.toLocaleString()} UGX</strong><small>From this device’s saved order book</small></article>
        <article><span>What sold · Demand radar</span><strong>{localOrders.topProduct || whatsappStats.data?.topProduct || 'No sales signal yet'}</strong><small>{localOrders.topProductUgx.toLocaleString()} UGX recorded for the top product · {whatsappStats.data?.clicksThisMonth ?? 0} tracked WhatsApp clicks this month</small></article>
        <article><span>Next content suggestion</span><strong>Show {nextSuggestion}</strong><small>Use the saved Brand Brain and real product details. No invented offers or testimonials.</small></article>
      </div>
      <DevHomeVoiceAction />
      {kampalaWeekday === 'Sun' && kampalaHour >= 7 && <div className="dev-weekly-learning" role="status"><strong>What Worked · Sunday 7:00 AM EAT review</strong><span>{localOrders.weekTopProduct ? `${localOrders.weekTopProduct} has ${localOrders.weekTopOrders} recorded order(s), worth ${localOrders.weekTopUgx.toLocaleString()} UGX in the last 7 days.` : whatsappStats.data?.topProduct ? `${whatsappStats.data.topProduct} is leading tracked WhatsApp interest this month.` : 'Add order or WhatsApp click data to identify this week’s strongest topic.'}</span><Link href="/flow" className="dev-proof">Make Next Content <ArrowRight size={12} /></Link></div>}
      <div className="dev-actions"><Link href="/flow" className="dev-btn"><Sparkles size={13} /> Auto-Plan 7 Days</Link><Link href="/analytics" className="dev-btn secondary">View performance</Link></div>
    </section>

    <section className="dev-panel dev-home-recent" aria-label="Recent posts">
      <div className="dev-panel-head"><div><span className="dev-kicker">CONTENT LOOP</span><h2>Recent posts</h2></div><Link href="/posts" className="dev-proof">View all <ArrowRight size={12} /></Link></div>
      {posts.length ? <div className="dev-home-recent-list">{posts.slice(0, 3).map((post) => <article key={post.id}><span><strong>{post.title}</strong><small>{post.reviewStatus === 'pending' ? 'Preview ready · awaiting approval' : post.reviewStatus || post.status} · {new Intl.DateTimeFormat('en-UG', { timeZone: 'Africa/Kampala', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(post.scheduledAt))} EAT</small></span><Link href={post.reviewStatus === 'pending' ? '/approvals' : '/posts'} className="dev-proof">{post.reviewStatus === 'pending' ? 'Review' : 'Open'} <ArrowRight size={12} /></Link></article>)}</div> : <div className="dev-empty"><FileText size={20} /><strong>No posts yet</strong>Start with a seven-day Brand Brain plan.</div>}
    </section>

    <details className="dev-home-tools">
      <summary>Open full content and workspace tools</summary>
      <DevFoundationGenerator />
    <div className="dev-inline-stats" aria-label="Workspace usage">
      <article><span>Posts used</span><strong>{dashboard.data?.usage.used ?? 0}/{dashboard.data?.usage.limit ?? 0}</strong><small>One post counts once across its platforms</small></article>
      <article><span>Scheduled</span><strong>{dashboard.data?.summary.scheduled ?? 0}</strong><small>Including your earlier test post</small></article>
      <article><span>Published this month</span><strong>{dashboard.data?.summary.publishedThisMonth ?? 0}</strong><small>From isolated dev data</small></article>
      <article><span>Failed</span><strong>{dashboard.data?.summary.failed ?? 0}</strong><small>Needs attention</small></article>
    </div>

    <section className="dev-panel dev-inline-brand">
      <div className="dev-panel-head"><div><h2>Brand Brain</h2><p>Caption drafts include your saved tone, products, prices, and location.</p></div><Link href="/settings" className="dev-proof">Edit profile <ArrowRight size={12} /></Link></div>
      <div className="dev-brand-facts">
        <span><strong>Business</strong>{brandQuery.data?.brand.businessName || 'My Business'}</span>
        <span><strong>Tone</strong>{brandQuery.data?.brand.tone || 'Professional'}</span>
        <span><strong>Products / services</strong>{brandQuery.data?.brand.productsServices || 'Add your products and services'}</span>
        <span><strong>Location</strong>{brandQuery.data?.brand.location || 'Add your business location'}</span>
      </div>
    </section>

    <section className="dev-panel" aria-labelledby="dev-template-library-title">
      <div className="dev-panel-head"><div><span className="dev-kicker"><FileText size={13} /> PHASE 2</span><h2 id="dev-template-library-title">Template + Price Library</h2><p>Service-specific copy uses this workspace’s saved prices and location. It stays in the selected business.</p></div></div>
      {templates.isError && <DevError error={templates.error.message} retry={() => void templates.refetch()} />}
      {templates.isLoading ? <DevLoading /> : templates.data?.templates.length ? <>
        <div className="dev-template-grid">
          {templates.data.templates.map((template) => <article className="dev-template-card" key={template.id} data-testid={`template-card-${template.id}`}>
            <strong>{template.name}</strong>
            <small>{template.price}</small>
            <small>{template.hashtags}</small>
            <button type="button" className="dev-btn secondary" disabled={previewTemplate.isPending} onClick={() => { setTemplatePreview(null); previewTemplate.mutate({ id: template.id, prompt: templateIdea }); }} data-testid={`button-generate-template-${template.id}`}>Generate message formats</button>
          </article>)}
        </div>
        <label className="dev-field" style={{ display: 'block', marginTop: 14 }}>
          <span>Optional message idea</span>
          <textarea className="dev-input dev-template-idea" value={templateIdea} onChange={(event) => setTemplateIdea(event.target.value)} maxLength={1000} placeholder="Add a factual detail or customer request to highlight" data-testid="input-template-message-idea" />
        </label>
        {previewTemplate.isError && <div className="dev-error" role="alert">{previewTemplate.error.message}</div>}
        {templatePreview && <div className="dev-template-preview" data-testid="template-preview">
          <div className="dev-panel-head"><div><h3>{templatePreview.template.name} · {templatePreview.template.price}</h3><p>Preview only. Use it in Create Post to save it to this workspace.</p></div></div>
          {Object.entries(templatePreview.formats).map(([format, copy]) => <article key={format}>
            <strong>{format}</strong><p>{copy}</p>
            <button type="button" className="dev-btn secondary" onClick={() => void copyQuickReply(`template-${format}`, copy)}><Copy size={12} />{copiedReply === `template-${format}` ? 'Copied' : 'Copy'}</button>
          </article>)}
          <div className="dev-template-actions">
            <button type="button" className="dev-btn" onClick={() => useTemplateInPost(templatePreview)} data-testid="button-use-template-in-post"><Sparkles size={13} />Use in Create Post</button>
            {templatePreview.template.imageRequiredForOrder && <span className="dev-note">Upload a service photo in Business settings before enabling customer WhatsApp order links.</span>}
          </div>
        </div>}
      </> : <div className="dev-empty"><FileText size={20} /><strong>No service templates yet</strong>Add products or services in Business settings to build this workspace’s price library.</div>}
    </section>

    <section className="dev-panel dev-inline-create">
      <div className="dev-panel-head"><div><h2>Create a post</h2><p>One idea produces platform-ready formats and counts as one post.</p></div><button type="button" className="dev-btn" onClick={() => { setFormOpen((value) => !value); setSaveError(''); }}><Sparkles size={14} /> {formOpen ? 'Close form' : 'Create post'}</button></div>
      {saveError && <div className="dev-error" role="alert">{saveError}</div>}
      {formOpen && <form className="dev-create-form" onSubmit={(event) => { event.preventDefault(); setSaveError(''); savePost.mutate(); }}>
        <label className="dev-field"><span>Title</span><input className="dev-input" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} placeholder="A short working title" /></label>
        <label className="dev-field"><span>Idea text{selectedTemplateId ? ' · service template selected' : ''}</span><textarea className="dev-input" value={idea} onChange={(event) => setIdea(event.target.value)} rows={4} maxLength={4000} placeholder="What should this post tell customers?" required /></label>
        <label className="dev-upload-inline dev-post-upload"><Upload size={13} />{mediaFile ? mediaFile.name : 'Upload an image'}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setMediaFile(event.target.files?.[0] || null)} /></label>
        <fieldset className="dev-post-platforms"><legend>Choose connected platforms</legend>
          {connected.length ? connected.map((account) => <label key={account.platform}><input type="checkbox" checked={selectedPlatforms.includes(account.platform)} onChange={() => togglePlatform(account.platform)} /> <PlatformMark platform={account.platform} /> {platformNames[account.platform] || account.platform}</label>) : <p>Connect a platform below before creating a post.</p>}
        </fieldset>
        <div className="dev-actions"><span>{dashboard.data?.usage.used ?? 0}/{dashboard.data?.usage.limit ?? 0} posts used this month</span><button className="dev-btn" type="submit" disabled={savePost.isPending || !selectedPlatforms.length || subscription?.status !== 'active'}>{savePost.isPending ? 'Saving post…' : 'Save post and generate formats'}</button></div>
      </form>}
      {savedPost && <section className="dev-formats" aria-label="Generated post formats">
        <div className="dev-panel-head"><div><h3>Generated formats · one post used</h3><p>Brand voice, products, prices, and location were applied.</p></div><span className="dev-status">Saved · {savedPost.platforms.map((platform) => platformNames[platform]).join(', ')}</span></div>
        <div className="dev-format-tabs" role="tablist">{Object.keys(savedPost.formats).map((format) => <button role="tab" aria-selected={activeFormat === format} className={activeFormat === format ? 'active' : ''} type="button" key={format} onClick={() => setActiveFormat(format)}>{format}</button>)}</div>
        <p className="dev-format-copy">{savedPost.formats[activeFormat] || savedPost.caption}</p>
      </section>}
    </section>

    <ConnectedAccountsPanel />
    <section className="dev-panel">
      <div className="dev-panel-head"><div><h2>Recent posts</h2><p>Saved test content from the local workspace.</p></div><Link href="/posts" className="dev-proof">All posts <ArrowRight size={12} /></Link></div>
      {dashboard.isLoading ? <DevLoading /> : posts.length ? <div className="dev-list">{posts.map((post) => {
        const postCopy = `${post.title} ${post.caption}`.toLowerCase();
        const product = enabledOrderProducts.find((item) => postCopy.includes(item.name.toLowerCase())) || enabledOrderProducts[0];
        const sources = [...new Set((post.platforms || []).filter((platform): platform is 'facebook' | 'instagram' | 'tiktok' =>
          platform === 'facebook' || platform === 'instagram' || platform === 'tiktok',
        ))];
        const trackedSources = sources.length ? sources : ['direct'];
        return <article className="dev-row" key={post.id} data-testid={`dev-post-${post.id}`}>
          <div className="dev-row-main"><strong>{post.title}</strong><small>{post.status} · {post.platforms?.map((platform) => platformNames[platform] || platform).join(', ') || 'Earlier test post'}</small></div>
          <span className="dev-status">{new Date(post.scheduledAt).toLocaleString()}</span>
          <details><summary>Formats</summary>{Object.entries(post.formats || {}).map(([format, copy]) => <p key={format}><strong>{format}</strong><br />{copy}</p>)}</details>
          {product ? <div className="dev-wa-post-actions" data-testid={`whatsapp-order-links-${post.id}`}>
            <img src={post.mediaFileId ? `/api/dev-sandbox/files/${encodeURIComponent(post.mediaFileId)}?workspace=${encodeURIComponent(dashboard.data?.workspaceId || DEFAULT_DEV_WORKSPACE_ID)}` : product.imageUrl} alt="" loading="lazy" />
            <div><strong>{product.name}</strong><small>Open WhatsApp with this post’s product and image prefilled.</small></div>
            <div className="dev-wa-link-row">{trackedSources.map((source) => <a
              key={source}
              className="dev-btn dev-wa-order"
              href={`/api/dev-sandbox/whatsapp/order/${encodeURIComponent(product.id)}?source=${source}&postId=${encodeURIComponent(post.id)}${post.mediaFileId ? `&mediaFileId=${encodeURIComponent(post.mediaFileId)}` : ''}&workspace=${encodeURIComponent(dashboard.data?.workspaceId || DEFAULT_DEV_WORKSPACE_ID)}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => window.setTimeout(() => void whatsappStats.refetch(), 900)}
              aria-label={`${product.hidePrice ? 'WhatsApp for Price' : 'WhatsApp Us to Order'} from ${platformNames[source] || source}`}
              title={`Track source: ${platformNames[source] || source}`}
              data-testid={`whatsapp-order-${post.id}-${source}`}
            ><MessageCircle size={13} />{product.hidePrice ? 'WhatsApp for Price' : 'WhatsApp Us to Order'}</a>)}</div>
          </div> : <p className="dev-wa-setup-hint">Add an enabled product with an image and WhatsApp number in Business settings to add an order button.</p>}
        </article>;
      })}</div> : <div className="dev-empty"><FileText size={20} /><strong>No posts yet</strong>Save your first branded post to begin.</div>}
    </section>
    <section className="dev-panel dev-wa-dashboard" aria-labelledby="whatsapp-sales-title">
      <div className="dev-panel-head"><div><span className="dev-kicker"><MessageCircle size={13} /> SALES FOLLOW-UP</span><h2 id="whatsapp-sales-title">WhatsApp sales</h2><p>Tracked order-link clicks and follow-ups from the isolated My Business workspace.</p></div><MessageCircle size={18} color="#587766" /></div>
      {whatsappStats.isError && <DevError error={whatsappStats.error.message} retry={() => void whatsappStats.refetch()} />}
      <div className="dev-wa-summary">
        <strong>WhatsApp clicks this month: {whatsappStats.data?.clicksThisMonth ?? 0}</strong>
        <span>Top product: {whatsappStats.data?.topProduct || 'No clicks yet'}</span>
      </div>
      {whatsappProducts.data?.catalogueAvailable && <div className="dev-wa-catalogue">
        <div><strong>Catalogue mode is ready</strong><small>Five or more products have WhatsApp ordering enabled.</small></div>
        {(['facebook', 'instagram', 'tiktok'] as const).map((source) => <a key={source} className="dev-btn secondary" href={`/api/dev-sandbox/whatsapp/catalogue?source=${source}&workspace=${encodeURIComponent(dashboard.data?.workspaceId || DEFAULT_DEV_WORKSPACE_ID)}`} target="_blank" rel="noopener noreferrer" onClick={() => window.setTimeout(() => void whatsappStats.refetch(), 900)} data-testid={`whatsapp-catalogue-${source}`}><Package size={13} />View Catalogue · {platformNames[source]}</a>)}
      </div>}
      <div className="dev-wa-quick-replies">
        <button type="button" className="dev-btn secondary" onClick={() => void copyQuickReply('available', 'Yes available! Price is X, delivery is Y. Want to order?')} data-testid="button-copy-whatsapp-reply-available"><Copy size={13} />{copiedReply === 'available' ? 'Copied' : 'Copy reply: availability'}</button>
        <button type="button" className="dev-btn secondary" onClick={() => void copyQuickReply('colors', 'We have it in stock, comes in [colors]. Which one?')} data-testid="button-copy-whatsapp-reply-colors"><Copy size={13} />{copiedReply === 'colors' ? 'Copied' : 'Copy reply: colors'}</button>
      </div>
      {(whatsappStats.data?.followupCount ?? 0) > 0 ? <div className="dev-wa-followups" role="status">
        <strong>Follow up with {whatsappStats.data?.followupCount} WhatsApp leads</strong>
        <span>These order-link clicks are at least 24 hours old and are not marked sold.</span>
        {whatsappStats.data?.followups.map((lead) => <div className="dev-wa-lead" key={lead.id}>
          <span>{lead.productName} · {platformNames[lead.platform] || lead.platform} · {new Date(lead.createdAt).toLocaleDateString()}</span>
          <button type="button" className="dev-btn secondary" disabled={markSold.isPending} onClick={() => markSold.mutate(lead.id)} data-testid={`button-mark-whatsapp-sold-${lead.id}`}>Mark sold</button>
        </div>)}
      </div> : <p className="dev-wa-no-followups">No WhatsApp follow-ups are due.</p>}
    </section>
    <section className="dev-panel">
      <div className="dev-panel-head"><div><h2>Workspace tools</h2><p>Open the existing feature routes.</p></div><CalendarDays size={17} /></div>
      <div className="dev-preview-links">{[['/calendar', 'Calendar'], ['/posts', 'Posts'], ['/queue', 'Queue'], ['/approvals', 'Approvals'], ['/analytics', 'Analytics'], ['/ideas', 'Ideas'], ['/flow', 'Flow prompts'], ['/video-studio', 'Video Studio'], ['/integrations', 'Integrations'], ['/campaigns', 'Campaigns'], ['/ads', 'Ads Plus'], ['/billing', 'Billing'], ['/settings', 'Business settings'], ['/admin', 'CEO Dashboard'], ['/admin/businesses', 'Businesses'], ['/admin/payments', 'Admin payments'], ['/admin/automation', 'Automation'], ['/admin/settings', 'System settings']].map(([href, label]) => <Link className="dev-btn secondary" href={href} key={href}>{label}</Link>)}</div>
    </section>
    </details>
  </div>;
}

type DevWorkflowMode = 'calendar' | 'posts' | 'approvals' | 'analytics';
type DevWorkflowPost = {
  id: string;
  title: string;
  category?: string;
  caption: string;
  status: string;
  scheduledAt: string;
  createdAt: string;
  platforms: string[];
  formats: Record<string, string>;
  mediaFileId?: string | null;
  reviewStatus: string;
  qualityScore: number;
  qualityFlags: string[];
  changeRequest: string;
  mediaUrl?: string | null;
};

export function DevAutoPlanPanel() {
  const queryClient = useQueryClient();
  const [result, setResult] = useState<{ posts: DevWorkflowPost[]; hooks: string[]; message: string; strategyProvider?: 'gemini' | 'groq' | 'local' } | null>(null);
  const [error, setError] = useState('');
  const plan = useMutation({
    mutationFn: () => devRequest<{ posts: DevWorkflowPost[]; hooks: string[]; message: string; strategyProvider?: 'gemini' | 'groq' | 'local' }>('/api/dev-sandbox/workflow/auto-plan', {
      method: 'POST',
      body: JSON.stringify({ days: 7 }),
    }),
    onSuccess: async (response) => {
      setResult(response);
      setError('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['dev-sandbox-dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['dev-workflow-posts'] }),
        queryClient.invalidateQueries({ queryKey: ['dev-workflow-calendar'] }),
      ]);
    },
    onError: (cause: Error) => setError(cause.message),
  });
  return <section className="dev-panel dev-auto-plan" aria-labelledby="dev-auto-plan-title">
    <DevStyles />
    <div className="dev-panel-head"><div><span className="dev-kicker"><Sparkles size={13} /> BRAND BRAIN · 7 DAYS</span><h2 id="dev-auto-plan-title">Auto-Plan 7 Days</h2><p>Uses free Gemini/Groq when configured, otherwise Brand Brain templates. No key is required.</p></div></div>
    <button type="button" className="dev-btn" disabled={plan.isPending} onClick={() => { setError(''); plan.mutate(); }} data-testid="button-auto-plan-seven">
      <Sparkles size={14} />{plan.isPending ? 'Planning…' : 'Create seven-day plan'}
    </button>
    {error && <div className="dev-error" role="alert">{error}</div>}
    {result && <>
      <p className="dev-notice" role="status">{result.message}</p>
      <div className="dev-auto-plan-list">{result.posts.map((post) => <article key={post.id}><span className="dev-status pending">{post.category || post.reviewStatus}</span><strong>{post.title}</strong><small>{new Intl.DateTimeFormat('en-UG', { timeZone: 'Africa/Kampala', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(post.scheduledAt))} EAT · Quality {post.qualityScore}/100</small><p>{post.caption}</p><Link className="dev-proof" href="/approvals">Preview and review <ArrowRight size={12} /></Link></article>)}</div>
      <details className="dev-hook-list"><summary>View the 30 non-repeating hook starters</summary><ol>{result.hooks.map((hook) => <li key={hook}>{hook}</li>)}</ol></details>
    </>}
    <Link href="/calendar" className="dev-proof">Open calendar <ArrowRight size={12} /></Link>
  </section>;
}

export function DevWorkflowPage({ mode }: { mode: DevWorkflowMode }) {
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [orders, setOrders] = useState<LocalOrderSnapshot>(() => readLocalOrderSnapshot());
  const data = useQuery({
    queryKey: [mode === 'calendar' ? 'dev-workflow-calendar' : 'dev-workflow-posts', selectedDevWorkspaceId()],
    queryFn: () => devRequest<{ posts: DevWorkflowPost[]; settings?: { autopilotEnabled: boolean; aishaEnabled: boolean; autoScheduleEnabled: boolean }; timeZone?: string; slots?: string[]; publishMode?: string }>(
      `/api/dev-sandbox/workflow/${mode === 'calendar' ? 'calendar' : 'posts'}`,
    ),
    retry: false,
    refetchInterval: 30_000,
  });
  const brand = useQuery({ queryKey: ['dev-sandbox-brand'], queryFn: () => devRequest<{ brand: DevBrand }>('/api/dev-sandbox/brand'), retry: false });
  const whatsapp = useQuery({ queryKey: ['dev-sandbox-whatsapp-stats'], queryFn: () => devRequest<DevWhatsAppStats>('/api/dev-sandbox/whatsapp/stats'), retry: false });
  useEffect(() => {
    const refresh = () => setOrders(readLocalOrderSnapshot());
    window.addEventListener('storage', refresh);
    window.addEventListener('acs:orders-updated', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('acs:orders-updated', refresh);
    };
  }, []);
  const review = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approved' | 'rejected' | 'changes_requested' }) =>
      devRequest<{ ok: boolean }>(`/api/dev-sandbox/workflow/posts/${encodeURIComponent(id)}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, note: decision === 'changes_requested' ? note : undefined }),
      }),
    onSuccess: async () => {
      setNote('');
      setError('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['dev-workflow-posts'] }),
        queryClient.invalidateQueries({ queryKey: ['dev-workflow-calendar'] }),
        queryClient.invalidateQueries({ queryKey: ['dev-sandbox-dashboard'] }),
      ]);
    },
    onError: (cause: Error) => setError(cause.message),
  });
  const title = mode === 'calendar' ? 'Calendar' : mode === 'approvals' ? 'Client Preview & Approval' : mode === 'analytics' ? 'Analytics' : 'Posts';
  const description = mode === 'calendar'
    ? 'Seven-day content plan and scheduled posts, shown in East Africa Time.'
    : mode === 'approvals'
      ? 'Review the saved preview, quality checks, and next action before local scheduling.'
      : mode === 'analytics'
        ? 'Local order, lead, WhatsApp-click, and posting signals for this workspace.'
        : 'Saved workspace posts, status, and quality report.';
  const posts = data.data?.posts || [];
  const pending = posts.filter((post) => post.reviewStatus === 'pending');
  const businessPhone = (brand.data?.brand.whatsappNumber || '').replace(/\D/g, '');
  const editPost = async (post: DevWorkflowPost) => {
    try {
      if (post.reviewStatus === 'pending') {
        await devRequest(`/api/dev-sandbox/workflow/posts/${encodeURIComponent(post.id)}/review`, {
          method: 'POST',
          body: JSON.stringify({ decision: 'changes_requested', note: note.trim() || 'Owner opened the editor to make changes.' }),
        });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The review status could not be updated.');
      return;
    }
    window.sessionStorage.setItem('acs:content-idea', JSON.stringify({ topic: post.title, captionIdea: post.caption }));
    setLocation('/editor');
  };
  const dateLabel = (date: string) => new Intl.DateTimeFormat('en-UG', {
    timeZone: 'Africa/Kampala', dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(date));
  return <DevFrame title={title} description={description} back={<DevBack href="/dashboard">Back to Home</DevBack>}>
    {data.isError && <DevError error={data.error.message} retry={() => void data.refetch()} />}
    {error && <DevError error={error} retry={() => setError('')} />}
    {mode === 'analytics' ? <>
      <div className="dev-inline-stats dev-workflow-kpis">
        <article><span>Views</span><strong>0</strong><small>Manual entry / platform sync not enabled in DEV preview</small></article>
        <article><span>WhatsApp leads</span><strong>{whatsapp.data?.clicksThisMonth ?? 0}</strong><small>Tracked order-link clicks this month</small></article>
        <article><span>Orders</span><strong>{orders.totalOrders}</strong><small>{orders.totalUgx.toLocaleString()} UGX recorded locally</small></article>
        <article><span>Posts scheduled</span><strong>{posts.filter((post) => post.status === 'scheduled').length}</strong><small>Pending approval: {pending.length}</small></article>
      </div>
      <section className="dev-panel" style={{ marginTop: 14 }}><div className="dev-panel-head"><div><h2>Demand Radar</h2><p>Built from tracked clicks and manually recorded orders.</p></div><Sparkles size={17} /></div>
        <strong>{whatsapp.data?.topProduct || orders.topProduct || brand.data?.brand.productsServices.split(/[,\n]/).map((item) => item.trim()).find(Boolean) || 'No product signal yet'}</strong>
        <p>{whatsapp.data?.followupCount || 0} WhatsApp leads need a follow-up. {data.data?.settings?.aishaEnabled ? 'Aisha reminders are prepared for review; sending stays manual until WhatsApp Cloud API is configured.' : 'Turn on Aisha in Business settings to prepare follow-up reminders.'}</p>
        <p>Sales tracked: {orders.totalUgx.toLocaleString()} UGX · Top item: {whatsapp.data?.topProduct || orders.topProduct || 'not yet recorded'} · Posting views: 0 until a connected analytics source or manual value is available.</p>
        {!!whatsapp.data?.followups.length && <div className="dev-followup-list" aria-label="WhatsApp follow-up drafts">
          {whatsapp.data.followups.slice(0, 5).map((lead) => {
            const elapsedHours = Math.max(0, (Date.now() - new Date(lead.createdAt).getTime()) / 3_600_000);
            const day = elapsedHours >= 72 ? 3 : 1;
            const message = `Hi! Just following up about ${lead.productName} from ${brand.data?.brand.businessName || 'our business'}. Would you like any more details?`;
            return <div key={lead.id}><span><strong>{lead.productName}</strong><small>Day {day} follow-up · {lead.platform}</small></span>
              {businessPhone ? <a className="dev-proof" href={`https://wa.me/${businessPhone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">Open WhatsApp draft <ExternalLink size={11} /></a> : <small>Add the business WhatsApp number in Settings.</small>}
            </div>;
          })}
        </div>}
      </section>
      <section className="dev-panel" style={{ marginTop: 14 }}><div className="dev-panel-head"><div><h2>What worked</h2><p>Verified signals only; the sandbox does not invent view counts or sales.</p></div></div>
        <p>{whatsapp.data?.topProduct ? `${whatsapp.data.topProduct} has the most tracked WhatsApp interest.` : orders.topProduct ? `${orders.topProduct} is the most frequently recorded order item.` : 'Record a sale or track a WhatsApp order click to build the first learning signal.'}</p>
        <Link href="/flow" className="dev-btn"><Sparkles size={13} /> Make Next Content</Link>
      </section>
    </> : mode === 'calendar' ? <section className="dev-panel">
      <div className="dev-panel-head"><div><h2>Next seven days</h2><p>Best-time slots: 7:00 AM, 12:30 PM, and 7:00 PM EAT.</p></div><Link href="/flow" className="dev-btn"><Sparkles size={13} /> Auto-Plan</Link></div>
      {data.isLoading ? <DevLoading /> : Array.from({ length: 7 }, (_, index) => {
        const day = new Date(Date.now() + index * 86_400_000);
        const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit' }).format(day);
        const dayPosts = posts.filter((post) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Kampala', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(post.scheduledAt)) === dayKey);
        return <article className="dev-calendar-day" key={dayKey}><strong>{new Intl.DateTimeFormat('en-UG', { timeZone: 'Africa/Kampala', weekday: 'long', month: 'short', day: 'numeric' }).format(day)}</strong>
          {dayPosts.length ? dayPosts.map((post) => <div className="dev-calendar-post" key={post.id}><span className={`dev-status ${post.reviewStatus === 'pending' ? 'pending' : ''}`}>{post.reviewStatus || post.status}</span><strong>{post.title}</strong><small>{dateLabel(post.scheduledAt)} EAT</small><Link href="/approvals" className="dev-proof">Review <ArrowRight size={12} /></Link></div>) : <span className="dev-calendar-empty">No post planned</span>}
        </article>;
      })}
    </section> : <section className="dev-panel">
      <div className="dev-panel-head"><div><h2>{mode === 'approvals' ? `${pending.length} awaiting review` : `${posts.length} saved posts`}</h2><p>{mode === 'approvals' ? 'Preview the content and quality report. Approve, edit, or reject.' : 'Approval and local preview status are shown separately.'}</p></div>{mode === 'posts' && <Link href="/flow" className="dev-btn"><Sparkles size={13} /> Auto-Plan</Link>}</div>
      {mode === 'approvals' && <label className="dev-field" style={{ display: 'block', marginBottom: 12 }}><span>Optional change note for the next review</span><input className="dev-input" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Use a more direct call to action…" /></label>}
      {data.isLoading ? <DevLoading /> : (mode === 'approvals' ? pending : posts).length ? <div className="dev-workflow-list">
        {(mode === 'approvals' ? pending : posts).map((post) => <article key={post.id}>
          <div className="dev-workflow-post-title"><span className={`dev-status ${post.reviewStatus === 'pending' ? 'pending' : post.reviewStatus === 'rejected' ? 'rejected' : ''}`}>{post.reviewStatus || post.status}</span><strong>{post.title}</strong><small>{dateLabel(post.scheduledAt)} EAT · {post.status} · Quality {post.qualityScore}/100</small></div>
          <p>{post.caption}</p>
           <div className="dev-social-preview" aria-label="TikTok and Reels content preview">
             {post.mediaUrl && <img src={post.mediaUrl} alt={`${post.title} preview media`} loading="lazy" />}
             <div><span>Local preview · Reels / TikTok</span><strong>{post.title}</strong><p>{post.caption}</p><small>{dateLabel(post.scheduledAt)} EAT · No platform post has been sent</small></div>
           </div>
          {!!post.qualityFlags.length && <ul className="dev-quality-flags">{post.qualityFlags.map((flag) => <li key={flag}>{flag}</li>)}</ul>}
          {post.changeRequest && <p className="dev-note">Requested change: {post.changeRequest}</p>}
          <details><summary>Preview platform formats</summary>{Object.entries(post.formats).map(([format, copy]) => <p key={format}><strong>{format}</strong><br />{copy}</p>)}</details>
          {mode === 'approvals' && post.reviewStatus === 'pending' && <div className="dev-row-actions">
            <button type="button" className="dev-btn secondary" onClick={() => editPost(post)}><FileText size={13} /> Edit</button>
            <button type="button" className="dev-btn" disabled={review.isPending || post.qualityScore < 70} onClick={() => review.mutate({ id: post.id, decision: 'approved' })}><Check size={13} /> Approve & Schedule</button>
             <button type="button" className="dev-btn secondary" disabled={review.isPending || note.trim().length < 3} onClick={() => review.mutate({ id: post.id, decision: 'changes_requested' })}>Request edits</button>
            <button type="button" className="dev-btn danger" disabled={review.isPending} onClick={() => review.mutate({ id: post.id, decision: 'rejected' })}><X size={13} /> Reject</button>
          </div>}
          {mode === 'approvals' && post.qualityScore < 70 && <small className="dev-quality-warning">Quality is below 70. Edit the copy and recheck before approving.</small>}
        </article>)}
      </div> : <div className="dev-empty"><FileText size={20} /><strong>{mode === 'approvals' ? 'Nothing awaiting review' : 'No saved posts yet'}</strong>{mode === 'approvals' ? 'New content previews will appear here before local scheduling.' : 'Use Auto-Plan 7 Days to add a Brand Brain-based plan.'}<Link href="/flow" className="dev-proof">Create a plan <ArrowRight size={12} /></Link></div>}
    </section>}
  </DevFrame>;
}

export function DevLeaderboardPage() {
  const [items, setItems] = useState<LocalLeaderboardItem[]>(() => readLocalProductLeaderboard());
  useEffect(() => {
    const refresh = () => setItems(readLocalProductLeaderboard());
    window.addEventListener("storage", refresh);
    window.addEventListener("acs:orders-updated", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("acs:orders-updated", refresh);
    };
  }, []);
  const totalRevenue = items.reduce((sum, item) => sum + item.revenue, 0);
  return <DevFrame title="Leaderboard" description="Products ranked by manually recorded order value. No estimated sales or generated metrics." back={<DevBack href="/dashboard">Back to Home</DevBack>}>
    <section className="dev-panel">
      <div className="dev-panel-head"><div><h2>Top products</h2><p>{items.length ? `${items.length} products with recorded orders · ${totalRevenue.toLocaleString()} UGX total in this ranking.` : "Add a manual order to start this ranking."}</p></div><Package size={17} /></div>
      {items.length ? <ol className="dev-product-leaderboard">{items.map((item, index) => <li key={item.product}>
        <span className="dev-leader-rank">{index + 1}</span><div><strong>{item.product}</strong><small>{item.orders} recorded order{item.orders === 1 ? "" : "s"}</small></div><strong>{item.revenue.toLocaleString()} UGX</strong>
      </li>)}</ol> : <div className="dev-empty"><Package size={20} /><strong>No products ranked yet</strong>Orders you record will appear here, ranked by verified amount.</div>}
      <Link href="/orders" className="dev-btn" style={{ marginTop: 14 }}>Record an order</Link>
    </section>
  </DevFrame>;
}

function DevWorkflowAutomationSettings() {
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: ['dev-workflow-automation', selectedDevWorkspaceId()],
    queryFn: () => devRequest<{ settings: { autopilotEnabled: boolean; aishaEnabled: boolean; autoScheduleEnabled: boolean } }>('/api/dev-sandbox/workflow/automation'),
    retry: false,
  });
  const save = useMutation({
    mutationFn: (values: { autopilotEnabled: boolean; aishaEnabled: boolean; autoScheduleEnabled: boolean }) =>
      devRequest<{ settings: { autopilotEnabled: boolean; aishaEnabled: boolean; autoScheduleEnabled: boolean } }>('/api/dev-sandbox/workflow/automation', { method: 'PUT', body: JSON.stringify(values) }),
    onSuccess: (result) => queryClient.setQueryData(['dev-workflow-automation', selectedDevWorkspaceId()], result),
  });
  const values = settings.data?.settings || { autopilotEnabled: false, aishaEnabled: false, autoScheduleEnabled: false };
  const toggle = (key: keyof typeof values, checked: boolean) => save.mutate({ ...values, [key]: checked });
  return <section className="dev-panel">
    <div className="dev-panel-head"><div><h2>Content workflow automation</h2><p>All switches start OFF. These settings are saved per isolated workspace.</p></div><Sparkles size={18} /></div>
    {settings.isError && <DevError error={settings.error.message} retry={() => void settings.refetch()} />}
    {settings.isLoading ? <DevLoading /> : <div className="dev-automation-options">
      <label><input type="checkbox" checked={values.autopilotEnabled} disabled={save.isPending} onChange={(event) => toggle('autopilotEnabled', event.target.checked)} /><span><strong>Autopilot</strong><small>Auto-approves a pending preview after two hours; scheduled items only advance to local preview, never to a social platform.</small></span></label>
      <label><input type="checkbox" checked={values.aishaEnabled} disabled={save.isPending} onChange={(event) => toggle('aishaEnabled', event.target.checked)} /><span><strong>Aisha follow-up reminders</strong><small>Prepare follow-up prompts from tracked leads. WhatsApp sending is not enabled in this sandbox; use the existing manual link.</small></span></label>
      <label><input type="checkbox" checked={values.autoScheduleEnabled} disabled={save.isPending} onChange={(event) => toggle('autoScheduleEnabled', event.target.checked)} /><span><strong>Auto-Schedule approved posts</strong><small>Use the next 7:00 AM, 12:30 PM, or 7:00 PM EAT slot when an approved post needs a schedule.</small></span></label>
    </div>}
    {save.isError && <DevError error={save.error.message} retry={() => void settings.refetch()} />}
  </section>;
}

function DevWhatsAppProductsManager() {
  const queryClient = useQueryClient();
  const products = useQuery({
    queryKey: ['dev-sandbox-whatsapp-products'],
    queryFn: () => devRequest<{ products: DevWhatsAppProduct[]; whatsappNumber: string; catalogueAvailable: boolean }>('/api/dev-sandbox/whatsapp/products'),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [hidePrice, setHidePrice] = useState(false);
  const [orderEnabled, setOrderEnabled] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['dev-sandbox-whatsapp-products'] });
  };
  const create = useMutation({
    mutationFn: async () => {
      if (!imageFile) throw new Error('Upload a product image before saving this product.');
      const uploaded = await devRequest<{ fileId: string }>('/api/dev-sandbox/files', {
        method: 'POST',
        headers: { 'x-file-name': imageFile.name, 'x-file-kind': 'post-media', 'content-type': imageFile.type },
        body: imageFile,
      });
      return devRequest<{ product: DevWhatsAppProduct }>('/api/dev-sandbox/whatsapp/products', {
        method: 'POST',
        body: JSON.stringify({ name, price, hidePrice, orderEnabled, imageFileId: uploaded.fileId }),
      });
    },
    onSuccess: async () => {
      setName('');
      setPrice('');
      setHidePrice(false);
      setOrderEnabled(false);
      setImageFile(null);
      setError('');
      setNotice('Product saved to the local workspace.');
      await refresh();
    },
    onError: (cause: Error) => setError(cause.message),
  });
  const update = useMutation({
    mutationFn: ({ id, value }: { id: string; value: { orderEnabled?: boolean; hidePrice?: boolean; imageFileId?: string } }) =>
      devRequest(`/api/dev-sandbox/whatsapp/products/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(value),
      }),
    onSuccess: async () => {
      setError('');
      await refresh();
    },
    onError: (cause: Error) => setError(cause.message),
  });
  const uploadServiceImage = useMutation({
    mutationFn: async ({ id, file }: { id: string; file: File }) => {
      const uploaded = await devRequest<{ fileId: string }>('/api/dev-sandbox/files', {
        method: 'POST',
        headers: { 'x-file-name': file.name, 'x-file-kind': 'post-media', 'content-type': file.type },
        body: file,
      });
      return devRequest(`/api/dev-sandbox/whatsapp/products/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ imageFileId: uploaded.fileId }),
      });
    },
    onSuccess: async () => {
      setNotice('Service image uploaded to this local workspace.');
      setError('');
      await refresh();
    },
    onError: (cause: Error) => setError(cause.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => devRequest(`/api/dev-sandbox/whatsapp/products/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: async () => {
      setNotice('Product removed. Existing click history is preserved.');
      await refresh();
    },
    onError: (cause: Error) => setError(cause.message),
  });
  return <section className="dev-panel" aria-labelledby="dev-wa-products-heading">
    <DevWhatsAppStyles />
    <div className="dev-panel-head"><div><h2 id="dev-wa-products-heading">WhatsApp order products</h2><p>Add products and images, then turn order links on or off for each one.</p></div><Package size={18} color="#587766" /></div>
    {products.data && <div className="dev-note" style={{ marginBottom: 14 }}>
      <MessageCircle size={14} />
      {products.data.whatsappNumber ? `WhatsApp number saved: ${products.data.whatsappNumber}` : 'Add a valid WhatsApp number to Brand Brain before enabling customer order links.'}
    </div>}
    {products.isError && <DevError error={products.error.message} retry={() => void products.refetch()} />}
    {error && <DevError error={error} retry={() => setError('')} />}
    {notice && <div className="dev-notice" role="status">{notice}</div>}
    <form className="dev-form-grid dev-wa-product-form" onSubmit={(event) => { event.preventDefault(); setError(''); setNotice(''); create.mutate(); }}>
      <div className="dev-field"><label htmlFor="dev-wa-product-name">Product name</label><input id="dev-wa-product-name" className="dev-input" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required data-testid="input-whatsapp-product-name" /></div>
      <div className="dev-field"><label htmlFor="dev-wa-product-price">Price (optional)</label><input id="dev-wa-product-price" className="dev-input" value={price} onChange={(event) => setPrice(event.target.value)} maxLength={60} placeholder="UGX 35,000" data-testid="input-whatsapp-product-price" /></div>
      <div className="dev-field full"><label htmlFor="dev-wa-product-image">Product image (required for order links)</label><input id="dev-wa-product-image" className="dev-input" type="file" accept="image/jpeg,image/png,image/webp" required onChange={(event) => setImageFile(event.target.files?.[0] || null)} data-testid="input-whatsapp-product-image" /><small>JPG, PNG or WebP, up to 4 MB. Stored only in the local DEV sandbox.</small></div>
      <label className="dev-wa-check"><input type="checkbox" checked={hidePrice} onChange={(event) => setHidePrice(event.target.checked)} data-testid="toggle-whatsapp-hide-price" /> Hide price in WhatsApp links and catalogue</label>
      <label className="dev-wa-check"><input type="checkbox" checked={orderEnabled} onChange={(event) => setOrderEnabled(event.target.checked)} data-testid="toggle-whatsapp-product-enabled" /> Enable WhatsApp Order</label>
      <div className="dev-field full"><button className="dev-btn" type="submit" disabled={create.isPending || !imageFile} data-testid="button-save-whatsapp-product">{create.isPending ? 'Saving product…' : 'Add product'}</button></div>
    </form>
    {products.isLoading ? <DevLoading /> : products.data?.products.length ? <div className="dev-wa-product-list">
      {products.data.products.map((product) => <article className="dev-wa-product" key={product.id} data-testid={`whatsapp-product-${product.id}`}>
        {product.imageUrl ? <img src={product.imageUrl} alt={`${product.name} service`} loading="lazy" /> : <span aria-label="Image required" style={{ display: 'grid', placeItems: 'center', width: 48, height: 48, borderRadius: 10, background: '#eef4e8', color: '#286b58' }}><ImagePlus size={18} /></span>}
        <div className="dev-wa-product-copy"><strong>{product.name}</strong><small>{product.hidePrice ? 'Price hidden' : product.price || 'No listed price'}</small>{!product.imageFileId && <label className="dev-upload-inline" style={{ marginTop: 7 }}>Add image<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { const file = event.target.files?.[0]; if (file) uploadServiceImage.mutate({ id: product.id, file }); event.currentTarget.value = ''; }} /></label>}</div>
        <label className="dev-wa-check"><input type="checkbox" checked={product.orderEnabled} disabled={update.isPending || !product.imageFileId} onChange={(event) => update.mutate({ id: product.id, value: { orderEnabled: event.target.checked } })} data-testid={`toggle-whatsapp-product-${product.id}`} /> Enable WhatsApp Order</label>
        <label className="dev-wa-check"><input type="checkbox" checked={product.hidePrice} disabled={update.isPending} onChange={(event) => update.mutate({ id: product.id, value: { hidePrice: event.target.checked } })} data-testid={`toggle-whatsapp-hide-price-${product.id}`} /> Hide Price</label>
        <button className="dev-btn danger" type="button" disabled={remove.isPending} onClick={() => { if (window.confirm(`Remove ${product.name} from the local catalogue? Click history stays saved.`)) remove.mutate(product.id); }} data-testid={`button-remove-whatsapp-product-${product.id}`}><X size={13} /> Remove</button>
      </article>)}
    </div> : <div className="dev-empty"><Package size={20} /><strong>No products saved</strong>Add a product and image to create its tracked WhatsApp order link.</div>}
    {products.data?.catalogueAvailable && <p className="dev-notice" role="status">Catalogue Mode is available because at least five products have WhatsApp orders enabled.</p>}
  </section>;
}

export function DevWorkspaceSettingsPage() {
  const queryClient = useQueryClient();
  const brandQuery = useQuery({
    queryKey: ['dev-sandbox-brand'],
    queryFn: () => devRequest<{ brand: DevBrand }>('/api/dev-sandbox/brand'),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [brand, setBrand] = useState<DevBrand>(emptyBrand);
  const initialized = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  useEffect(() => {
    if (brandQuery.data?.brand && !initialized.current) {
      setBrand({ ...emptyBrand, ...brandQuery.data.brand });
      initialized.current = true;
    }
  }, [brandQuery.data]);
  const save = useMutation({
    mutationFn: () => devRequest<{ brand: DevBrand }>('/api/dev-sandbox/brand', { method: 'PUT', body: JSON.stringify(brand) }),
    onSuccess: async (result) => {
      setBrand({ ...emptyBrand, ...result.brand });
      queryClient.setQueryData(['dev-sandbox-brand'], result);
      setNotice('Brand profile saved to your local workspace.');
      setError('');
    },
    onError: (cause: Error) => setError(cause.message),
  });
  const uploadLogo = useMutation({
    mutationFn: async (file: File) => {
      const uploaded = await devRequest<{ path?: string; url?: string }>('/api/dev-sandbox/files', {
        method: 'POST', headers: { 'x-file-name': file.name, 'x-file-kind': 'logo', 'content-type': file.type || 'application/octet-stream' }, body: file,
      });
      const path = uploaded.path || uploaded.url;
      if (!path) throw new Error('The sandbox upload did not return a file path.');
      setBrand((current) => ({ ...current, logoUrl: path }));
      return path;
    },
    onSuccess: () => { setNotice('Logo uploaded. Save your brand profile to keep this change.'); setError(''); },
    onError: (cause: Error) => setError(cause.message),
  });
  const update = (key: keyof DevBrand, value: string) => setBrand((current) => ({ ...current, [key]: value }));
  if (!import.meta.env.DEV) return <DevFrame title="Development only" description="Local brand settings are disabled outside development."><div className="dev-panel">Sandbox features are disabled in this environment.</div></DevFrame>;
  return <DevFrame title="Business settings" description="Give your content a consistent voice, visual identity, and useful business details." back={<DevBack href="/dashboard">Back to workspace</DevBack>}>
    {brandQuery.isLoading ? <DevLoading /> : brandQuery.isError ? <DevError error={brandQuery.error.message} retry={() => void brandQuery.refetch()} /> : <>
      {error && <DevError error={error} retry={() => setError('')} />}{notice && <div className="dev-notice" role="status">{notice}</div>}
      <div style={{ display: 'grid', gap: 15 }}>
        <section className="dev-panel">
          <div className="dev-panel-head"><div><h2>Brand profile</h2><p>These details guide the voice and look of your generated content.</p></div><Palette size={18} color="#587766" /></div>
          <div className="dev-form-grid">
            <div className="dev-field"><label htmlFor="brand-name">Business name</label><input id="brand-name" className="dev-input" value={brand.businessName} onChange={(event) => update('businessName', event.target.value)} data-testid="input-brand-name" /></div>
            <div className="dev-field"><label>Logo</label><div className="dev-logo-row">{brand.logoUrl ? <img src={brand.logoUrl} alt="Business logo" className="dev-logo-preview" /> : <span className="dev-logo-preview dev-logo-empty"><Building2 size={20} /></span>}<label className="dev-upload-inline"><Upload size={13} />{logoFile ? 'Change image' : 'Upload logo'}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => { const next = event.target.files?.[0] || null; setLogoFile(next); if (next) uploadLogo.mutate(next); }} data-testid="input-brand-logo" /></label>{uploadLogo.isPending && <small>Uploading…</small>}</div></div>
            <div className="dev-field"><label htmlFor="brand-phone">Phone</label><input id="brand-phone" className="dev-input" value={brand.phone} onChange={(event) => update('phone', event.target.value)} data-testid="input-brand-phone" /></div>
            <div className="dev-field"><label htmlFor="brand-whatsapp">Business WhatsApp number <span aria-hidden="true">*</span></label><input id="brand-whatsapp" className="dev-input" type="tel" inputMode="tel" value={brand.whatsappNumber} onChange={(event) => update('whatsappNumber', event.target.value)} placeholder="+256 7XX XXX XXX" required data-testid="input-brand-whatsapp" /><small>Required for customer order links. Customers still review and send their message in WhatsApp.</small></div>
            <div className="dev-field"><label htmlFor="brand-location">Location</label><input id="brand-location" className="dev-input" value={brand.location} onChange={(event) => update('location', event.target.value)} data-testid="input-brand-location" /></div>
            <div className="dev-field"><label htmlFor="brand-primary">Primary brand color</label><input id="brand-primary" className="dev-input dev-color" type="color" value={brand.primaryColor || '#286b58'} onChange={(event) => update('primaryColor', event.target.value)} data-testid="input-brand-primary-color" /></div>
            <div className="dev-field"><label htmlFor="brand-secondary">Secondary brand color</label><input id="brand-secondary" className="dev-input dev-color" type="color" value={brand.secondaryColor || '#d7edaa'} onChange={(event) => update('secondaryColor', event.target.value)} data-testid="input-brand-secondary-color" /></div>
            <div className="dev-field full"><label htmlFor="brand-bio">Short business bio</label><textarea id="brand-bio" className="dev-short" value={brand.bio} onChange={(event) => update('bio', event.target.value)} data-testid="input-brand-bio" /></div>
            <div className="dev-field"><label htmlFor="brand-products">Products and services</label><textarea id="brand-products" value={brand.productsServices} onChange={(event) => update('productsServices', event.target.value)} data-testid="input-brand-products" /></div>
            <div className="dev-field"><label htmlFor="brand-prices">Prices</label><textarea id="brand-prices" value={brand.prices} onChange={(event) => update('prices', event.target.value)} data-testid="input-brand-prices" /></div>
            <div className="dev-field"><label htmlFor="brand-tone">Content tone</label><select id="brand-tone" value={brand.tone} onChange={(event) => update('tone', event.target.value)} data-testid="select-brand-tone"><option value="funny">Funny</option><option value="professional">Professional</option><option value="luxury">Luxury</option></select></div>
            <div className="dev-field"><label htmlFor="brand-audience">Target audience</label><input id="brand-audience" className="dev-input" value={brand.targetAudience} onChange={(event) => update('targetAudience', event.target.value)} data-testid="input-brand-audience" /></div>
          </div>
          <div className="dev-actions"><span style={{ color: '#78857b', fontSize: 10 }}>Changes are saved to the local SQLite sandbox.</span><button type="button" className="dev-btn" onClick={() => { setError(''); setNotice(''); save.mutate(); }} disabled={save.isPending || uploadLogo.isPending} data-testid="button-save-brand">{save.isPending ? 'Saving profile…' : <>Save brand profile <Check size={14} /></>}</button></div>
        </section>
        <DevWhatsAppProductsManager />
        <ConnectedAccountsPanel />
         <DevWorkflowAutomationSettings />
      </div>
    </>}
  </DevFrame>;
}
