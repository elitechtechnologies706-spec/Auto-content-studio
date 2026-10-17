import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDownToLine, BadgeCheck, Check, Copy, CreditCard, Gift, RefreshCw } from "lucide-react";
import { Link } from "wouter";
import {
  getGetBillingSummaryQueryKey,
  getGetReferralSummaryQueryKey,
  getListBillingHistoryQueryKey,
  useCreateDemoCheckout,
  useGetBillingSummary,
  useGetReferralSummary,
  useListBillingHistory,
} from "@workspace/api-client-react";

const request = { credentials: "include" as RequestCredentials };
type Plan = "STARTER" | "GROWTH" | "PRO";
const planNames: Record<Plan, string> = { STARTER: "Basic", GROWTH: "Gold", PRO: "Platinum" };

function money(cents: number, currency = "USD") {
  return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(cents / 100);
}

function receiptErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  return "The PDF receipt could not be downloaded.";
}

export function BillingPage() {
  const client = useQueryClient();
  const summary = useGetBillingSummary({ request, query: { queryKey: getGetBillingSummaryQueryKey(), retry: false, refetchOnMount: "always" } });
  const history = useListBillingHistory({ request, query: { queryKey: getListBillingHistoryQueryKey(), retry: false, refetchOnMount: "always" } });
  const referral = useGetReferralSummary({ request, query: { queryKey: getGetReferralSummaryQueryKey(), retry: false, refetchOnMount: "always" } });
  const checkout = useCreateDemoCheckout({
    request,
    mutation: {
      onSuccess: () => {
        void client.invalidateQueries({ queryKey: getGetBillingSummaryQueryKey() });
        void client.invalidateQueries({ queryKey: getListBillingHistoryQueryKey() });
        void client.invalidateQueries({ queryKey: getGetReferralSummaryQueryKey() });
      },
    },
  });
  const [notice, setNotice] = useState("");
  const [receiptBusy, setReceiptBusy] = useState<string | null>(null);
  const isLifetime = summary.data?.subscription.lifetimeAccess === true;
  const isDemoMode = summary.data?.demoMode ?? true;
  const referralLink = referral.data?.code
    ? `${window.location.origin}/signup?ref=${encodeURIComponent(referral.data.code)}`
    : "";

  const downloadReceipt = async (paymentId: string) => {
    setReceiptBusy(paymentId);
    setNotice("");
    try {
      const response = await fetch(`/api/billing/history/${paymentId}/receipt`, { credentials: "include" });
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error || "The PDF receipt could not be downloaded.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `acs-receipt-${paymentId}.pdf`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      setNotice(receiptErrorMessage(error));
    } finally {
      setReceiptBusy(null);
    }
  };

  const copyReferralLink = async () => {
    if (!referralLink) return;
    try {
      await navigator.clipboard.writeText(referralLink);
      setNotice("Referral link copied.");
    } catch {
      setNotice("Copy is unavailable in this browser. Select and copy the referral link below.");
    }
  };

  return <main className="billing-page">
    <header className="billing-heading">
      <div><span className="billing-kicker">ACCOUNT</span><h1>Subscription & referrals</h1><p>Checkout is simulated here. No money is charged.</p></div>
      <Link href="/settings" className="billing-back">Back to settings</Link>
    </header>
    {notice && <div className="billing-notice" role="status">{notice}</div>}
    {(summary.isError || history.isError || referral.isError) && <div className="billing-error" role="alert">
      Billing tables are not ready in Supabase yet. Apply <code>lib/db/migrations/20261017_demo_billing_referrals.sql</code> manually, then refresh this page.
      <button type="button" onClick={() => { void summary.refetch(); void history.refetch(); void referral.refetch(); }}><RefreshCw size={14} /> Retry</button>
    </div>}

    <section className="billing-current">
      <div className="billing-current-icon"><CreditCard size={20} /></div>
      <div><span className="billing-kicker">CURRENT ACCESS</span>
        <h2>{isLifetime ? "Lifetime Member" : summary.data?.subscription.plan ? `${planNames[summary.data.subscription.plan as Plan]} plan` : "Free demo"}</h2>
        <p>{isLifetime ? "Unlimited access. No checkout or expiry." : summary.data?.subscription.paidUntil ? `Access until ${new Date(summary.data.subscription.paidUntil).toLocaleDateString()}` : "One demo post within the first seven days."}</p>
      </div>
      <span className={`billing-status ${isLifetime ? "is-lifetime" : ""}`}><BadgeCheck size={14} />{isLifetime ? "Lifetime" : summary.data?.subscription.status?.replaceAll("_", " ") ?? "Loading"}</span>
    </section>

    {!isLifetime && <section className="billing-section">
      <div className="billing-section-head"><div><span className="billing-kicker">CHOOSE A PLAN</span><h2>30 days · Demo Mode</h2></div><span className="billing-demo-tag">NO REAL CHARGE</span></div>
      <div className="billing-plan-grid">
        {(summary.data?.plans ?? [
          { plan: "STARTER" as const, name: "Basic", amountUsdCents: 2500, monthlyPostLimit: 15, unlimited: false },
          { plan: "GROWTH" as const, name: "Gold", amountUsdCents: 4900, monthlyPostLimit: 30, unlimited: false },
          { plan: "PRO" as const, name: "Platinum", amountUsdCents: 8900, monthlyPostLimit: 30, unlimited: true },
        ]).map((plan) => <article className={`billing-plan ${plan.plan === "GROWTH" ? "is-featured" : ""}`} key={plan.plan}>
          <span className="billing-kicker">{plan.name}</span><strong className="billing-price">{money(plan.amountUsdCents)}<small>/30 days</small></strong>
          <p>{plan.unlimited ? "Unlimited posts" : `${plan.monthlyPostLimit} posts per month`}</p>
          <button type="button" disabled={checkout.isPending || summary.isLoading || history.isError || referral.isError} onClick={() => {
            setNotice("");
            checkout.mutate({ data: { plan: plan.plan as Plan } });
          }}>{checkout.isPending && checkout.variables?.data.plan === plan.plan ? "Processing demo…" : `Continue with ${plan.name}`}</button>
        </article>)}
      </div>
      {checkout.isError && <div className="billing-error" role="alert">{receiptErrorMessage(checkout.error)}</div>}
      {checkout.data?.demoMode && <p className="billing-success"><Check size={15} />Demo checkout recorded. No real payment was collected.</p>}
    </section>}

    <section className="billing-section billing-referral">
      <div className="billing-section-head"><div><span className="billing-kicker">INVITE A BUSINESS</span><h2>Give 7 days, earn 1 Platinum month</h2></div><Gift size={18} /></div>
      <p>Share your unique signup link. When a new business completes a demo-mode checkout, your account receives one month of Platinum access.</p>
      {referralLink && <div className="billing-referral-link"><input readOnly value={referralLink} aria-label="Your referral link" /><button type="button" onClick={() => void copyReferralLink()}><Copy size={14} /> Copy</button></div>}
      <div className="billing-referral-counts"><span><strong>{referral.data?.totalReferrals ?? "—"}</strong> invited</span><span><strong>{referral.data?.rewardedReferrals ?? "—"}</strong> rewarded</span><span><strong>{referral.data?.pendingReferrals ?? "—"}</strong> pending</span></div>
    </section>

    <section className="billing-section">
      <div className="billing-section-head"><div><span className="billing-kicker">PAYMENT HISTORY</span><h2>Receipts</h2></div></div>
      {history.isLoading ? <p className="billing-muted">Loading payment history…</p> : history.data?.payments.length ? <div className="billing-history">
        {history.data.payments.map((payment) => <article className="billing-payment" key={payment.id}>
          <div><strong>{planNames[payment.plan as Plan]} · {money(payment.amountUsdCents, payment.currency)}</strong><small>{new Date(payment.createdAt).toLocaleString()} · {payment.paymentMethod.replaceAll("_", " ")}</small></div>
          <div className="billing-payment-actions"><span>{payment.status.replaceAll("_", " ")}</span><button type="button" onClick={() => void downloadReceipt(payment.id)} disabled={receiptBusy === payment.id}><ArrowDownToLine size={14} />{receiptBusy === payment.id ? "Preparing…" : "PDF receipt"}</button></div>
        </article>)}
      </div> : <p className="billing-muted">No checkout history yet.</p>}
      {isDemoMode && <p className="billing-footnote">Demo receipts are clearly marked as simulated; they are not proof of money received.</p>}
    </section>
  </main>;
}
