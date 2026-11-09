import { useEffect, useMemo, useState, type FormEvent } from "react";
import { BadgeCheck, Banknote, CalendarDays, CircleDollarSign, Plus, UsersRound } from "lucide-react";
import { useAuthSession } from "@/lib/auth-session";
import { requireSupabase } from "@/lib/supabase";
import { useClientScope } from "@/features/phase2/Phase2Shell";
import "./orders-page.css";

type OrderStatus = "pending" | "paid" | "delivered";
type OrderMethod = "MoMo" | "Airtel" | "Cash";
type OrderRecord = {
  id: string;
  clientId?: string | null;
  buyerName: string;
  buyerPhone?: string;
  product: string;
  amount: number;
  method: OrderMethod;
  status: OrderStatus;
  createdAt: string;
  postApproved?: boolean;
  followUpSentAt?: string | null;
  syncStatus?: "pending" | "synced";
};

type RemoteOrdersQuery = {
  eq: (column: string, value: string) => {
    eq: (column: string, value: string) => RemoteOrdersQuery;
    order: (column: string, options?: { ascending?: boolean }) => PromiseLike<{ data: unknown[] | null; error: unknown }>;
  } & RemoteOrdersQuery;
  order: (column: string, options?: { ascending?: boolean }) => PromiseLike<{ data: unknown[] | null; error: unknown }>;
};
type RemoteOrdersTable = {
  select: (columns: string) => RemoteOrdersQuery;
  upsert: (row: Record<string, unknown>, options?: { onConflict?: string }) => PromiseLike<{ error: unknown }>;
};
type RemoteOrdersClient = { from: (table: string) => RemoteOrdersTable };

async function persistOrder(order: OrderRecord, userId: string): Promise<boolean> {
  try {
    const remote = requireSupabase() as unknown as RemoteOrdersClient;
    const { error } = await remote.from("orders").upsert({
      id: order.id,
      user_id: userId,
      client_id: order.clientId || null,
      buyer_name: order.buyerName,
      buyer_phone: order.buyerPhone || null,
      product: order.product,
      amount_ugx: order.amount,
      method: order.method,
      status: order.status,
      post_approved: Boolean(order.postApproved),
      follow_up_sent_at: order.followUpSentAt || null,
      created_at: order.createdAt,
      updated_at: new Date().toISOString(),
    }, { onConflict: "id" });
    return !error;
  } catch {
    return false;
  }
}

const statusLabels: Record<OrderStatus, string> = { pending: "Pending", paid: "Paid", delivered: "Delivered" };
const LOCAL_ORDERS_PREFIX = "acs:manual-orders:v1:";

function storageKey(userId?: string, clientId?: string) {
  return `${LOCAL_ORDERS_PREFIX}${userId || "dev-user-1"}:${clientId || "all"}`;
}

function readOrders(key: string): OrderRecord[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(key) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is OrderRecord =>
      Boolean(item && typeof item === "object" && "id" in item && "buyerName" in item && "product" in item),
    );
  } catch {
    return [];
  }
}

function normalizeRemoteOrder(value: unknown): OrderRecord | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const status = String(row.status || "pending").toLowerCase();
  const methodValue = String(row.method || row.payment_method || "Cash");
  const method: OrderMethod = methodValue.toLowerCase().includes("airtel") ? "Airtel" : methodValue.toLowerCase().includes("momo") ? "MoMo" : "Cash";
  if (!row.id || !(row.buyer_name || row.buyerName) || !(row.product || row.product_name)) return null;
  return {
    id: String(row.id),
    clientId: row.client_id ? String(row.client_id) : null,
    buyerName: String(row.buyer_name || row.buyerName),
    buyerPhone: String(row.buyer_phone || row.buyerPhone || ""),
    product: String(row.product || row.product_name),
    amount: Number(row.amount_ugx ?? row.amount ?? 0),
    method,
    status: status === "delivered" ? "delivered" : status === "paid" || status === "refunded" ? "paid" : "pending",
    createdAt: String(row.created_at || row.createdAt || row.date || new Date().toISOString()),
    postApproved: row.post_approved === true,
    followUpSentAt: row.follow_up_sent_at ? String(row.follow_up_sent_at) : null,
    syncStatus: "synced",
  };
}

