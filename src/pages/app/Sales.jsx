import { useState } from "react";
import { Link, useBlocker } from "react-router-dom";
import {
  ArrowRight,
  CircleDollarSign,
  Search,
  ShoppingCart,
  Trash2,
  Plus,
  FileText,
  TrendingUp,
  CalendarClock,
} from "lucide-react";
import { PageHeading, StatCard } from "../../components/AppShell";
import {
  Layout,
  SectionHeading,
  Table,
  money,
  InvoiceStatus,
} from "../../components/app/PageLayout";
import { Dialog, DialogHeading } from "../../components/app/Dialog";
import { shouldConfirmDiscard } from "../../services/preferences";
import { accessToken } from "../../services/api";
import { useOperation } from "../../hooks/useOperation";
import { useCurrentUser } from "../../components/auth/Protected";
import { can } from "../../services/permissions";
import { queryPath, useApiData, useApiPage } from "../../hooks/useApiData";
import { useWrite } from "../../hooks/useWrite";
import { invoiceView, medicineView } from "../../services/records";
import { ApiFeedback, Pagination } from "../../components/app/ApiFeedback";

import { InvoiceFilters } from "../../components/app/InvoiceFilters";

function looseAvailable(medicine) {
  return Boolean(
    medicine.looseSaleAllowed &&
    medicine.baseUnit &&
    medicine.unitSellingPrice != null,
  );
}

function stockFor(medicine, mode) {
  return mode === "loose" ? medicine?.stockInBaseUnits : medicine?.stockQty;
}

function priceFor(medicine) {
  return medicine.quantityMode === "loose"
    ? medicine.unitSellingPrice
    : medicine.price;
}

