import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'wouter';
import {
  Activity, ArrowLeft, ArrowRight, BadgeDollarSign, BellRing, Building2,
  Check, ChevronRight, CircleAlert, Clock3, CreditCard, ExternalLink, FileText, Filter,
  Download, Layers3, LockKeyhole, MessageSquare, Pause, Play, RefreshCw, Search, Settings2,
  ShieldCheck, SlidersHorizontal, Sparkles, Trash2, UserRound, Users, Wallet, type LucideIcon,
} from 'lucide-react';
import { devSandboxAdminRequest, DevWorkspaceSwitcher } from './DevBusinessFeatures';

type Plan = 'silver' | 'gold' | 'platinum';
type Billing = 'monthly' | 'yearly' | 'lifetime';
type Business = {
  id: string; businessName: string; email: string; package: string | null; billingType: string | null;
  subscriptionStatus: string; businessStatus: 'active' | 'paused' | 'deleted'; amount: number;
  renewsAt: string | null; lastPostAt: string | null; lastLoginAt: string | null; loginLabel: string;
  health: 'green' | 'yellow' | 'red'; postsThisMonth: number; internalNote: string;
};
type Overview = {
  summary: { totalBusinesses: number; mrr: number; active: number; expiringIn7Days: number; pendingPayments: number; postsThisMonth: number; nextMonthForecast: number };
  businesses: Business[];
};
type TimelineEvent = { id: string; type: 'post' | 'payment' | 'login' | 'admin'; title: string; detail: string; createdAt: string };
type Automation = {
  toggles: { reminder7d: boolean; reminder1d: boolean; pauseOnExpiry: boolean; paymentSuccess: boolean };
  previews: Array<{ id: string; trigger: string; message: string; enabled: boolean; scheduledFor: string | null }>;
  outbox: Array<{ id: string; message: string; status: string; createdAt: string }>;
};
type Prices = Record<Plan, Record<Billing, number>>;
type Settings = { systemWhatsappNumber: string; manualMomoNumber: string; airtelMomoNumber: string; packagePrices: Prices; pesapalMode: 'test'; pesapalConfigured: false };

