import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'wouter';
import {
  ArrowLeft, ArrowRight, BadgeCheck, Building2, Check, CheckCircle2,
  CircleAlert, Clock3, CreditCard, FileImage, FileText, Instagram, Link2, LockKeyhole,
  Palette, RefreshCw, ShieldCheck, Upload, WalletCards, X, Facebook, Youtube,
  Linkedin, Music2, MessageCircle, BriefcaseBusiness, AtSign, Sparkles, CalendarDays,
} from 'lucide-react';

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
  workspaceName: string;
  subscription: Subscription;
  usage: { used: number; limit: number };
  platforms: { connected: number; limit: number; accounts: DevAccount[] };
  summary: { drafts: number; needsReview: number; scheduled: number; publishedThisMonth: number; failed: number };
  posts: Array<{ id: string; title: string; caption: string; status: string; scheduledAt: string; createdAt: string; platforms: string[]; formats: Record<string, string> }>;
};
type DevBrand = {
  businessName: string;
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
  bio: string;
  phone: string;
  location: string;
  productsServices: string;
  prices: string;
  tone: 'funny' | 'professional' | 'luxury';
  targetAudience: string;
};
type DevAccount = { platform: string; status: 'connected' | 'needs_reconnect'; followers: number };
type AdminPayment = { id: string; client: string; plan: Plan; billingType: BillingType; amount: number; fullAmount: number; balance: number; reference: string; proofUrl: string; createdAt: string; status: string; rejectionReason?: string; paymentMethod: string; reconciliationStatus: string };
type ApiError = { error?: string };
type SavedDevPost = DevDashboard['posts'][number] & { mediaFileId?: string | null };

const DEV_HEADERS = { 'x-acs-dev-session': 'dev-user-1' };
const ADMIN_HEADERS = { 'x-acs-dev-admin': 'dev-admin-1' };

