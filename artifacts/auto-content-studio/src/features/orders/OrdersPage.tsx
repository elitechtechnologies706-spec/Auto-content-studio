import { useEffect, useMemo, useState, type FormEvent } from "react";
import { BadgeCheck, Banknote, CalendarDays, CircleDollarSign, Plus, UsersRound } from "lucide-react";
import { useAuthSession } from "@/lib/auth-session";
import { requireSupabase } from "@/lib/supabase";
import "./orders-page.css";

type OrderStatus = "pending" | "paid" | "delivered";
type OrderMethod = "MoMo" | "Airtel" | "Cash";
type OrderRecord = {
  id: string;
  buyerName: string;
  product: string;
  amount: number;
  method: OrderMethod;
  status: OrderStatus;
  createdAt: string;
  postApproved?: boolean;
};

type RemoteOrdersQuery = {
  eq: (column: string, value: string) => {
    order: (column: string, options?: { ascending?: boolean }) => PromiseLike<{ data: unknown[] | null; error: unknown }>;
  };
};
type RemoteOrdersTable = {
  select: (columns: string) => RemoteOrdersQuery;
  upsert: (row: Record<string, unknown>, options?: { onConflict?: string }) => PromiseLike<{ error: unknown }>;
};
type RemoteOrdersClient = { from: (table: string) => RemoteOrdersTable };

const statusLabels: Record<OrderStatus, string> = { pending: "Pending", paid: "Paid", delivered: "Delivered" };
const LOCAL_ORDERS_PREFIX = "acs:manual-orders:v1:";

function storageKey(userId?: string) {
  return `${LOCAL_ORDERS_PREFIX}${userId || "dev-user-1"}`;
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
    buyerName: String(row.buyer_name || row.buyerName),
    product: String(row.product || row.product_name),
    amount: Number(row.amount_ugx ?? row.amount ?? 0),
    method,
    status: status === "delivered" ? "delivered" : status === "paid" || status === "refunded" ? "paid" : "pending",
    createdAt: String(row.created_at || row.createdAt || row.date || new Date().toISOString()),
    postApproved: row.post_approved === true,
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
  const userId = session.data?.user?.id;
  const key = storageKey(userId);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [formOpen, setFormOpen] = useState(false);
  const [buyerName, setBuyerName] = useState("");
  const [product, setProduct] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<OrderMethod>("MoMo");
  const [syncState, setSyncState] = useState<"checking" | "synced" | "local">("checking");

  useEffect(() => {
    setOrders(readOrders(key));
    if (import.meta.env.DEV || !userId) {
      setSyncState("local");
      return;
    }
    let active = true;
    void (async () => {
      try {
        const remote = requireSupabase() as unknown as RemoteOrdersClient;
        const { data, error } = await remote.from("orders").select("*").eq("user_id", userId).order("created_at", { ascending: false });
        if (error || !active || !data) {
          if (active) setSyncState("local");
          return;
        }
        const cloudOrders = data.map(normalizeRemoteOrder).filter((order): order is OrderRecord => Boolean(order));
        const merged = new Map(readOrders(key).map((order) => [order.id, order]));
        cloudOrders.forEach((order) => merged.set(order.id, order));
        const next = [...merged.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        window.localStorage.setItem(key, JSON.stringify(next));
        setOrders(next);
        setSyncState("synced");
      } catch {
        if (active) setSyncState("local");
      }
    })();
    return () => { active = false; };
  }, [key, userId]);

  const writeOrders = (next: OrderRecord[]) => {
    setOrders(next);
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
      window.dispatchEvent(new Event("acs:orders-updated"));
    } catch { /* Keep the current session usable if storage is full. */ }
  };

  const syncOrderIfAvailable = async (order: OrderRecord) => {
    if (import.meta.env.DEV || !userId) return;
    try {
      const remote = requireSupabase() as unknown as RemoteOrdersClient;
      const { error } = await remote.from("orders").upsert({
        id: order.id,
        user_id: userId,
        buyer_name: order.buyerName,
        product: order.product,
        amount_ugx: order.amount,
        method: order.method,
        status: order.status,
        created_at: order.createdAt,
      }, { onConflict: "id" });
      setSyncState(error ? "local" : "synced");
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
      buyerName: cleanBuyer,
      product: cleanProduct,
      amount: Math.round(cleanAmount),
      method,
      status: "pending",
      createdAt: new Date().toISOString(),
      postApproved: false,
    };
    const next = [order, ...orders];
    writeOrders(next);
    void syncOrderIfAvailable(order);
    setBuyerName("");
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
        <label className="setting-field">Product<input className="field" value={product} onChange={(event) => setProduct(event.target.value)} maxLength={160} required /></label>
        <label className="setting-field">Amount (UGX)<input className="field" type="number" inputMode="numeric" min="1" step="1" value={amount} onChange={(event) => setAmount(event.target.value)} required /></label>
        <label className="setting-field">Method<select className="field" value={method} onChange={(event) => setMethod(event.target.value as OrderMethod)}><option>MoMo</option><option>Airtel</option><option>Cash</option></select></label>
      </div>
      <div className="order-form-actions"><button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)}>Cancel</button><button type="submit" className="btn btn-primary">Save Order</button></div>
    </form>}

    <section className="settings-card orders-table-card">
      <div className="panel-head"><div><h2>Orders</h2><p className="setting-help">{syncState === "synced" ? "Saved on this device and synced to your account." : "Saved on this device. Cloud sync is used when a signed-in Supabase orders table is available."}</p></div><CalendarDays size={17} /></div>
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
              </td>
            </tr>)}</tbody>
          </table>
        </div>
        <div className="orders-mobile-list">{orders.map((order) => <article className="order-mobile-card" key={order.id}>
          <div><strong>{order.product}</strong><span className={`order-status order-status-${order.status}`}>{statusLabels[order.status]}</span></div>
          <p>{order.buyerName} · {formatUGX(order.amount)}</p><small>{order.method} · {formatOrderDate(order.createdAt)}</small>
          <div className="order-row-actions"><button type="button" className={order.postApproved ? "btn btn-secondary" : "btn btn-quiet"} aria-pressed={Boolean(order.postApproved)} onClick={() => togglePostApproval(order)}>{order.postApproved ? "Post Approved ✓" : "Approve Post"}</button>{order.status === "pending" && <button type="button" className="btn btn-secondary" onClick={() => updateStatus(order, "paid")}>Mark Paid</button>}{order.status !== "delivered" && <button type="button" className="btn btn-quiet" onClick={() => updateStatus(order, "delivered")}>Mark Delivered</button>}</div>
        </article>)}</div>
      </>}
    </section>
  </section>;
}