const ROOT = '/api/dev-sandbox/admin';
const keys = { overview: ['dev-admin-v2', 'overview'], businesses: ['dev-admin-v2', 'businesses'], automation: ['dev-admin-v2', 'automation'], settings: ['dev-admin-v2', 'settings'] };
const money = (value: number) => `${Number(value || 0).toLocaleString('en-UG')} UGX`;
const date = (value?: string | null) => value ? new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium' }).format(new Date(value)) : 'Not recorded';
const time = (value: string) => new Intl.DateTimeFormat('en-UG', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const readJson = (value: unknown) => JSON.stringify(value);
function useAdminQuery<T>(key: readonly unknown[], url: string) {
  return useQuery({ queryKey: key, queryFn: () => devSandboxAdminRequest<T>(url), enabled: import.meta.env.DEV, retry: false, refetchOnWindowFocus: false });
}
function AdminStyle() {
  return <style>{`
    .adm{--app-font-sans:"DM Sans",ui-sans-serif,system-ui,sans-serif;--app-font-serif:"Iowan Old Style","Palatino Linotype",Georgia,serif;--app-font-mono:"SFMono-Regular",Consolas,monospace;--a-ink:#21332e;--a-muted:#718078;--a-line:#dce5dc;--a-paper:#f3f6f0;--a-card:#fffefa;--a-green:#286b58;--a-green2:#174d40;--a-lime:#d8edb6;--a-amber:#a96f32;--a-red:#a74c43;color:var(--a-ink);font-family:var(--app-font-sans,system-ui,sans-serif);min-height:100dvh;background:radial-gradient(ellipse at 76% -8%,#e7efdc 0,transparent 34%),var(--a-paper);padding:20px clamp(14px,3vw,44px) 44px}
    .adm *{box-sizing:border-box}.adm-inner{max-width:1480px;margin:auto}.adm-header{display:flex;align-items:center;justify-content:space-between;gap:15px;padding:3px 0 18px;border-bottom:1px solid var(--a-line)}.adm-brand{display:flex;align-items:center;gap:10px;font-size:13px;font-weight:800;letter-spacing:-.3px}.adm-mark{display:grid;place-items:center;width:34px;height:34px;color:#edf3e9;background:var(--a-green);border-radius:11px 11px 11px 4px}.adm-chip{display:inline-flex;align-items:center;gap:7px;padding:7px 10px;border:1px solid #cadaC8;border-radius:999px;background:#edf4e7;color:#506c56;font:700 9px var(--app-font-mono,monospace);letter-spacing:.65px;text-transform:uppercase;white-space:nowrap}.adm-chip i{width:6px;height:6px;border-radius:50%;background:#67a66b}.adm-nav{display:flex;align-items:center;gap:4px;margin:18px 0 27px;padding:5px;border:1px solid var(--a-line);border-radius:12px;background:#f8faf5;width:max-content;max-width:100%}.adm-nav a{padding:9px 13px;border-radius:8px;color:#66766d;font-size:11px;font-weight:700;white-space:nowrap;transition:background .18s,color .18s}.adm-nav a:hover{color:var(--a-green);background:#edf3e9}.adm-nav a[aria-current=page]{background:var(--a-green);color:#f6f8f0}.adm-nav .return{border-left:1px solid var(--a-line);margin-left:4px;padding-left:15px;color:#748278}
    .adm-title{display:flex;align-items:flex-end;justify-content:space-between;gap:20px;margin:0 0 22px}.adm-title h1{font:700 clamp(30px,4vw,46px)/1.02 var(--app-font-serif,Georgia,serif);letter-spacing:-1.7px;margin:8px 0 8px}.adm-title p{margin:0;color:var(--a-muted);font-size:12px;line-height:1.55;max-width:640px}.adm-eyebrow{display:flex;align-items:center;gap:7px;color:var(--a-green);font:700 9px var(--app-font-mono,monospace);letter-spacing:1px;text-transform:uppercase}.adm-panel{padding:clamp(16px,2.3vw,25px);border:1px solid var(--a-line);border-radius:15px;background:var(--a-card);box-shadow:0 10px 28px rgba(33,67,48,.035)}.adm-panel-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:17px}.adm-panel-head h2{margin:0;font:700 17px/1.15 var(--app-font-serif,Georgia,serif);letter-spacing:-.35px}.adm-panel-head p{margin:6px 0 0;color:var(--a-muted);font-size:10px;line-height:1.5}.adm-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:14px}.adm-metric{min-height:129px;padding:17px;border:1px solid var(--a-line);border-radius:13px;background:linear-gradient(150deg,#fffefa,#f8faf4)}.adm-metric-top{display:flex;align-items:center;justify-content:space-between;color:#738078;font-size:10px;font-weight:650}.adm-metric-icon{width:29px;height:29px;display:grid;place-items:center;border-radius:9px;background:#edf4e8;color:var(--a-green)}.adm-metric strong{display:block;margin-top:15px;font:700 clamp(21px,2.7vw,30px)/1 var(--app-font-serif,Georgia,serif);letter-spacing:-.8px}.adm-metric small{display:block;margin-top:7px;color:var(--a-muted);font-size:9px}.adm-columns{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(265px,.75fr);gap:14px;align-items:start}.adm-top-businesses{display:grid;gap:0}.adm-business-line{display:grid;grid-template-columns:minmax(145px,1fr) 92px 110px 96px auto;gap:12px;align-items:center;padding:13px 0;border-top:1px solid #e9eee7}.adm-business-line:first-child{border-top:0;padding-top:0}.adm-business-name{min-width:0}.adm-business-name strong{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px}.adm-business-name small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:4px;color:var(--a-muted);font-size:9px}.adm-cell{font-size:10px;color:#455a4e}.adm-cell span{display:block;color:var(--a-muted);font-size:9px;margin-bottom:4px}.adm-link{display:inline-flex;align-items:center;gap:5px;color:var(--a-green);font-size:10px;font-weight:750;white-space:nowrap}.adm-link:hover{text-decoration:underline;text-underline-offset:3px}.adm-status{display:inline-flex;align-items:center;gap:5px;width:max-content;padding:5px 8px;border-radius:99px;background:#edf4e8;color:#4e7558;font-size:9px;font-weight:750;text-transform:capitalize}.adm-status:before{content:'';width:5px;height:5px;border-radius:50%;background:#68a56d}.adm-status.paused,.adm-status.pending{background:#faf1df;color:#946933}.adm-status.paused:before,.adm-status.pending:before{background:#c89549}.adm-status.deleted,.adm-status.red,.adm-status.rejected{background:#fff0ec;color:#a45146}.adm-status.deleted:before,.adm-status.red:before,.adm-status.rejected:before{background:#c66c5d}.adm-status.yellow{background:#faf1df;color:#946933}.adm-status.yellow:before{background:#c89549}.adm-warning{display:flex;gap:10px;align-items:flex-start;padding:12px;border:1px solid #e9ddc7;border-radius:10px;background:#fcf7eb;color:#785d36;font-size:10px;line-height:1.5}.adm-warning svg{flex:0 0 auto}.adm-note{padding:13px 14px;border:1px solid #d4e4d1;border-radius:11px;background:#eff5e9;color:#4c6a52;font-size:10px;line-height:1.55}.adm-stack{display:grid;gap:13px}.adm-list-tools{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}.adm-search{display:flex;align-items:center;gap:8px;min-width:min(100%,290px);height:39px;padding:0 11px;border:1px solid var(--a-line);border-radius:9px;background:#fffefa;color:#718078}.adm-search input{min-width:0;width:100%;border:0;outline:0;background:transparent;color:var(--a-ink);font:500 11px var(--app-font-sans,system-ui,sans-serif)}.adm-select{height:39px;padding:0 10px;border:1px solid var(--a-line);border-radius:9px;background:#fffefa;color:#52645a;font:650 10px var(--app-font-sans,system-ui,sans-serif)}.adm-table-wrap{overflow:auto;border:1px solid #e4eae1;border-radius:11px}.adm-table{width:100%;border-collapse:collapse;min-width:850px}.adm-table th{padding:11px 12px;background:#f6f8f2;color:#78847d;text-align:left;font:700 9px var(--app-font-mono,monospace);letter-spacing:.6px;text-transform:uppercase;white-space:nowrap}.adm-table td{padding:12px;border-top:1px solid #e9eee7;vertical-align:middle;font-size:10px}.adm-table tr:hover td{background:#fbfcf8}.adm-check{accent-color:var(--a-green);width:14px;height:14px}.adm-rowname{max-width:195px}.adm-rowname strong{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px}.adm-rowname small{display:block;color:var(--a-muted);margin-top:4px;font-size:9px}.adm-table .adm-link{font-size:9px}.adm-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}.adm-toolbar-left,.adm-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.adm-btn{display:inline-flex;justify-content:center;align-items:center;gap:7px;min-height:36px;padding:0 12px;border:1px solid transparent;border-radius:9px;background:var(--a-green);color:#f9fbf6;font-size:10px;font-weight:750;cursor:pointer;transition:transform .18s,background .18s}.adm-btn:hover:not(:disabled){transform:translateY(-1px);background:var(--a-green2)}.adm-btn:disabled{opacity:.55;cursor:not-allowed}.adm-btn.secondary{border-color:var(--a-line);background:#fffefa;color:#52645a}.adm-btn.secondary:hover:not(:disabled){background:#f2f6ef}.adm-btn.danger{border-color:#ecd3cb;background:#fff8f5;color:#a14d43}.adm-btn.quiet{border-color:transparent;background:transparent;color:#65756b}.adm-btn.small{min-height:30px;padding:0 9px;font-size:9px}.adm-feedback{padding:10px 12px;margin-bottom:12px;border-radius:9px;background:#eff5e9;color:#48664d;font-size:10px}.adm-error{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 13px;border:1px solid #ebd1c9;border-radius:10px;background:#fff3ef;color:#984e42;font-size:10px}.adm-error button{display:flex;align-items:center;gap:5px;border:0;background:transparent;color:inherit;font-weight:750;font-size:9px;cursor:pointer}.adm-skeleton{height:58px;border-radius:10px;background:linear-gradient(100deg,#e8eee6 20%,#f5f7f1 45%,#e8eee6 70%);background-size:200% 100%;animation:adm-shimmer 1.4s infinite}.adm-empty{display:grid;justify-items:center;text-align:center;gap:8px;padding:30px 17px;border:1px dashed #d5dfd4;border-radius:11px;color:var(--a-muted);font-size:10px;line-height:1.55}.adm-empty strong{color:#40574a;font-size:12px}.adm-empty svg{color:#698d72}.adm-footer{display:flex;align-items:center;gap:7px;margin-top:20px;color:#7e8c83;font-size:9px}.adm-footer svg{color:#648a6d}.adm-detail-grid{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(280px,.8fr);gap:14px;align-items:start}.adm-facts{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.adm-fact{padding:12px;border:1px solid #e5ebe2;border-radius:10px;background:#fafbf7}.adm-fact span{display:block;color:var(--a-muted);font-size:9px;margin-bottom:7px}.adm-fact strong{font-size:11px;overflow-wrap:anywhere}.adm-timeline{display:grid}.adm-event{position:relative;display:grid;grid-template-columns:29px minmax(0,1fr) auto;gap:10px;padding:12px 0;border-top:1px solid #e9eee7}.adm-event:first-child{border-top:0;padding-top:0}.adm-event-icon{width:28px;height:28px;display:grid;place-items:center;border-radius:9px;background:#edf4e8;color:var(--a-green)}.adm-event h3{margin:1px 0 4px;font-size:10px}.adm-event p{margin:0;color:var(--a-muted);font-size:9px;line-height:1.5}.adm-event time{color:#87938b;font-size:8px;white-space:nowrap}.adm-form-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.adm-field{min-width:0}.adm-field.full{grid-column:1/-1}.adm-field label{display:block;margin-bottom:6px;color:#596d60;font-size:9px;font-weight:750}.adm-field input,.adm-field textarea,.adm-field select{width:100%;min-height:39px;padding:9px 10px;border:1px solid #d8e1d7;border-radius:8px;background:#fffefa;color:var(--a-ink);outline:0;font:500 10px var(--app-font-sans,system-ui,sans-serif)}.adm-field textarea{min-height:88px;resize:vertical;line-height:1.5}.adm-field input:focus,.adm-field textarea:focus,.adm-field select:focus{border-color:#6b9c7b;box-shadow:0 0 0 3px #6b9c7b1b}.adm-control-list{display:grid}.adm-control{display:flex;align-items:center;justify-content:space-between;gap:15px;padding:14px 0;border-top:1px solid #e9eee7}.adm-control:first-child{border-top:0;padding-top:0}.adm-control strong{display:block;font-size:10px}.adm-control small{display:block;margin-top:4px;color:var(--a-muted);font-size:9px;line-height:1.45}.adm-switch{position:relative;flex:0 0 auto;width:39px;height:22px;border:0;border-radius:99px;background:#cbd5ca;cursor:pointer;transition:background .18s}.adm-switch:after{content:'';position:absolute;width:16px;height:16px;left:3px;top:3px;border-radius:50%;background:#fffefa;transition:transform .18s}.adm-switch[aria-checked=true]{background:var(--a-green)}.adm-switch[aria-checked=true]:after{transform:translateX(17px)}.adm-preview{padding:12px 0;border-top:1px solid #e9eee7}.adm-preview:first-child{border-top:0;padding-top:0}.adm-preview-top{display:flex;justify-content:space-between;gap:10px;color:#718078;font-size:9px}.adm-preview p{margin:8px 0 0;color:#40564a;font-size:10px;line-height:1.55}.adm-outbox{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;padding:12px 0;border-top:1px solid #e9eee7}.adm-outbox:first-child{border-top:0;padding-top:0}.adm-outbox p{margin:0;font-size:9px;line-height:1.5;color:#52645a}.adm-outbox small{display:block;margin-top:5px;color:var(--a-muted);font-size:8px}.adm-price-table{width:100%;border-collapse:collapse}.adm-price-table th,.adm-price-table td{padding:10px 7px;border-bottom:1px solid #e9eee7;text-align:left;font-size:9px}.adm-price-table th{color:#718078;font:700 8px var(--app-font-mono,monospace);text-transform:uppercase;letter-spacing:.5px}.adm-price-table input{width:100%;min-width:80px;height:35px;padding:0 8px;border:1px solid #d8e1d7;border-radius:7px;background:#fffefa;color:var(--a-ink);font-size:10px}.adm-savebar{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:16px;padding-top:14px;border-top:1px solid #e9eee7}.adm-mono{font-family:var(--app-font-mono,monospace);font-size:9px;color:#6f7d74}.adm-section-label{margin:17px 0 8px;color:#728078;font:700 8px var(--app-font-mono,monospace);letter-spacing:.7px;text-transform:uppercase}
    @keyframes adm-shimmer{to{background-position:-200% 0}}@media(max-width:920px){.adm-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.adm-columns,.adm-detail-grid{grid-template-columns:1fr}.adm-business-line{grid-template-columns:minmax(130px,1fr) 80px 100px auto}.adm-business-line .hide-tablet{display:none}}
    @media(max-width:650px){.adm{padding:14px 12px 30px}.adm-header{align-items:flex-start}.adm-chip{font-size:8px;padding:7px}.adm-nav{width:100%;overflow:auto;margin:14px 0 22px}.adm-nav a{padding:9px 11px;font-size:10px}.adm-title{align-items:flex-start;flex-direction:column;margin-bottom:17px}.adm-title h1{font-size:34px}.adm-grid{gap:8px}.adm-metric{min-height:110px;padding:13px}.adm-metric strong{margin-top:12px;font-size:23px}.adm-list-tools,.adm-toolbar{align-items:stretch;flex-direction:column}.adm-search{width:100%}.adm-facts{grid-template-columns:repeat(2,minmax(0,1fr))}.adm-form-grid{grid-template-columns:1fr}.adm-field.full{grid-column:auto}.adm-event{grid-template-columns:28px minmax(0,1fr)}.adm-event time{grid-column:2}.adm-savebar{align-items:stretch;flex-direction:column}.adm-savebar .adm-btn{width:100%}.adm-business-line{grid-template-columns:minmax(0,1fr) auto;gap:8px}.adm-business-line .hide-mobile{display:none}.adm-business-line .adm-link{justify-self:end}.adm-actions{width:100%}.adm-actions .adm-btn{flex:1}.adm-panel{border-radius:12px}}
    @media(prefers-reduced-motion:reduce){.adm *{animation-duration:.01ms!important;transition-duration:.01ms!important}}
    .adm-grid{grid-template-columns:repeat(6,minmax(0,1fr))}.adm-business-line{grid-template-columns:minmax(125px,1fr) 82px 100px 86px 82px auto}
    @media(max-width:1200px){.adm-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.adm-business-line{grid-template-columns:minmax(120px,1fr) 80px 100px 80px auto}.adm-business-line .hide-tablet{display:none}}
    @media(max-width:920px){.adm-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
    @media(max-width:650px){.adm-metric strong{font-size:20px}}
    html.dark .adm{--a-ink:var(--text-primary,#f1f5f9);--a-muted:#a5b1bd;--a-line:#334155;--a-paper:var(--bg-page,#0f0f0f);--a-card:var(--bg-card,#1a1a1a);background:var(--bg-page,#0f0f0f);color:var(--text-primary,#f1f5f9)}
    html.dark .adm-panel,html.dark .adm-metric,html.dark .adm-nav,html.dark .adm-search,html.dark .adm-select,html.dark .adm-fact,html.dark .adm-field input,html.dark .adm-field textarea,html.dark .adm-field select,html.dark .adm-price-table input{background:var(--bg-card,#1a1a1a);color:var(--text-primary,#f1f5f9);border-color:var(--border,#334155);box-shadow:none}
    html.dark .adm-metric{background:var(--bg-card,#1a1a1a)}
    html.dark .adm-nav a,html.dark .adm-cell,html.dark .adm-business-name,html.dark .adm-event h3,html.dark .adm-event p,html.dark .adm-outbox p,html.dark .adm-preview p,html.dark .adm-fact strong{color:var(--text-primary,#f1f5f9)}
    html.dark .adm-note,html.dark .adm-feedback{background:#152a24;color:#c6e2cb;border-color:#2b594a}
    html.dark .adm-warning{background:#292319;color:#ecd4a5;border-color:#5c4a2f}
    html.dark .adm-status{background:#183a30;color:#b9e1c5}
    html.dark .adm-status.yellow,html.dark .adm-status.paused,html.dark .adm-status.pending{background:#392d1d;color:#f0d49f}
    html.dark .adm-status.red,html.dark .adm-status.deleted,html.dark .adm-status.rejected{background:#3b2323;color:#f1b5ab}
    html.dark .adm-btn.secondary{background:var(--bg-card,#1a1a1a);color:var(--text-primary,#f1f5f9);border-color:var(--border,#334155)}
    html.dark .adm-table th{background:#1b2930;color:#c2ccd1}
    html.dark .adm-table td{border-color:#334155;color:var(--text-primary,#f1f5f9)}
    html.dark .adm-table tr:hover td{background:#1b2930}
    html.dark .adm-business-line,html.dark .adm-event,html.dark .adm-control,html.dark .adm-preview,html.dark .adm-outbox,html.dark .adm-price-table th,html.dark .adm-price-table td{border-color:#334155}
    html.dark .adm-search input{color:var(--text-primary,#f1f5f9)}
    html.dark .adm-search input::placeholder{color:#94a3b8}
    html.dark .adm-empty{border-color:#334155;color:#a5b1bd}
    html.dark .adm-empty strong,html.dark .adm-eyebrow,html.dark .adm-link{color:#9bd0b7}
    html.dark .adm-footer,html.dark .adm-mono{color:#a5b1bd}
    .adm,.adm-inner,.adm-panel,.adm-table-wrap{min-width:0;max-width:100%}
    @media(max-width:920px){.adm-business-line{grid-template-columns:minmax(0,1fr) auto}}
    @media(max-width:650px){.adm-business-line{width:100%;grid-template-columns:minmax(0,1fr) auto;gap:8px}.adm-business-line>*{min-width:0}.adm-business-name{overflow:hidden}.adm-business-name small{max-width:100%}}
    .adm-header-actions{display:flex;align-items:center;gap:13px;flex-wrap:wrap;justify-content:flex-end}.adm-header-actions .dev-workspace-picker span{color:var(--a-muted);font-size:8px}.adm-header-actions .dev-workspace-picker select{height:31px;max-width:210px;border-color:var(--a-line);background:var(--a-card);color:var(--a-ink);font:650 9px var(--app-font-sans,system-ui,sans-serif)}@media(max-width:650px){.adm-header-actions{align-items:flex-end;gap:8px;flex-direction:column}.adm-header-actions .dev-workspace-picker select{max-width:180px}}
  `}</style>;
}

function Nav({ active }: { active: string }) {
  const items = [['/admin', 'Overview'], ['/admin/businesses', 'Businesses'], ['/admin/payments', 'Payments'], ['/admin/automation', 'Automation'], ['/admin/settings', 'Settings']];
  return <nav className="adm-nav" aria-label="Admin V2 navigation">{items.map(([href, label]) => <Link key={href} href={href} aria-current={active === href ? 'page' : undefined}>{label}</Link>)}<Link href="/dashboard" className="return"><ArrowLeft size={12} /> Workspace</Link></nav>;
}
function Shell({ active, eyebrow = 'DEV ADMIN / LOCAL OPERATIONS', title, description, children, tools }: { active: string; eyebrow?: string; title: string; description: string; children: ReactNode; tools?: ReactNode }) {
  return <main className="adm"><AdminStyle/><div className="adm-inner">
     <header className="adm-header"><div className="adm-brand"><span className="adm-mark"><Building2 size={17}/></span><span>Auto Content Studio <span style={{color:'#849188',fontWeight:500}}> / Admin</span></span></div><div className="adm-header-actions"><DevWorkspaceSwitcher/><span className="adm-chip"><i/>Isolated DEV sandbox</span></div></header>
    <Nav active={active}/><div className="adm-title"><div><span className="adm-eyebrow"><ShieldCheck size={12}/>{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>{tools}</div>
    {import.meta.env.DEV ? children : <div className="adm-panel"><div className="adm-empty"><LockKeyhole size={19}/><strong>Development only</strong><span>Admin V2 is available only inside the isolated local DEV sandbox.</span></div></div>}<footer className="adm-footer"><LockKeyhole size={12}/> Local-only workspace · No production access, live messaging, charges, or refunds</footer>
  </div></main>;
}
function Loading() { return <div className="adm-panel" role="status" aria-label="Loading admin data"><div className="adm-skeleton"/><div className="adm-skeleton" style={{marginTop:10}}/><div className="adm-skeleton" style={{marginTop:10}}/></div>; }
function ErrorBox({ message, retry }: { message: string; retry: () => void }) { return <div className="adm-error" role="alert"><span>{message}</span><button type="button" onClick={retry}><RefreshCw size={12}/> Retry</button></div>; }
function Empty({ title, text, icon: Icon = Building2 }: { title: string; text: string; icon?: LucideIcon }) { return <div className="adm-empty"><Icon size={19}/><strong>{title}</strong><span>{text}</span></div>; }
function Metric({ label, value, note, icon: Icon }: { label: string; value: string; note: string; icon: LucideIcon }) {
  return <article className="adm-metric"><div className="adm-metric-top"><span>{label}</span><span className="adm-metric-icon"><Icon size={15}/></span></div><strong>{value}</strong><small>{note}</small></article>;
}
function Status({ value, health }: { value: string; health?: string }) { return <span className={`adm-status ${health || value.toLowerCase()}`}>{value.replaceAll('_',' ')}</span>; }
function formattedPackage(b: Business) { return [b.package, b.billingType].filter(Boolean).join(' · ') || 'No package'; }
function useRefreshBusinessQueries() {
  const qc = useQueryClient();
  return async (id?: string) => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: keys.businesses }),
      qc.invalidateQueries({ queryKey: keys.overview }),
      ...(id ? [qc.invalidateQueries({ queryKey: ['dev-admin-v2','timeline',id] })] : []),
    ]);
  };
}
function TopBusinesses({ businesses }: { businesses: Business[] }) {
  if (!businesses.length) return <Empty title="No business records yet" text="Businesses will appear here when the DEV sandbox has data." />;
  return <div className="adm-top-businesses">{businesses.slice(0,6).map((b) => <div className="adm-business-line" key={b.id}>
    <div className="adm-business-name"><strong>{b.businessName}</strong><small>{b.email}</small></div>
    <div className="adm-cell"><span>Package</span>{b.package || '—'}</div><div className="adm-cell hide-tablet"><span>Renews</span>{date(b.renewsAt)}</div>
    <Status value={b.health} health={b.health}/><Status value={b.businessStatus}/><Link className="adm-link" href={`/admin/businesses/${encodeURIComponent(b.id)}`}>Open <ChevronRight size={12}/></Link>
  </div>)}</div>;
}