export function Sales() {
  const user = useCurrentUser();
  const canCreate = can(user, "sales.create");
  const canView = can(user, "sales.view");
  const send = useOperation();
  const [cart, setCart] = useState([]);
  const [query, setQuery] = useState("");
  const [customer, setCustomer] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [payment, setPayment] = useState("Cash");
  const [savedInvoice, setSavedInvoice] = useState(null);
  const [feedback, setFeedback] = useState("");
  const { submit: write, saving, error, setError } = useWrite();
  const [filters, setFilters] = useState({});
  const sales = useApiPage(canView ? "/sales" : null, filters, 6);
  const recents = sales.items.map(invoiceView);
  const summary = sales.data?.summary;
  const medicines = useApiData(
    canCreate && query.trim()
      ? queryPath("/sales/catalogue", { q: query.trim(), pageSize: 12 })
      : null,
  );
  const matches = (medicines.data?.items || [])
    .map(medicineView)
    .filter((medicine) => {
      const line = cart.find((item) => item.id === medicine.id);
      const mode =
        line?.quantityMode || (medicine.stockQty > 0 ? "pack" : "loose");
      return (
        (mode === "pack" ? medicine.price != null : looseAvailable(medicine)) &&
        stockFor(medicine, mode) > (line?.quantity || 0)
      );
    })
    .slice(0, 6);
  const estimate = cart.reduce(
    (sum, item) => sum + priceFor(item) * item.quantity,
    0,
  );
  function add(item) {
    setSavedInvoice(null);
    setError("");
    setFeedback("");
    setCart((current) => {
      const found = current.find((line) => line.id === item.id);
      if (found) {
        return current.map((line) =>
          line.id === item.id
            ? {
                ...line,
                quantity: Math.min(
                  line.quantity + 1,
                  stockFor(item, line.quantityMode),
                ),
              }
            : line,
        );
      }
      return [
        ...current,
        {
          ...item,
          quantity: 1,
          quantityMode: item.stockQty > 0 ? "pack" : "loose",
        },
      ];
    });
    setQuery("");
  }
  function quantity(id, delta) {
    const current = cart.find((x) => x.id === id);
    if (
      delta > 0 &&
      current?.quantity >= stockFor(current, current?.quantityMode)
    )
      return setFeedback(
        `Only ${stockFor(current, current?.quantityMode)} ${current.name} are available.`,
      );
    setCart((c) =>
      c
        .map((x) => (x.id === id ? { ...x, quantity: x.quantity + delta } : x))
        .filter((x) => x.quantity > 0),
    );
  }
  const dirty = Boolean(
    cart.length || customer || customerPhone || query || payment !== "Cash",
  );
  const [confirmNew, setConfirmNew] = useState(false);
  const navigation = useBlocker(({ currentLocation, nextLocation }) =>
    Boolean(
      accessToken() &&
      canCreate &&
      currentLocation.pathname !== nextLocation.pathname &&
      (saving || (dirty && shouldConfirmDiscard())),
    ),
  );
  const leaving = navigation.state === "blocked";

  function resetDraft() {
    setCart([]);
    setCustomer("");
    setCustomerPhone("");
    setPayment("Cash");
    setSavedInvoice(null);
    setError("");
    setQuery("");
    setFeedback("");
  }

  function dismissDiscard() {
    if (leaving) navigation.reset();
    setConfirmNew(false);
  }
  function complete() {
    if (!cart.length || saving) return;
    setFeedback("");
    if (payment === "Credit" && (!customer.trim() || !customerPhone.trim())) {
      setError("Customer name and phone are required for Credit.");
      return;
    }
    write(
      () =>
        send("/sales", {
          customerName: customer,
          customerPhone,
          paymentMethod: payment,
          items: cart.map(({ id, quantity, quantityMode }) => ({
            medicineId: id,
            quantity,
            ...(quantityMode === "loose" ? { quantityMode } : {}),
          })),
        }),
      (sale) => {
        setSavedInvoice(invoiceView(sale));
        setCart([]);
        setCustomer("");
        setCustomerPhone("");
        setQuery("");
        setPayment("Cash");
        sales.refresh();
        medicines.refresh();
      },
    );
  }
  const itemCount = cart.reduce((count, line) => count + line.quantity, 0);
  return (
    <Layout>
      <PageHeading
        title="Sales & Invoicing"
        description="Create invoices, record payments, and keep track of daily sales."
        action={
          canCreate && (
            <button
              className="btn-primary"
              disabled={saving}
              onClick={() => {
                if (dirty && shouldConfirmDiscard()) setConfirmNew(true);
                else resetDraft();
              }}
            >
              <Plus size={18} />
              New Sale
            </button>
          )
        }
      />
      {canView && (
        <div className="mb-4 metric-grid">
          <StatCard
            icon={CircleDollarSign}
            title="Sales Total"
            value={money(summary?.totalAmount)}
            note="Recorded sales"
          />
          <StatCard
            icon={FileText}
            title="Invoices Created"
            value={sales.total ?? "—"}
            note="Saved invoices"
            tone="bg-sky-50 text-sky-600"
          />
          <StatCard
            icon={TrendingUp}
            title="Average Invoice"
            value={money(summary?.averageInvoice)}
            note="Across recorded invoices"
            tone="bg-violet-50 text-violet-600"
          />
          <StatCard
            icon={CalendarClock}
            title="Amount Due"
            value={money(summary?.amountDue)}
            note="Outstanding invoice balances"
            tone="bg-amber-50 text-amber-600"
          />
        </div>
      )}
      {canCreate && (
        <div className="split-layout">
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <section className="card p-4 sm:p-5">
              <SectionHeading
                icon={ShoppingCart}
                title="Create a sale"
                action={
                  <span className="status bg-brand-50 text-brand-700">
                    {savedInvoice?.invoiceNumber || "Draft"}
                  </span>
                }
              />
              <div className="mt-4 grid items-end gap-3 min-[390px]:grid-cols-2">
                <label className="text-sm font-medium">
                  Customer name
                  <input
                    className="input mt-1"
                    required={payment === "Credit"}
                    value={customer}
                    onChange={(e) => setCustomer(e.target.value)}
                    placeholder={
                      payment === "Credit" ? undefined : "Walk-in customer"
                    }
                  />
                </label>
                <label className="text-sm font-medium">
                  Customer phone{" "}
                  {payment === "Credit" ? "(required)" : "(optional)"}
                  <input
                    className="input mt-1"
                    type="tel"
                    required={payment === "Credit"}
                    value={customerPhone}
                    onChange={(event) => setCustomerPhone(event.target.value)}
                  />
                </label>
                <label className="text-sm font-medium">
                  Payment method
                  <select
                    className="input mt-1"
                    aria-label="Payment method"
                    value={payment}
                    onChange={(e) => setPayment(e.target.value)}
                  >
                    {["Cash", "UPI", "Card", "Credit"].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <div className="min-w-0">
                  <label
                    className="block text-sm font-medium"
                    htmlFor="sale-medicine-search"
                  >
                    Search stocked medicines
                  </label>
                  <div className="search-field mt-1">
                    <Search aria-hidden="true" size={15} />
                    <input
                      id="sale-medicine-search"
                      aria-label="Search medicines for sale"
                      className="input pr-14"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Name, brand or SKU…"
                    />
                    {query && (
                      <button
                        type="button"
                        className="absolute right-3 top-2.5 text-sm font-semibold text-brand-700"
                        onClick={() => setQuery("")}
                      >
                        Clear
                      </button>
                    )}
                    {matches.length > 0 && (
                      <div className="absolute z-10 mt-1 w-full rounded-lg border bg-white shadow-lg">
                        {matches.map((x) => (
                          <button
                            type="button"
                            onClick={() => add(x)}
                            className="flex w-full flex-wrap justify-between gap-2 break-words px-4 py-3 text-left text-sm hover:bg-brand-50"
                            key={x.id}
                          >
                            <span>
                              <b>{x.name}</b> · {x.brand}
                            </span>
                            <small>
                              {x.stockQty} packs · {money(x.price)} per pack
                              {looseAvailable(x) &&
                                ` · ${x.stockInBaseUnits} ${x.baseUnit} available loose`}
                            </small>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="break-words">
                <ApiFeedback
                  request={medicines}
                  loadingText="Searching medicines…"
                />
                {query.trim() &&
                  !medicines.loading &&
                  !medicines.error &&
                  !matches.length && (
                    <p className="mt-2 text-sm text-slate-500">
                      No available medicines match “{query}”. Clear the search
                      to try again.
                    </p>
                  )}
              </div>
            </section>
            <section className="card overflow-hidden">
              <div className="panel-toolbar">
                <SectionHeading title="Invoice items" />
              </div>
              <Table minWidth={500}>
                <thead className="table-head">
                  <tr>
                    {["Medicine", "Unit price", "Quantity", "Total", ""].map(
                      (x) => (
                        <th className="px-3 py-3" key={x}>
                          {x}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {cart.map((x) => (
                    <tr key={x.id}>
                      <td className="table-cell">
                        <b>{x.name}</b>
                        <span className="block text-xs text-slate-400">
                          {x.brand} · {x.sku}
                        </span>
                      </td>
                      <td className="table-cell">
                        {looseAvailable(x) && x.stockQty > 0 ? (
                          <select
                            className="input mb-1"
                            aria-label={`Sale unit for ${x.name}`}
                            value={x.quantityMode}
                            onChange={(event) => {
                              const quantityMode = event.target.value;
                              setCart((current) =>
                                current.map((line) =>
                                  line.id === x.id
                                    ? { ...line, quantityMode, quantity: 1 }
                                    : line,
                                ),
                              );
                            }}
                          >
                            <option value="pack">
                              {x.packageUnit || "Pack"}
                            </option>
                            <option value="loose">{x.baseUnit} (loose)</option>
                          </select>
                        ) : (
                          <span className="block text-xs text-slate-600">
                            {x.quantityMode === "loose"
                              ? x.baseUnit
                              : x.packageUnit || "Pack"}
                          </span>
                        )}
                        {money(priceFor(x))}
                      </td>
                      <td className="table-cell">
                        <button
                          aria-label={`Decrease ${x.name} quantity`}
                          onClick={() => quantity(x.id, -1)}
                          className="quantity-button"
                        >
                          −
                        </button>
                        {x.quantity}
                        <button
                          aria-label={`Increase ${x.name} quantity`}
                          disabled={x.quantity >= stockFor(x, x.quantityMode)}
                          onClick={() => quantity(x.id, 1)}
                          className="quantity-button disabled:opacity-30"
                        >
                          +
                        </button>
                      </td>
                      <td className="table-cell">
                        {money(priceFor(x) * x.quantity)}
                      </td>
                      <td className="table-cell">
                        <button
                          aria-label={`Remove ${x.name}`}
                          onClick={() =>
                            setCart((current) =>
                              current.filter((line) => line.id !== x.id),
                            )
                          }
                          className="icon-button text-rose-700 hover:bg-rose-50"
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!cart.length && (
                    <tr>
                      <td className="empty-message" colSpan="5">
                        Search for a medicine to start this invoice.
                      </td>
                    </tr>
                  )}
                </tbody>
              </Table>
              <div className="flex flex-wrap justify-between gap-2 border-t border-slate-200 px-4 py-3 text-sm text-slate-600">
                <span>
                  {itemCount} {itemCount === 1 ? "item" : "items"}
                </span>
                <button
                  onClick={() => {
                    if (shouldConfirmDiscard()) setConfirmNew(true);
                    else resetDraft();
                  }}
                  disabled={!cart.length}
                  className="font-semibold text-brand-600"
                >
                  Clear sale
                </button>
              </div>
            </section>
          </fieldset>
          <aside className="card h-fit p-4 sm:p-5">
            <SectionHeading icon={FileText} title="Invoice summary" />
            <dl className="mt-4 space-y-3 text-sm tabular-nums">
              <div className="flex flex-wrap justify-between gap-2">
                <dt>Items</dt>
                <dd className="font-semibold">{itemCount}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <dt>Payment method</dt>
                <dd className="font-semibold">{payment}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-4 text-lg font-bold">
                <dt>Estimated total</dt>
                <dd>{money(estimate)}</dd>
              </div>
            </dl>
            <p className="mt-2 text-xs text-slate-500">
              Selling prices include GST. The saved invoice shows the GST
              breakdown.
            </p>
            <button
              disabled={!cart.length || saving}
              onClick={complete}
              className="btn-primary mt-6 w-full"
            >
              {saving ? "Saving…" : "Complete Sale"} <ArrowRight size={18} />
            </button>
            <p className="mt-3 text-xs leading-5 text-slate-400">
              Completing this sale records the invoice and updates stock.
            </p>
            {error && (
              <p role="alert" className="mt-3 text-sm text-rose-700">
                {error}
              </p>
            )}
            {savedInvoice && (
              <div
                role="status"
                className="mt-3 rounded-lg bg-brand-50 p-3 text-sm text-brand-700"
              >
                {canView ? (
                  <Link
                    className="font-semibold underline"
                    to={`/sales/${savedInvoice.id}`}
                  >
                    {savedInvoice.invoiceNumber}
                  </Link>
                ) : (
                  <strong>{savedInvoice.invoiceNumber}</strong>
                )}
                <p>
                  Subtotal {money(savedInvoice.subtotal)} · GST{" "}
                  {money(savedInvoice.tax)}
                </p>
                <p>
                  Total {money(savedInvoice.total)} · {savedInvoice.status}
                </p>
              </div>
            )}
            {feedback && (
              <p
                role="status"
                className="mt-3 rounded-lg bg-brand-50 p-3 text-sm text-brand-700"
              >
                {feedback}
              </p>
            )}
          </aside>
        </div>
      )}
      {canView && (
        <section className="card mt-6 overflow-hidden">
          <div className="panel-toolbar">
            <SectionHeading title="Recent invoices" />
            <p className="mt-1 text-sm text-slate-500">
              Review saved invoices and payment status.
            </p>
          </div>
          <div className="grid gap-3 px-4 pb-4 sm:grid-cols-2 lg:grid-cols-4">
            <InvoiceFilters
              values={filters}
              paymentLabel="Filter by payment method"
              onChange={(key, value) =>
                setFilters((current) => ({ ...current, [key]: value }))
              }
            />
          </div>
          <ApiFeedback request={sales} loadingText="Loading invoices…" />
          <Table>
            <thead className="table-head">
              <tr>
                {[
                  "Invoice No.",
                  "Customer",
                  "Items",
                  "Payment",
                  "Amount",
                  "Status",
                ].map((x) => (
                  <th className="px-4 py-3" key={x}>
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {recents.map((x) => (
                <tr key={x.id}>
                  <td className="table-cell font-semibold">
                    <Link
                      className="text-brand-700 underline"
                      to={`/sales/${x.id}`}
                    >
                      {x.invoiceNumber}
                    </Link>
                  </td>
                  <td className="table-cell">{x.customer}</td>
                  <td className="table-cell">
                    {x.items} {x.items === 1 ? "item" : "items"}
                  </td>
                  <td className="table-cell">
                    {x.payment}
                    {x.settlementMethod &&
                      ` · settled via ${x.settlementMethod}`}
                  </td>
                  <td className="table-cell">{money(x.total)}</td>
                  <td className="table-cell">
                    <InvoiceStatus status={x.paymentStatus} />
                  </td>
                </tr>
              ))}
              {!sales.loading && !sales.error && !recents.length && (
                <tr>
                  <td colSpan={6} className="empty-message">
                    No invoices match.
                  </td>
                </tr>
              )}
            </tbody>
          </Table>
          <Pagination request={sales} />
        </section>
      )}
      {(confirmNew || leaving) && (
        <Dialog title="Discard unfinished sale?" close={dismissDiscard}>
          {({ requestClose }) => (
            <section className="dialog-panel max-w-md">
              <DialogHeading
                title="Discard unfinished sale?"
                onClose={requestClose}
              />
              <p className="dialog-body">
                {saving
                  ? "Wait for the current sale to finish saving."
                  : "The invoice draft and its items will be cleared."}
              </p>
              <div className="dialog-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={requestClose}
                >
                  Keep editing
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={saving}
                  onClick={() => {
                    setConfirmNew(false);
                    if (leaving) navigation.proceed();
                    else resetDraft();
                  }}
                >
                  Discard sale
                </button>
              </div>
            </section>
          )}
        </Dialog>
      )}
    </Layout>
  );
}
