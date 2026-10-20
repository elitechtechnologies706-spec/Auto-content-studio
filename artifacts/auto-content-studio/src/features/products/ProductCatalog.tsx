import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListProductsQueryKey,
  getListClientsQueryKey,
  useArchiveProduct,
  useCreateProduct,
  useListClients,
  useListProducts,
  useUpdateProduct,
  type ProductItem,
  type ProductInput,
} from "@workspace/api-client-react";
import { Check, Package, Pencil, RotateCcw, X } from "lucide-react";

const request = { credentials: "include" as RequestCredentials };
const emptyForm = { name: "", description: "", price: "", stockQuantity: "", currency: "UGX", clientId: "" };

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return "The product catalog could not be updated. Please try again.";
}

export function ProductCatalog() {
  const queryClient = useQueryClient();
  const products = useListProducts({
    query: { queryKey: getListProductsQueryKey(), retry: false },
    request,
  });
  const clients = useListClients({
    query: { queryKey: getListClientsQueryKey(), retry: false },
    request,
  });
  const createProduct = useCreateProduct({ request });
  const updateProduct = useUpdateProduct({ request });
  const archiveProduct = useArchiveProduct({ request });
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState<ProductItem | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const resetForm = () => {
    setForm(emptyForm);
    setEditing(null);
    setError("");
  };

  const refreshProducts = () => {
    void queryClient.invalidateQueries({ queryKey: getListProductsQueryKey() });
  };

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    const input: ProductInput = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      price: form.price.trim() || null,
      stockQuantity: form.stockQuantity.trim() ? Number(form.stockQuantity) : null,
      currency: form.price.trim() ? form.currency.trim().toUpperCase() || "UGX" : null,
      clientId: form.clientId || null,
    };

    const onSuccess = () => {
      refreshProducts();
      setMessage(editing ? "Product details updated." : "Product saved for future content.");
      resetForm();
    };
    const onError = (reason: unknown) => setError(getErrorMessage(reason));

    if (editing) {
      updateProduct.mutate(
        { productId: editing.id, data: input },
        { onSuccess, onError },
      );
    } else {
      createProduct.mutate({ data: input }, { onSuccess, onError });
    }
  };

  const edit = (product: ProductItem) => {
    setEditing(product);
    setForm({
      name: product.name,
      description: product.description || "",
      price: product.price || "",
      stockQuantity: product.stockQuantity == null ? "" : String(product.stockQuantity),
      currency: product.currency || "UGX",
      clientId: product.clientId || "",
    });
    setMessage("");
    setError("");
  };

  const setActive = (product: ProductItem, isActive: boolean) => {
    setError("");
    setMessage("");
    updateProduct.mutate(
      { productId: product.id, data: { isActive } },
      {
        onSuccess: () => {
          refreshProducts();
          setMessage(isActive ? `${product.name} restored.` : `${product.name} archived.`);
        },
        onError: (reason) => setError(getErrorMessage(reason)),
      },
    );
  };

  const archive = (product: ProductItem) => {
    if (!window.confirm(`Archive ${product.name}? It will no longer be used for new content.`)) return;
    archiveProduct.mutate(
      { productId: product.id },
      {
        onSuccess: () => {
          refreshProducts();
          setMessage(`${product.name} archived.`);
          if (editing?.id === product.id) resetForm();
        },
        onError: (reason) => setError(getErrorMessage(reason)),
      },
    );
  };

  const busy = createProduct.isPending || updateProduct.isPending || archiveProduct.isPending;

  return (
    <section className="settings-card" style={{ marginTop: 18 }} aria-labelledby="product-catalog-heading">
      <div className="panel-head">
        <div>
          <h2 id="product-catalog-heading">Products and verified prices</h2>
          <p className="subcopy" style={{ margin: "6px 0 0" }}>
            Saved product details can guide sales captions. Leave price blank if it varies; captions will not make one up.
          </p>
        </div>
      </div>

      {message && <div className="save-message" role="status">{message}</div>}
      {error && <div className="form-error" role="alert">{error}</div>}

      <form onSubmit={save} style={{ display: "grid", gap: 10, marginTop: 14 }}>
        <div className="setting-field">
          <label htmlFor="product-client">Business workspace</label>
          <select
            id="product-client"
            className="input"
            value={form.clientId}
            onChange={(event) => setForm((current) => ({ ...current, clientId: event.target.value }))}
            data-testid="select-product-client"
          >
            <option value="">Main business profile</option>
            {(clients.data || []).map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
          </select>
          <span className="setting-help">Product facts are only used for posts in this business workspace.</span>
        </div>
        <div className="setting-field">
          <label htmlFor="product-name">Product or service name</label>
          <input
            id="product-name"
            className="input"
            maxLength={120}
            required
            value={form.name}
            onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            placeholder="e.g. Custom T-shirt printing"
            data-testid="input-product-name"
          />
        </div>
        <div className="setting-field">
          <label htmlFor="product-description">Description</label>
          <textarea
            id="product-description"
            className="input"
            rows={3}
            maxLength={1000}
            value={form.description}
            onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
            placeholder="Add only confirmed product details or benefits."
            data-testid="input-product-description"
          />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(90px, 1fr)", gap: 10 }}>
          <div className="setting-field">
            <label htmlFor="product-price">Price (optional)</label>
            <input
              id="product-price"
              className="input"
              inputMode="decimal"
              pattern="[0-9]+(\.[0-9]{1,2})?"
              value={form.price}
              onChange={(event) => setForm((current) => ({ ...current, price: event.target.value }))}
              placeholder="Leave blank if variable"
              data-testid="input-product-price"
            />
          </div>
          <div className="setting-field">
            <label htmlFor="product-currency">Currency</label>
            <input
              id="product-currency"
              className="input"
              minLength={3}
              maxLength={8}
              value={form.currency}
              disabled={!form.price.trim()}
              onChange={(event) => setForm((current) => ({ ...current, currency: event.target.value }))}
              data-testid="input-product-currency"
            />
          </div>
        </div>
        <div className="setting-field">
          <label htmlFor="product-stock">Stock quantity (optional)</label>
          <input
            id="product-stock"
            className="input"
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            value={form.stockQuantity}
            onChange={(event) => setForm((current) => ({ ...current, stockQuantity: event.target.value }))}
            placeholder="Blank means not tracked"
            data-testid="input-product-stock"
          />
          <span className="setting-help">Enter a count you have confirmed. Zero marks the item out of stock; we never make up scarcity.</span>
        </div>
        <div className="settings-actions">
          <button className="btn btn-primary" type="submit" disabled={busy || !form.name.trim()} data-testid="button-save-product">
            {busy ? "Saving…" : editing ? "Save product" : "Add product"} <Check size={14} />
          </button>
          {editing && <button className="btn btn-quiet" type="button" onClick={resetForm} disabled={busy}>
            Cancel <X size={14} />
          </button>}
        </div>
      </form>

      <div style={{ display: "grid", gap: 9, marginTop: 16 }}>
        {products.isLoading && <p className="setting-help" role="status">Loading saved products…</p>}
        {products.isError && (
          <div className="error-state" role="alert">
            <span>{getErrorMessage(products.error)}</span>
            <button type="button" onClick={() => products.refetch()}>Retry</button>
          </div>
        )}
        {products.data?.length === 0 && <p className="setting-help">No saved products yet. Add confirmed details to keep future captions specific.</p>}
        {products.data?.map((product) => (
          <article className="identity-card" key={product.id} style={{ display: "grid", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <strong>{product.name}</strong>
                <span className="setting-help" style={{ display: "block", marginTop: 2 }}>
                  {clients.data?.find((client) => client.id === product.clientId)?.name || "Main business profile"}
                </span>
                <p className="setting-help" style={{ margin: "4px 0" }}>{product.description || "No description saved."}</p>
                <span className="setting-help" style={{ margin: 0 }}>
                  {product.price ? `${product.currency || "Price"} ${product.price}` : "No price saved"}
                  {" · "}
                  {product.stockQuantity == null ? "Stock not tracked" : product.stockQuantity === 0 ? "Out of stock" : `${product.stockQuantity} in stock`}
                  {!product.isActive && " · Archived"}
                </span>
              </div>
              <Package size={17} aria-hidden="true" />
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="btn btn-secondary" onClick={() => edit(product)} disabled={busy}>
                <Pencil size={13} /> Edit
              </button>
              {product.isActive ? (
                <button type="button" className="btn btn-quiet" onClick={() => archive(product)} disabled={busy}>
                  Archive
                </button>
              ) : (
                <button type="button" className="btn btn-quiet" onClick={() => setActive(product, true)} disabled={busy}>
                  <RotateCcw size={13} /> Restore
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