export function DevAdminOverviewPage() {
  const query = useAdminQuery<Overview>(keys.overview, `${ROOT}/overview`);
  const queryClient = useQueryClient();
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const summary = query.data?.summary;
  const queueReminder = useMutation({
    mutationFn: (action: 'all_expiring' | 'renewal_reminder') => devSandboxAdminRequest<{ queued: number; message: string }>(
      `${ROOT}/automation/queue`,
      { method: 'POST', body: readJson({ action }) },
    ),
    onSuccess: async (result) => {
      setActionMessage(result.message);
      setActionError('');
      await queryClient.invalidateQueries({ queryKey: keys.automation });
    },
    onError: (error: Error) => setActionError(error.message),
  });
  const exportBusinesses = () => {
    const businesses = query.data?.businesses || [];
    const columns = ['Business', 'Email', 'Package', 'Billing type', 'Subscription status', 'Business status', 'UGX amount', 'Renewal date', 'Last posted', 'Last login', 'Health', 'Posts this month'];
    const escapeCsv = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`;
    const rows = businesses.map((business) => [
      business.businessName, business.email, business.package, business.billingType,
      business.subscriptionStatus, business.businessStatus, business.amount,
      business.renewsAt, business.lastPostAt, business.loginLabel, business.health, business.postsThisMonth,
    ]);
    const csv = [columns, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `auto-content-studio-businesses-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    setActionMessage('Excel-compatible CSV exported from isolated DEV data.');
  };
  return <Shell active="/admin" title="Operations overview" description="The owner view of the business portfolio. A quick read on recurring revenue, retention risk, and content activity."
    tools={<Link className="adm-btn secondary" href="/admin/businesses"><Users size={13}/>All businesses <ArrowRight size={13}/></Link>}>
    {query.isLoading ? <Loading/> : query.isError ? <ErrorBox message={query.error.message} retry={() => void query.refetch()}/> : summary ? <>
      <section className="adm-grid" aria-label="Business summary">
        <Metric label="Total businesses" value={summary.totalBusinesses.toLocaleString()} note="Local workspace records" icon={Building2}/>
        <Metric label="Monthly recurring revenue" value={money(summary.mrr)} note="Active recurring subscriptions" icon={BadgeDollarSign}/>
        <Metric label="Active" value={summary.active.toLocaleString()} note="Active subscription and workspace" icon={Activity}/>
        <Metric label="Expiring in 7 days" value={summary.expiringIn7Days.toLocaleString()} note="Renewals due this week" icon={Clock3}/>
        <Metric label="Pending payments" value={summary.pendingPayments.toLocaleString()} note="Waiting for manual review" icon={CreditCard}/>
        <Metric label="Posts this month" value={summary.postsThisMonth.toLocaleString()} note="Created in current month" icon={FileText}/>
      </section>
      <div className="adm-note" style={{ marginBottom: 14 }}><BadgeDollarSign size={14} style={{ verticalAlign: '-3px', marginRight: 6 }}/>Forecast if everyone renews next month: <strong>{money(summary.nextMonthForecast)}</strong>. Calculated from active renewal dates; lifetime packages are excluded.</div>
      <section className="adm-panel" style={{ marginBottom: 14 }}>
        <div className="adm-panel-head"><div><h2>Quick actions</h2><p>WhatsApp actions create local unsent previews. Export downloads an Excel-compatible CSV.</p></div><Activity size={16} color="#648a6d"/></div>
        {actionError && <ErrorBox message={actionError} retry={() => setActionError('')}/>}
        {actionMessage && <div className="adm-feedback" role="status">{actionMessage}</div>}
        <div className="adm-actions">
          <button className="adm-btn secondary" type="button" disabled={queueReminder.isPending} onClick={() => queueReminder.mutate('all_expiring')}><MessageSquare size={13}/>WhatsApp all expiring</button>
          <button className="adm-btn secondary" type="button" disabled={queueReminder.isPending} onClick={() => queueReminder.mutate('renewal_reminder')}><BellRing size={13}/>Send renewal reminder</button>
          <button className="adm-btn secondary" type="button" onClick={exportBusinesses}><Download size={13}/>Export to Excel</button>
        </div>
      </section>
      <section className="adm-columns">
        <article className="adm-panel"><div className="adm-panel-head"><div><h2>Business portfolio</h2><p>Recent accounts with current status and renewal date.</p></div><Link className="adm-link" href="/admin/businesses">View all <ArrowRight size={12}/></Link></div><TopBusinesses businesses={query.data?.businesses ?? []}/></article>
        <aside className="adm-stack">
          <article className="adm-panel"><div className="adm-panel-head"><div><h2>Needs attention</h2><p>Operational signals from the sandbox.</p></div><Activity size={17} color="#5c8068"/></div><div className="adm-stack">
            <div className="adm-warning"><Clock3 size={14}/><span><strong>{summary.expiringIn7Days}</strong> subscriptions are due in the next 7 days. Check renewal reminders before expiry.</span></div>
            <div className="adm-warning"><CreditCard size={14}/><span><strong>{summary.pendingPayments}</strong> payment records are pending review. All financial actions remain local-only.</span></div>
          </div></article>
          <div className="adm-note"><ShieldCheck size={14} style={{verticalAlign:'-3px',marginRight:6}}/>This is a DEV-only operations cockpit. No live charges, refunds, or messages are made from this workspace.</div>
        </aside>
      </section>
    </> : null}
  </Shell>;
}