function localTodayKey(date: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Kampala",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function formatUGX(amount: number) {
  return `${Math.max(0, amount).toLocaleString()} UGX`;
}

function createOrderId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `order-${Date.now()}`;
}

export function OrdersPage() {
  const session = useAuthSession();
  const scope = useClientScope();
  const userId = session.data?.user?.id;
  const clientId = scope.selectedClientId;
  const key = storageKey(userId, clientId);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [buyerName, setBuyerName] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");
  const [product, setProduct] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<OrderMethod>("MoMo");
  const [syncState, setSyncState] = useState<"checking" | "synced" | "local">("checking");

  useEffect(() => {
    setOrders(readOrders(key));
    if (!userId) {
      setSyncState("local");
      return;
    }
    let active = true;
    void (async () => {
      try {
        const remote = requireSupabase() as unknown as RemoteOrdersClient;
        let query = remote.from("orders").select("*").eq("user_id", userId);
        if (clientId) query = query.eq("client_id", clientId);
        const { data, error } = await query.order("created_at", { ascending: false });
        if (error || !active || !data) {
          if (active) setSyncState("local");
          return;
        }
        const cloudOrders = data.map(normalizeRemoteOrder).filter((order): order is OrderRecord => Boolean(order));
        const cloudIds = new Set(cloudOrders.map((order) => order.id));
        const merged = new Map<string, OrderRecord>(cloudOrders.map((order): [string, OrderRecord] => [
          order.id,
          { ...order, syncStatus: "synced" },
        ]));
        const pending = readOrders(key).filter((order) => !cloudIds.has(order.id));
        pending.forEach((order) => merged.set(order.id, { ...order, syncStatus: "pending" }));
        const next = [...merged.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        window.localStorage.setItem(key, JSON.stringify(next));
        setOrders(next);
        setSyncState(pending.length ? "local" : "synced");
        let allPendingUploaded = true;
        for (const order of pending) {
          const uploaded = await persistOrder(order, userId);
          if (!uploaded) allPendingUploaded = false;
          if (!active || !uploaded) continue;
          setOrders((current) => {
            const synced = current.map((item) => item.id === order.id ? { ...item, syncStatus: "synced" as const } : item);
            try { window.localStorage.setItem(key, JSON.stringify(synced)); } catch { /* Remote copy remains safe. */ }
            return synced;
          });
        }
        if (active && pending.length) setSyncState(allPendingUploaded ? "synced" : "local");
      } catch {
        if (active) setSyncState("local");
      }
    })();
    return () => { active = false; };
  }, [clientId, key, userId]);

  useEffect(() => {
    if (!userId) return;
    const syncPending = async () => {
      const pending = orders.filter((order) => order.syncStatus === "pending");
      if (!pending.length || !navigator.onLine) return;
      let allSynced = true;
      for (const order of pending) {
        if (!(await persistOrder(order, userId))) {
          allSynced = false;
          continue;
        }
        setOrders((current) => {
          const synced = current.map((item) => item.id === order.id ? { ...item, syncStatus: "synced" as const } : item);
          try { window.localStorage.setItem(key, JSON.stringify(synced)); } catch { /* Remote copy remains safe. */ }
          return synced;
        });
      }
      setSyncState(allSynced ? "synced" : "local");
    };
    window.addEventListener("online", syncPending);
    void syncPending();
    return () => window.removeEventListener("online", syncPending);
  }, [key, orders, userId]);

  const writeOrders = (next: OrderRecord[]) => {
    setOrders(next);
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
      window.dispatchEvent(new Event("acs:orders-updated"));
    } catch { /* Keep the current session usable if storage is full. */ }
  };

  const syncOrderIfAvailable = async (order: OrderRecord) => {
    if (!userId || !navigator.onLine) {
      setSyncState("local");
      return;
    }
    try {
      const saved = await persistOrder(order, userId);
      setSyncState(saved ? "synced" : "local");
      if (saved) {
        setOrders((current) => {
          const synced = current.map((item) => item.id === order.id ? { ...item, syncStatus: "synced" as const } : item);
          try { window.localStorage.setItem(key, JSON.stringify(synced)); } catch { /* Remote copy remains safe. */ }
          return synced;
        });
      }
    } catch {
      setSyncState("local");
    }
  };

  const today = localTodayKey(new Date());
  const todayOrders = useMemo(() => orders.filter((order) => localTodayKey(new Date(order.createdAt)) === today), [orders, today]);
  const todayLeads = todayOrders.filter((order) => order.status === "pending").length;
  const todayAmount = todayOrders.reduce((sum, order) => sum + order.amount, 0);

  const addOrder = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanBuyer = buyerName.trim();
    const cleanProduct = product.trim();
    const cleanAmount = Number(amount);
    if (!cleanBuyer || !cleanProduct || !Number.isFinite(cleanAmount) || cleanAmount <= 0) return;
    const order: OrderRecord = {
      id: createOrderId(),
      clientId: clientId || null,
      buyerName: cleanBuyer,
      buyerPhone: buyerPhone.trim(),
      product: cleanProduct,
      amount: Math.round(cleanAmount),
      method,
      status: "pending",
      createdAt: new Date().toISOString(),
      postApproved: false,
      syncStatus: "pending",
    };
    const next = [order, ...orders];
    writeOrders(next);
    void syncOrderIfAvailable(order);
    setBuyerName("");
    setBuyerPhone("");
    setProduct("");
    setAmount("");
    setMethod("MoMo");
    setFormOpen(false);
  };

  const updateStatus = (order: OrderRecord, status: OrderStatus) => {
    const updated = { ...order, status };
    writeOrders(orders.map((item) => item.id === order.id ? updated : item));
    void syncOrderIfAvailable(updated);
  };

  const togglePostApproval = (order: OrderRecord) => {
    const updated = { ...order, postApproved: !order.postApproved };
    writeOrders(orders.map((item) => item.id === order.id ? updated : item));
    void syncOrderIfAvailable(updated);
  };

  const sendFollowUp = (order: OrderRecord) => {
    const phone = (order.buyerPhone || "").replace(/[^\d]/g, "");
    if (!phone) return;
    const message = `Hi ${order.buyerName}, checking in about ${order.product}. Would you like to complete your order?`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
    const updated = { ...order, followUpSentAt: new Date().toISOString() };
    writeOrders(orders.map((item) => item.id === order.id ? updated : item));
    void syncOrderIfAvailable(updated);
  };

  const formatOrderDate = (date: string) => new Intl.DateTimeFormat("en-UG", {
    timeZone: "Africa/Kampala", dateStyle: "medium",
  }).format(new Date(date));

  return <section className="orders-page">
    <div className="page-heading">
      <div><span className="billing-kicker">SALES TRACKING</span><h1>Orders</h1><p>Record and track orders for this workspace.</p></div>
      <button type="button" className="btn btn-primary" onClick={() => setFormOpen((open) => !open)}><Plus size={15} /> Add Manual Order</button>
    </div>

    <div className="p2-kpi-grid orders-kpis" aria-label="Today's order totals">
      <article className="p2-kpi"><span className="p2-kpi-icon"><UsersRound size={16} /></span><span className="p2-kpi-label">Today Leads</span><strong>{todayLeads}</strong><small>Pending orders created today</small></article>
      <article className="p2-kpi"><span className="p2-kpi-icon"><BadgeCheck size={16} /></span><span className="p2-kpi-label">Today Orders</span><strong>{todayOrders.length}</strong><small>Manual orders recorded today</small></article>
      <article className="p2-kpi"><span className="p2-kpi-icon"><CircleDollarSign size={16} /></span><span className="p2-kpi-label">Today UGX</span><strong>{formatUGX(todayAmount)}</strong><small>Total value recorded today</small></article>
    </div>

    {formOpen && <form className="settings-card order-form" onSubmit={addOrder}>
      <div className="panel-head"><h2>Add a manual order</h2><Banknote size={17} /></div>
      <div className="order-form-grid">
        <label className="setting-field">Buyer name<input className="field" value={buyerName} onChange={(event) => setBuyerName(event.target.value)} maxLength={120} required /></label>
        <label className="setting-field">Buyer phone for WhatsApp<input className="field" type="tel" value={buyerPhone} onChange={(event) => setBuyerPhone(event.target.value)} maxLength={32} placeholder="2567…" /></label>
        <label className="setting-field">Product<input className="field" value={product} onChange={(event) => setProduct(event.target.value)} maxLength={160} required /></label>
        <label className="setting-field">Amount (UGX)<input className="field" type="number" inputMode="numeric" min="1" step="1" value={amount} onChange={(event) => setAmount(event.target.value)} required /></label>
        <label className="setting-field">Method<select className="field" value={method} onChange={(event) => setMethod(event.target.value as OrderMethod)}><option>MoMo</option><option>Airtel</option><option>Cash</option></select></label>
      </div>
      <div className="order-form-actions"><button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)}>Cancel</button><button type="submit" className="btn btn-primary">Save Order</button></div>
    </form>}

    <section className="settings-card orders-table-card">
      <div className="panel-head"><div><h2>Orders</h2><p className="setting-help" role="status">{syncState === "synced" ? "Synced to Supabase ✓" : "Offline - Will sync when connected."}</p></div><CalendarDays size={17} /></div>
      {orders.length === 0 ? <div className="orders-empty"><Banknote size={22} /><strong>No orders yet</strong><span>Add a manual order to start tracking sales.</span></div> : <>
        <div className="orders-table-scroll">
          <table className="orders-table">
            <thead><tr><th>Buyer Name</th><th>Product</th><th>Amount UGX</th><th>Method</th><th>Status</th><th>Date</th><th>Actions</th></tr></thead>
            <tbody>{orders.map((order) => <tr key={order.id}>
              <td>{order.buyerName}</td><td>{order.product}</td><td>{formatUGX(order.amount)}</td><td>{order.method}</td>
              <td><span className={`order-status order-status-${order.status}`}>{statusLabels[order.status]}</span></td>
               <td>{formatOrderDate(order.createdAt)}</td>
              <td className="order-row-actions">
                 <button type="button" className={order.postApproved ? "btn btn-secondary" : "btn btn-quiet"} aria-pressed={Boolean(order.postApproved)} onClick={() => togglePostApproval(order)}>{order.postApproved ? "Post Approved ✓" : "Approve Post"}</button>
                {order.status === "pending" && <button type="button" className="btn btn-secondary" onClick={() => updateStatus(order, "paid")}>Mark Paid</button>}
                {order.status !== "delivered" && <button type="button" className="btn btn-quiet" onClick={() => updateStatus(order, "delivered")}>Mark Delivered</button>}
                {order.buyerPhone && <button type="button" className="btn btn-quiet" onClick={() => sendFollowUp(order)}>{order.followUpSentAt ? "Follow-up Sent ✓" : "Send Follow-up"}</button>}
              </td>
            </tr>)}</tbody>
          </table>
        </div>
        <div className="orders-mobile-list">{orders.map((order) => <article className="order-mobile-card" key={order.id}>
          <div><strong>{order.product}</strong><span className={`order-status order-status-${order.status}`}>{statusLabels[order.status]}</span></div>
          <p>{order.buyerName} · {formatUGX(order.amount)}</p><small>{order.method} · {formatOrderDate(order.createdAt)}</small>
          <div className="order-row-actions"><button type="button" className={order.postApproved ? "btn btn-secondary" : "btn btn-quiet"} aria-pressed={Boolean(order.postApproved)} onClick={() => togglePostApproval(order)}>{order.postApproved ? "Post Approved ✓" : "Approve Post"}</button>{order.status === "pending" && <button type="button" className="btn btn-secondary" onClick={() => updateStatus(order, "paid")}>Mark Paid</button>}{order.status !== "delivered" && <button type="button" className="btn btn-quiet" onClick={() => updateStatus(order, "delivered")}>Mark Delivered</button>}{order.buyerPhone && <button type="button" className="btn btn-quiet" onClick={() => sendFollowUp(order)}>{order.followUpSentAt ? "Follow-up Sent ✓" : "Send Follow-up"}</button>}</div>
        </article>)}</div>
      </>}
    </section>
  </section>;
}