async function devRequest<T>(url: string, init: RequestInit = {}, admin = false): Promise<T> {
  const headers = new Headers(init.headers);
  new Headers(admin ? ADMIN_HEADERS : DEV_HEADERS).forEach((value, key) => headers.set(key, value));
  if (init.body && !(init.body instanceof Blob) && !(init.body instanceof FormData) && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  const response = await fetch(url, { ...init, headers });
  const result = response.status === 204 ? undefined : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((result as ApiError)?.error || `Request failed (${response.status}).`);
  return result as T;
}

export function devSandboxAdminRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  return devRequest<T>(url, init, true);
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
    .dark .dev-feature{--ink:#e4ece7;--muted:#a0aca4;--line:#33443b;--paper:#101a17;--surface:#17231e;--green:#62b991;--green-dark:#9dd9b4;--amber:#dab071;--red:#e29a8e;background:radial-gradient(ellipse at 90% 0%,#21352a 0,transparent 35%),var(--paper);color:var(--ink)}.dark .dev-plan,.dark .dev-account,.dark .dev-row,.dark .dev-summary,.dark .dev-input,.dark .dev-field textarea,.dark .dev-field select{background:#17231e;color:#e4ece7;border-color:#33443b}.dark .dev-plan.selected,.dark .dev-choice[aria-pressed=true],.dark .dev-radio.active{background:#21382b}.dark .dev-input::placeholder,.dark .dev-field textarea::placeholder{color:#96a69b}.dark .dev-plan-detail,.dark .dev-post-platforms label,.dark .dev-brand-facts strong{color:#ccd8ce}.dark .dev-inline-summary,.dark .dev-inline-stats article,.dark .dev-format-copy,.dark .dev-list details p{background:#17231e;border-color:#33443b}.dark .dev-inline-dashboard .dev-panel,.dark .dark .dev-feature .dev-panel{background:#17231e;border-color:#33443b;color:#e4ece7}.dark .dev-upload,.dark .dev-upload-inline{background:#17231e;border-color:#44564b;color:#c6d4ca}
    @keyframes dev-shimmer{to{background-position:-200% 0}}@media(max-width:720px){.dev-feature{padding:20px 15px 35px}.dev-top{margin-bottom:27px}.dev-heading{align-items:flex-start;flex-direction:column}.dev-plan-grid{grid-template-columns:1fr}.dev-plan{min-height:0}.dev-payment-grid{grid-template-columns:1fr}.dev-form-grid{grid-template-columns:1fr}.dev-field.full{grid-column:auto}.dev-row{grid-template-columns:1fr 1fr;gap:11px}.dev-row-actions{grid-column:1/-1}.dev-account-grid{grid-template-columns:1fr}.dev-actions{align-items:stretch;flex-direction:column-reverse}.dev-actions .dev-btn{width:100%}}@media(prefers-reduced-motion:reduce){.dev-feature *{animation-duration:.01ms!important;transition-duration:.01ms!important}}
  `}</style>;
}

function DevFrame({ title, description, children, back }: { title: string; description: string; children: ReactNode; back?: ReactNode }) {
  return <main className="dev-feature"><DevStyles /><div className="dev-wrap">
    <div className="dev-top"><div className="dev-brand"><span className="dev-mark"><Building2 size={18} /></span><span>Auto Content Studio</span></div><span className="dev-environment"><i /> Isolated dev sandbox</span></div>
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
    }>('/api/dev-sandbox/admin/payments', {}, true),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const queryClient = useQueryClient();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const review = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'approve' | 'reject' }) => devRequest(`/api/dev-sandbox/admin/payments/${encodeURIComponent(id)}/review`, {
      method: 'POST',
      body: JSON.stringify({ action, ...(action === 'reject' && reasons[id]?.trim() ? { reason: reasons[id].trim() } : {}) }),
    }, true),
    onSuccess: async (_data, variables) => {
      setNotice(`Payment ${variables.action === 'approve' ? 'approved' : 'rejected'} in the development sandbox.`);
      setError('');
      await queryClient.invalidateQueries({ queryKey: ['dev-sandbox-admin-payments'] });
      await queryClient.invalidateQueries({ queryKey: ['dev-sandbox-dashboard'] });
    },
    onError: (cause: Error) => setError(cause.message),
  });
  const refund = useMutation({
    mutationFn: (id: string) => devRequest<{ message: string }>(
      `/api/dev-sandbox/admin/payments/${encodeURIComponent(id)}/refund`,
      { method: 'POST', body: JSON.stringify({}) },
      true,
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
          {payment.status === 'pending' ? <div className="dev-row-actions"><input className="dev-input" aria-label={`Rejection reason for ${payment.client}`} placeholder="Reason if rejecting" value={reasons[payment.id] || ''} onChange={(event) => setReasons((current) => ({ ...current, [payment.id]: event.target.value }))} style={{ width: 130, padding: '8px' }} data-testid={`input-reason-${payment.id}`} /><button type="button" className="dev-btn" disabled={review.isPending} onClick={() => review.mutate({ id: payment.id, action: 'approve' })} data-testid={`button-approve-${payment.id}`}><Check size={13} /> Approve</button><button type="button" className="dev-btn danger" disabled={review.isPending} onClick={() => review.mutate({ id: payment.id, action: 'reject' })} data-testid={`button-reject-${payment.id}`}><X size={13} /> Reject</button></div> : <div className="dev-row-actions"><span className="dev-status"><CheckCircle2 size={12} /> Reviewed</span>{payment.rejectionReason && <small>{payment.rejectionReason}</small>}{payment.status === 'approved' && <button type="button" className="dev-btn danger" disabled={refund.isPending} onClick={() => { if (window.confirm('Mark this sandbox payment refunded and pause the business? No funds will be returned.')) refund.mutate(payment.id); }} data-testid={`button-refund-${payment.id}`}>Refund</button>}</div>}
      </article>)}</div> : <div className="dev-empty"><Clock3 size={20} /><strong>No payments waiting</strong>New payment proofs will appear here when submitted.</div>}
      </section>
    </>}
  </DevFrame>;
}

const emptyBrand: DevBrand = { businessName: '', logoUrl: '', primaryColor: '#286b58', secondaryColor: '#d7edaa', bio: '', phone: '', location: '', productsServices: '', prices: '', tone: 'professional', targetAudience: '' };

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

export function DevDashboardHome() {
  const queryClient = useQueryClient();
  const dashboard = useDevDashboard();
  const brandQuery = useQuery({
    queryKey: ['dev-sandbox-brand'],
    queryFn: () => devRequest<{ brand: DevBrand }>('/api/dev-sandbox/brand'),
    retry: false,
  });
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [idea, setIdea] = useState('');
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([]);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [saveError, setSaveError] = useState('');
  const [savedPost, setSavedPost] = useState<SavedDevPost | null>(null);
  const [activeFormat, setActiveFormat] = useState('');
  const connected = dashboard.data?.platforms.accounts.filter((account) => account.status === 'connected') || [];
  const subscription = dashboard.data?.subscription;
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
        body: JSON.stringify({ title, idea, platforms: selectedPlatforms, mediaFileId }),
      });
    },
    onSuccess: async (result) => {
      setSavedPost(result.post);
      setActiveFormat(Object.keys(result.post.formats)[0] || '');
      setTitle('');
      setIdea('');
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
  const planName = subscription?.plan ? `${subscription.plan[0].toUpperCase()}${subscription.plan.slice(1)}` : 'No package';
  const billingName = subscription?.billingType ? `${subscription.billingType[0].toUpperCase()}${subscription.billingType.slice(1)}` : 'Not selected';
  const statusLabel = subscription?.status === 'active'
    ? `Active${subscription.renewalAt ? ` — Renews ${new Date(subscription.renewalAt).toLocaleDateString()}` : ''}`
    : subscription?.status === 'pending' ? 'Payment Pending — Waiting Approval'
      : subscription?.status === 'rejected' ? 'Payment rejected — choose a package again' : 'Inactive';
  const posts = dashboard.data?.posts || [];

  return <div className="dev-inline-dashboard">
    <DevStyles />
    <header className="dev-inline-heading">
      <div><span className="dev-kicker"><Building2 size={13} /> Local development workspace</span><h1>My Business</h1><p>One brand, one content brain, one place to manage publishing.</p></div>
      <Link href="/settings" className="dev-btn secondary"><Palette size={14} /> Edit Brand Profile</Link>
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
      {subscription?.status === 'pending' && <p className="dev-inline-pending">Payment Pending — Waiting Approval. <Link href="/billing/payment">View payment details</Link></p>}
    </section>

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

    <section className="dev-panel dev-inline-create">
      <div className="dev-panel-head"><div><h2>Create a post</h2><p>One idea produces six platform-ready formats and counts as one post.</p></div><button type="button" className="dev-btn" onClick={() => { setFormOpen((value) => !value); setSaveError(''); }}><Sparkles size={14} /> {formOpen ? 'Close form' : 'Create post'}</button></div>
      {saveError && <div className="dev-error" role="alert">{saveError}</div>}
      {formOpen && <form className="dev-create-form" onSubmit={(event) => { event.preventDefault(); setSaveError(''); savePost.mutate(); }}>
        <label className="dev-field"><span>Title</span><input className="dev-input" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} placeholder="A short working title" /></label>
        <label className="dev-field"><span>Idea text</span><textarea className="dev-input" value={idea} onChange={(event) => setIdea(event.target.value)} rows={4} maxLength={4000} placeholder="What should this post tell customers?" required /></label>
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
      {dashboard.isLoading ? <DevLoading /> : posts.length ? <div className="dev-list">{posts.map((post) => <article className="dev-row" key={post.id}><div className="dev-row-main"><strong>{post.title}</strong><small>{post.status} · {post.platforms?.map((platform) => platformNames[platform] || platform).join(', ') || 'Earlier test post'}</small></div><span className="dev-status">{new Date(post.scheduledAt).toLocaleString()}</span><details><summary>Formats</summary>{Object.entries(post.formats || {}).map(([format, copy]) => <p key={format}><strong>{format}</strong><br />{copy}</p>)}</details></article>)}</div> : <div className="dev-empty"><FileText size={20} /><strong>No posts yet</strong>Save your first branded post to begin.</div>}
    </section>
    <section className="dev-panel">
      <div className="dev-panel-head"><div><h2>Workspace tools</h2><p>Open the existing feature routes.</p></div><CalendarDays size={17} /></div>
      <div className="dev-preview-links">{[['/calendar', 'Calendar'], ['/posts', 'Posts'], ['/queue', 'Queue'], ['/approvals', 'Approvals'], ['/analytics', 'Analytics'], ['/ideas', 'Ideas'], ['/flow', 'Flow prompts'], ['/video-studio', 'Video Studio'], ['/integrations', 'Integrations'], ['/campaigns', 'Campaigns'], ['/ads', 'Ads Plus'], ['/billing', 'Billing'], ['/settings', 'Business settings'], ['/admin', 'CEO Dashboard'], ['/admin/businesses', 'Businesses'], ['/admin/payments', 'Admin payments'], ['/admin/automation', 'Automation'], ['/admin/settings', 'System settings']].map(([href, label]) => <Link className="dev-btn secondary" href={href} key={href}>{label}</Link>)}</div>
    </section>
  </div>;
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
        <ConnectedAccountsPanel />
      </div>
    </>}
  </DevFrame>;
}