export function DevAdminBusinessesPage() {
  const query = useAdminQuery<{ businesses: Business[] }>(keys.businesses, `${ROOT}/businesses`);
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const filtered = useMemo(() => (query.data?.businesses || []).filter((b) =>
    (status === 'all' || b.businessStatus === status) &&
    `${b.businessName} ${b.email} ${b.package || ''}`.toLowerCase().includes(search.toLowerCase())), [query.data?.businesses, search, status]);
  const bulk = useMutation({
    mutationFn: (action: 'pause'|'activate'|'whatsapp') => devSandboxAdminRequest<{updated:number;queued:number;message:string}>(`${ROOT}/businesses/bulk`, { method:'POST', body:readJson({ids:selected,action}) }),
    onSuccess: async (result) => { setMessage(`${result.message} ${result.queued ? `Local preview records queued: ${result.queued}.` : ''}`); setError(''); setSelected([]); await Promise.all([qc.invalidateQueries({queryKey:keys.businesses}),qc.invalidateQueries({queryKey:keys.overview})]); },
    onError: (cause: Error) => setError(cause.message),
  });
  const toggle = (id:string) => setSelected((ids)=>ids.includes(id)?ids.filter((x)=>x!==id):[...ids,id]);
  const allSelected = filtered.length > 0 && filtered.every((b)=>selected.includes(b.id));
  return <Shell active="/admin/businesses" title="Businesses" description="Find a workspace, inspect account health, and apply careful local admin actions."
    tools={<span className="adm-mono">{query.data?.businesses.length ?? '—'} RECORDS</span>}>
    {query.isLoading ? <Loading/> : query.isError ? <ErrorBox message={query.error.message} retry={()=>void query.refetch()}/> : <>
      {error && <ErrorBox message={error} retry={()=>setError('')}/>}
      {message && <div className="adm-feedback" role="status">{message}</div>}
      <section className="adm-panel">
        <div className="adm-list-tools"><label className="adm-search"><Search size={14}/><input aria-label="Search businesses" placeholder="Search business or email" value={search} onChange={(e)=>setSearch(e.target.value)}/></label>
          <label style={{display:'flex',alignItems:'center',gap:7,color:'#718078',fontSize:10}}><Filter size={13}/><select className="adm-select" aria-label="Filter business status" value={status} onChange={(e)=>setStatus(e.target.value)}><option value="all">All statuses</option><option value="active">Active</option><option value="paused">Paused</option><option value="deleted">Deleted</option></select></label>
        </div>
        <div className="adm-toolbar"><div className="adm-mono">{selected.length ? `${selected.length} SELECTED` : `${filtered.length} SHOWN`}</div>
          <div className="adm-actions">{selected.length>0 && <><button className="adm-btn secondary small" disabled={bulk.isPending} onClick={()=>{setError('');bulk.mutate('pause')}}><Pause size={12}/>Pause</button><button className="adm-btn secondary small" disabled={bulk.isPending} onClick={()=>{setError('');bulk.mutate('activate')}}><Play size={12}/>Activate</button><button className="adm-btn secondary small" disabled={bulk.isPending} onClick={()=>{setError('');bulk.mutate('whatsapp')}}><MessageSquare size={12}/>Queue reminder</button></>}</div>
        </div>
        {filtered.length ? <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th><input className="adm-check" type="checkbox" aria-label="Select all visible businesses" checked={allSelected} onChange={()=>setSelected(allSelected?selected.filter(id=>!filtered.some(b=>b.id===id)):[...new Set([...selected,...filtered.map(b=>b.id)])])}/></th><th>Business</th><th>Health</th><th>Subscription</th><th>Amount</th><th>Renewal</th><th>Posts</th><th>Last post</th><th>Last login</th><th></th></tr></thead><tbody>{filtered.map((b)=><tr key={b.id} data-testid={`row-business-${b.id}`}><td><input className="adm-check" type="checkbox" aria-label={`Select ${b.businessName}`} checked={selected.includes(b.id)} onChange={()=>toggle(b.id)}/></td><td><div className="adm-rowname"><strong>{b.businessName}</strong><small>{b.email}</small></div></td><td><Status value={b.health} health={b.health}/></td><td><div className="adm-rowname"><strong>{formattedPackage(b)}</strong><small>{b.subscriptionStatus}</small></div></td><td>{money(b.amount)}</td><td>{date(b.renewsAt)}</td><td>{b.postsThisMonth}</td><td>{date(b.lastPostAt)}</td><td>{b.lastLoginAt ? date(b.lastLoginAt) : b.loginLabel}</td><td><Link className="adm-link" href={`/admin/businesses/${encodeURIComponent(b.id)}`}>Details <ChevronRight size={12}/></Link></td></tr>)}</tbody></table></div>
          : <Empty title={query.data?.businesses.length ? 'No matching businesses' : 'No businesses in this sandbox'} text={query.data?.businesses.length ? 'Try a different name or status filter.' : 'There are no business records to manage yet.'} icon={Search}/>}
        <div className="adm-note" style={{marginTop:14}}><CircleAlert size={13} style={{verticalAlign:'-3px',marginRight:6}}/>Queued reminders are local unsent previews only. No WhatsApp message is sent, and financial actions do not charge or refund.</div>
      </section>
    </>}
  </Shell>;
}

export function DevAdminBusinessDetailPage() {
  const params = useParams<{workspaceId:string}>();
  const id = params.workspaceId || '';
  const query = useAdminQuery<{businesses:Business[]}>(keys.businesses, `${ROOT}/businesses`);
  const timeline = useAdminQuery<{events:TimelineEvent[]}>(['dev-admin-v2','timeline',id], `${ROOT}/businesses/${encodeURIComponent(id)}/timeline`);
  const refresh = useRefreshBusinessQueries();
  const [note,setNote]=useState<string|null>(null); const [plan,setPlan]=useState<Plan>('gold'); const [billingType,setBillingType]=useState<Billing>('monthly');
  const [feedback,setFeedback]=useState(''); const [error,setError]=useState('');
  const business=query.data?.businesses.find((item)=>item.id===id);
  const action=useMutation({
    mutationFn:(body:{action:'pause'|'activate'|'delete'|'impersonate'|'change_package'|'note';plan?:Plan;billingType?:Billing;note?:string})=>devSandboxAdminRequest<{business:Business;redirect?:string;message?:string}>(`${ROOT}/businesses/${encodeURIComponent(id)}`,{method:'PATCH',body:readJson(body)}),
    onSuccess:async(result,vars)=>{setError('');setFeedback(result.message || (vars.action==='impersonate'?'Sandbox impersonation started.':'Changes saved in local sandbox.'));await refresh(id);if(result.redirect&&vars.action==='impersonate'){try{const target=new URL(result.redirect,window.location.origin);if(target.origin===window.location.origin){window.localStorage.setItem('acs-dev-workspace-id',id);window.localStorage.setItem('acs-dev-workspace-name',result.business.businessName);window.location.assign(`${target.pathname}${target.search}${target.hash}`);}else setFeedback('Backend returned a non-local redirect; navigation was blocked to keep this sandbox isolated.');}catch{setFeedback('Backend redirect was not a valid local path; navigation was blocked.');}}if(vars.action==='note')setNote(null);},
    onError:(cause:Error)=>setError(cause.message),
  });
  const submitNote=(e:FormEvent)=>{e.preventDefault();action.mutate({action:'note',note:note ?? business?.internalNote ?? ''});};
  const iconFor=(type:TimelineEvent['type'])=>type==='post'?FileText:type==='payment'?Wallet:type==='login'?UserRound:Settings2;
  return <Shell active="/admin/businesses" eyebrow="DEV ADMIN / BUSINESS RECORD" title={business?.businessName || 'Business detail'} description="Account facts, operational history, and sandbox-only controls."
    tools={<Link className="adm-btn secondary" href="/admin/businesses"><ArrowLeft size={13}/>All businesses</Link>}>
    {query.isLoading ? <Loading/> : query.isError ? <ErrorBox message={query.error.message} retry={()=>void query.refetch()}/> : business ? <>
      {error&&<ErrorBox message={error} retry={()=>setError('')}/>} {feedback&&<div className="adm-feedback" role="status">{feedback}</div>}
      <div className="adm-detail-grid">
        <div className="adm-stack">
          <section className="adm-panel"><div className="adm-panel-head"><div><h2>Workspace profile</h2><p>{business.email}</p></div><Status value={business.businessStatus}/></div>
            <div className="adm-facts">
              <div className="adm-fact"><span>Package</span><strong>{formattedPackage(business)}</strong></div><div className="adm-fact"><span>Subscription</span><strong>{business.subscriptionStatus}</strong></div><div className="adm-fact"><span>Amount</span><strong>{money(business.amount)}</strong></div>
              <div className="adm-fact"><span>Renews</span><strong>{date(business.renewsAt)}</strong></div><div className="adm-fact"><span>Last post</span><strong>{date(business.lastPostAt)}</strong></div><div className="adm-fact"><span>Last login</span><strong>{business.loginLabel || date(business.lastLoginAt)}</strong></div>
              <div className="adm-fact"><span>Posts this month</span><strong>{business.postsThisMonth}</strong></div><div className="adm-fact"><span>Account health</span><strong><Status value={business.health} health={business.health}/></strong></div><div className="adm-fact"><span>Workspace ID</span><strong className="adm-mono">{business.id}</strong></div>
            </div>
          </section>
          <section className="adm-panel"><div className="adm-panel-head"><div><h2>Account timeline</h2><p>Events returned by the local sandbox.</p></div><Clock3 size={16} color="#648a6d"/></div>
            {timeline.isLoading?<div className="adm-stack"><div className="adm-skeleton"/><div className="adm-skeleton"/></div>:timeline.isError?<ErrorBox message={timeline.error.message} retry={()=>void timeline.refetch()}/>:timeline.data?.events.length?<div className="adm-timeline">{timeline.data.events.map((event)=>{const Icon=iconFor(event.type);return <article className="adm-event" key={event.id}><span className="adm-event-icon"><Icon size={14}/></span><div><h3>{event.title}</h3><p>{event.detail}</p></div><time>{time(event.createdAt)}</time></article>})}</div>:<Empty title="No timeline events" text="This workspace has no recorded activity in the sandbox yet." icon={Activity}/>}
          </section>
        </div>
        <aside className="adm-stack">
          <section className="adm-panel"><div className="adm-panel-head"><div><h2>Workspace controls</h2><p>Actions apply only to this local DEV record.</p></div><SlidersHorizontal size={16} color="#648a6d"/></div>
            <div className="adm-stack">
              {business.businessStatus==='active'?<button className="adm-btn secondary" disabled={action.isPending} onClick={()=>action.mutate({action:'pause'})}><Pause size={13}/>Pause workspace</button>:<button className="adm-btn secondary" disabled={action.isPending} onClick={()=>action.mutate({action:'activate'})}><Play size={13}/>{business.businessStatus==='deleted'?'Restore business':'Activate workspace'}</button>}
              <button className="adm-btn secondary" disabled={action.isPending} onClick={()=>{const selectedPlan=(business.package||'gold').toLowerCase();setPlan((['silver','gold','platinum'] as string[]).includes(selectedPlan)?selectedPlan as Plan:'gold');setBillingType((['monthly','yearly','lifetime'] as string[]).includes((business.billingType||'monthly').toLowerCase())?(business.billingType||'monthly').toLowerCase() as Billing:'monthly');document.getElementById('adm-package-form')?.scrollIntoView({behavior:'smooth',block:'center'});}}><Layers3 size={13}/>Change package</button>
              <button className="adm-btn secondary" disabled={action.isPending} onClick={()=>action.mutate({action:'impersonate'})}><ExternalLink size={13}/>Open sandbox as owner</button>
              <button className="adm-btn danger" disabled={action.isPending||business.businessStatus==='deleted'} onClick={()=>{if(window.confirm(`Mark ${business.businessName} deleted in the local sandbox?`))action.mutate({action:'delete'});}}><Trash2 size={13}/>Delete sandbox record</button>
            </div>
            <div className="adm-note" style={{marginTop:13}}>Impersonation uses only the backend-provided sandbox redirect. No production account is accessible.</div>
          </section>
          <section className="adm-panel" id="adm-package-form"><div className="adm-panel-head"><div><h2>Package assignment</h2><p>Local record update only; no charge is created.</p></div></div>
            <div className="adm-form-grid"><div className="adm-field"><label htmlFor="adm-plan">Package</label><select id="adm-plan" value={plan} onChange={e=>setPlan(e.target.value as Plan)}><option value="silver">Silver</option><option value="gold">Gold</option><option value="platinum">Platinum</option></select></div><div className="adm-field"><label htmlFor="adm-billing">Billing period</label><select id="adm-billing" value={billingType} onChange={e=>setBillingType(e.target.value as Billing)}><option value="monthly">Monthly</option><option value="yearly">Yearly</option><option value="lifetime">Lifetime</option></select></div></div>
            <button className="adm-btn" style={{marginTop:12,width:'100%'}} disabled={action.isPending} onClick={()=>action.mutate({action:'change_package',plan,billingType})}>{action.isPending?'Saving…':'Save package'}</button>
          </section>
          <section className="adm-panel"><div className="adm-panel-head"><div><h2>Internal note</h2><p>Visible to DEV workspace administrators.</p></div><FileText size={15} color="#648a6d"/></div>
            <form onSubmit={submitNote}><div className="adm-field"><textarea aria-label="Internal note" value={note??business.internalNote} onChange={e=>setNote(e.target.value)} placeholder="No internal note saved."/></div><button className="adm-btn secondary" style={{marginTop:10,width:'100%'}} disabled={action.isPending}><Check size={13}/>Save note</button></form>
          </section>
        </aside>
      </div>
    </>:query.data&&!business?<Empty title="Workspace not found" text="This ID is not present in the local sandbox business list."/>:null}
  </Shell>;
}

export function DevAdminAutomationPage() {
  const query=useAdminQuery<Automation>(keys.automation,`${ROOT}/automation`); const qc=useQueryClient();
  const [toggles,setToggles]=useState<Automation['toggles']|null>(null); const [feedback,setFeedback]=useState(''); const [error,setError]=useState('');
  const current=toggles??query.data?.toggles;
  const save=useMutation({mutationFn:(body:Automation['toggles'])=>devSandboxAdminRequest<{toggles:Automation['toggles']}>(`${ROOT}/automation`,{method:'PUT',body:readJson(body)}),
    onSuccess:async(result)=>{setToggles(result.toggles);setFeedback('Reminder controls saved locally.');setError('');await qc.invalidateQueries({queryKey:keys.automation});},onError:(e:Error)=>setError(e.message)});
  const queue=useMutation({mutationFn:(body:{action:'all_expiring'|'renewal_reminder'|'selected'|'process_due';workspaceIds?:string[]})=>devSandboxAdminRequest<{queued:number;message:string}>(`${ROOT}/automation/queue`,{method:'POST',body:readJson(body)}),
    onSuccess:async(result)=>{setFeedback(`${result.message} ${result.queued} local unsent preview record${result.queued===1?'':'s'} queued.`);setError('');await qc.invalidateQueries({queryKey:keys.automation});},onError:(e:Error)=>setError(e.message)});
  const set=(key:keyof Automation['toggles'])=>{if(!current)return;setToggles({...current,[key]:!current[key]});};
  return <Shell active="/admin/automation" title="Reminder controls" description="Configure local retention rules and inspect message previews before they enter the unsent sandbox outbox."
    tools={<span className="adm-chip"><BellRing size={12}/>Preview queue only</span>}>
    {query.isLoading?<Loading/>:query.isError?<ErrorBox message={query.error.message} retry={()=>void query.refetch()}/>:current?<>
      {error&&<ErrorBox message={error} retry={()=>setError('')}/>} {feedback&&<div className="adm-feedback" role="status">{feedback}</div>}
      <div className="adm-detail-grid">
        <div className="adm-stack">
          <section className="adm-panel"><div className="adm-panel-head"><div><h2>Retention rules</h2><p>Toggle behavior for the local sandbox. Save applies the full set.</p></div><Settings2 size={16} color="#648a6d"/></div>
            <div className="adm-control-list">
              {([
                ['reminder7d','7-day renewal reminder','Preview a renewal prompt one week before expiry.'],
                ['reminder1d','1-day renewal reminder','Preview a final reminder one day before expiry.'],
                ['pauseOnExpiry','Pause on expiry','Locally pause workspace access after the subscription end date.'],
                ['paymentSuccess','Payment success notice','Preview a confirmation after a payment is marked successful.'],
              ] as const).map(([key,label,help])=><div className="adm-control" key={key}><div><strong>{label}</strong><small>{help}</small></div><button type="button" role="switch" aria-checked={current[key]} aria-label={label} className="adm-switch" onClick={()=>set(key)}/></div>)}
            </div>
            <div className="adm-savebar"><span className="adm-mono">SAVED SETTINGS ARE LOCAL ONLY</span><button className="adm-btn" disabled={save.isPending||!toggles} onClick={()=>toggles&&save.mutate(toggles)}>{save.isPending?'Saving…':'Save controls'} <ArrowRight size={13}/></button></div>
          </section>
          <section className="adm-panel"><div className="adm-panel-head"><div><h2>Queue a preview</h2><p>Creates unsent local outbox records only. No WhatsApp provider is contacted.</p></div><MessageSquare size={16} color="#648a6d"/></div>
            <div className="adm-warning"><CircleAlert size={14}/><span>Every queue action is an internal preview. Nothing is delivered to a customer.</span></div>
            <div className="adm-actions" style={{marginTop:14}}><button className="adm-btn secondary" disabled={queue.isPending} onClick={()=>queue.mutate({action:'all_expiring'})}><Clock3 size={13}/>All expiring</button><button className="adm-btn secondary" disabled={queue.isPending} onClick={()=>queue.mutate({action:'renewal_reminder'})}><BellRing size={13}/>Renewal reminder</button><button className="adm-btn" disabled={queue.isPending} onClick={()=>queue.mutate({action:'process_due'})}><Play size={13}/>Run enabled rules</button></div>
          </section>
        </div>
        <div className="adm-stack">
          <section className="adm-panel"><div className="adm-panel-head"><div><h2>Message previews</h2><p>Templates returned by the sandbox API.</p></div><Sparkles size={16} color="#648a6d"/></div>
            {query.data?.previews.length?query.data.previews.map((item)=><article className="adm-preview" key={item.id}><div className="adm-preview-top"><strong>{item.trigger}</strong><Status value={item.enabled?'enabled':'disabled'} health={item.enabled?'green':'yellow'}/></div><p>{item.message}</p>{item.scheduledFor&&<small className="adm-mono" style={{display:'block',marginTop:7}}>Scheduled · {time(item.scheduledFor)}</small>}</article>):<Empty title="No previews configured" text="There are no reminder templates available from the sandbox." icon={MessageSquare}/>}
          </section>
          <section className="adm-panel"><div className="adm-panel-head"><div><h2>Local outbox</h2><p>Preview records only; no outbound delivery.</p></div><Layers3 size={15} color="#648a6d"/></div>
            {query.data?.outbox.length?query.data.outbox.slice(0,8).map(item=><div className="adm-outbox" key={item.id}><div><p>{item.message}</p><small>{time(item.createdAt)}</small></div><Status value={item.status}/></div>):<Empty title="Outbox is clear" text="Queued local previews will appear here." icon={MessageSquare}/>}
          </section>
        </div>
      </div>
    </>:null}
  </Shell>;
}

export function DevAdminSettingsPage() {
  const query=useAdminQuery<{settings:Settings}>(keys.settings,`${ROOT}/settings`);const qc=useQueryClient();
  const [form,setForm]=useState<Settings|null>(null);const [feedback,setFeedback]=useState('');const [error,setError]=useState('');
  const settings=form??query.data?.settings;
  const save=useMutation({mutationFn:(payload:Pick<Settings,'systemWhatsappNumber'|'manualMomoNumber'|'airtelMomoNumber'|'packagePrices'>)=>devSandboxAdminRequest<{settings:Settings}>(`${ROOT}/settings`,{method:'PUT',body:readJson(payload)}),
    onSuccess:async(result)=>{setForm(result.settings);setFeedback('System settings saved to the local sandbox.');setError('');await qc.invalidateQueries({queryKey:keys.settings});},onError:(e:Error)=>setError(e.message)});
  const changeField=(key:'systemWhatsappNumber'|'manualMomoNumber'|'airtelMomoNumber',value:string)=>settings&&setForm({...settings,[key]:value});
  const changePrice=(plan:Plan,billing:Billing,value:string)=>settings&&setForm({...settings,packagePrices:{...settings.packagePrices,[plan]:{...settings.packagePrices[plan],[billing]:Number(value)}}});
  const submit=(event:FormEvent)=>{event.preventDefault();if(!settings)return;save.mutate({systemWhatsappNumber:settings.systemWhatsappNumber,manualMomoNumber:settings.manualMomoNumber,airtelMomoNumber:settings.airtelMomoNumber,packagePrices:settings.packagePrices});};
  return <Shell active="/admin/settings" title="System settings" description="Maintain local contact placeholders and package pricing. Financial provider state is explicitly test-only."
    tools={<span className="adm-chip"><LockKeyhole size={12}/>Local settings</span>}>
    {query.isLoading?<Loading/>:query.isError?<ErrorBox message={query.error.message} retry={()=>void query.refetch()}/>:settings?<>
      {error&&<ErrorBox message={error} retry={()=>setError('')}/>} {feedback&&<div className="adm-feedback" role="status">{feedback}</div>}
      <form onSubmit={submit} className="adm-detail-grid">
        <div className="adm-stack">
          <section className="adm-panel"><div className="adm-panel-head"><div><h2>Contact placeholders</h2><p>Saved values are used only inside the isolated local sandbox.</p></div><MessageSquare size={16} color="#648a6d"/></div>
            <div className="adm-form-grid">
              <div className="adm-field full"><label htmlFor="sys-wa">System WhatsApp number</label><input id="sys-wa" value={settings.systemWhatsappNumber} onChange={e=>changeField('systemWhatsappNumber',e.target.value)} placeholder="Local placeholder number"/></div>
              <div className="adm-field"><label htmlFor="manual-momo">Manual MoMo number</label><input id="manual-momo" value={settings.manualMomoNumber} onChange={e=>changeField('manualMomoNumber',e.target.value)} placeholder="Local payment placeholder"/></div>
              <div className="adm-field"><label htmlFor="airtel-momo">Airtel MoMo number</label><input id="airtel-momo" value={settings.airtelMomoNumber} onChange={e=>changeField('airtelMomoNumber',e.target.value)} placeholder="Local payment placeholder"/></div>
            </div>
            <div className="adm-note" style={{marginTop:14}}>Numbers are configuration placeholders. The admin does not send WhatsApp messages, initiate payments, or issue refunds.</div>
          </section>
          <section className="adm-panel"><div className="adm-panel-head"><div><h2>Package prices</h2><p>Currency is UGX. Changes update sandbox configuration only.</p></div><BadgeDollarSign size={16} color="#648a6d"/></div>
            <div style={{overflowX:'auto'}}><table className="adm-price-table"><thead><tr><th>Package</th><th>Monthly</th><th>Yearly</th><th>Lifetime</th></tr></thead><tbody>{(['silver','gold','platinum'] as Plan[]).map(plan=><tr key={plan}><td style={{fontWeight:750,textTransform:'capitalize'}}>{plan}</td>{(['monthly','yearly','lifetime'] as Billing[]).map(billing=><td key={billing}><input aria-label={`${plan} ${billing} price in UGX`} type="number" min="0" step="1" value={settings.packagePrices?.[plan]?.[billing]??0} onChange={e=>changePrice(plan,billing,e.target.value)}/></td>)}</tr>)}</tbody></table></div>
            <div className="adm-savebar"><span className="adm-mono">NO REAL CHARGE OR REFUND OCCURS</span><button className="adm-btn" disabled={save.isPending}>{save.isPending?'Saving…':'Save settings'} <Check size={13}/></button></div>
          </section>
        </div>
        <aside className="adm-stack">
          <section className="adm-panel"><div className="adm-panel-head"><div><h2>Payment provider</h2><p>Configured backend status; read-only.</p></div><CreditCard size={16} color="#648a6d"/></div>
            <div className="adm-facts" style={{gridTemplateColumns:'1fr'}}><div className="adm-fact"><span>Pesapal mode</span><strong>{settings.pesapalMode}</strong></div><div className="adm-fact"><span>Provider configured</span><strong><Status value={settings.pesapalConfigured?'configured':'not configured'} health={settings.pesapalConfigured?'green':'yellow'}/></strong></div></div>
            <div className="adm-warning" style={{marginTop:13}}><CircleAlert size={14}/><span>Payments remain test-only. This interface does not create a payment, charge a customer, or perform a refund. Provider keys must be stored as environment secrets, never in this local database.</span></div>
          </section>
          <section className="adm-panel"><div className="adm-panel-head"><div><h2>Environment boundary</h2><p>Admin V2 is isolated from production.</p></div><ShieldCheck size={16} color="#648a6d"/></div><div className="adm-note">All admin calls use the DEV sandbox request helper. These settings are not production credentials or live integration controls.</div></section>
        </aside>
      </form>
    </>:null}
  </Shell>;
}

export const DevAdminOverview = DevAdminOverviewPage;
export const DevAdminBusinesses = DevAdminBusinessesPage;
export const DevAdminBusinessDetail = DevAdminBusinessDetailPage;
export const DevAdminAutomation = DevAdminAutomationPage;
export const DevAdminSettings = DevAdminSettingsPage;
