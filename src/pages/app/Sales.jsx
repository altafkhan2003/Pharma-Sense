import { useEffect, useRef, useState } from "react";
import { Link, useBlocker, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  CircleDollarSign,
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
import {
  accessToken,
  apiRequest,
  errorText,
  uncertainWrite,
} from "../../services/api";
import { newOperationKey } from "../../hooks/useOperation";
import {
  clearSaleDraft,
  readSaleDraft,
  saleDraftLifetime,
  saveSaleDraft,
} from "../../services/saleDraft";
import { useCurrentUser } from "../../components/auth/Protected";
import { can, paymentPilotActive } from "../../services/permissions";
import { useApiPage, useDebouncedFilters } from "../../hooks/useApiData";
import { useWrite } from "../../hooks/useWrite";
import { invoiceView } from "../../services/records";
import { ApiFeedback, Pagination } from "../../components/app/ApiFeedback";

import { SaleMedicinePicker } from "../../components/app/SaleMedicinePicker";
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

function saleAvailability(medicine, line) {
  const mode = line?.quantityMode || (medicine.stockQty > 0 ? "pack" : "loose");
  const hasStock = !medicine.isOutOfStock && stockFor(medicine, mode) > 0;
  const hasGst =
    Number.isFinite(medicine.gstRate) &&
    medicine.gstRate >= 0 &&
    medicine.gstRate <= 100;
  if (!hasStock && !hasGst) return "No stock · GST rate required";
  if (!hasStock) return "No stock available for sale";
  if (!hasGst) return "GST rate required";
  if (mode === "pack" ? medicine.price == null : !looseAvailable(medicine))
    return "Sale price or unit required";
  if (stockFor(medicine, mode) <= (line?.quantity || 0))
    return "Available stock already in invoice";
  return "";
}

export function Sales() {
  const medicineSearchInput = useRef(null);
  const user = useCurrentUser();
  const canCreate = can(user, "sales.create");
  const canView = can(user, "sales.view");
  const canEditCatalogue =
    can(user, "inventory.view") && can(user, "inventory.change");
  const [params, setParams] = useSearchParams();
  const [restored] = useState(() => readSaleDraft(user));
  const [saleOpen, setSaleOpen] = useState(
    Boolean(restored) || (canCreate && params.get("new") === "1"),
  );
  const intent = useRef(restored ?? null);
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [cart, setCart] = useState(restored?.cart ?? []);
  const [preview, setPreview] = useState(null);
  const [previewRevision, setPreviewRevision] = useState(0);
  const [confirmSale, setConfirmSale] = useState(false);
  const [pendingSale, setPendingSale] = useState(restored?.pending ? {} : null);
  const [query, setQuery] = useState("");
  const [customer, setCustomer] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [payment, setPayment] = useState(restored?.payment ?? "Cash");
  const [savedInvoice, setSavedInvoice] = useState(null);
  const [feedback, setFeedback] = useState("");
  const { submit: write, saving, error, setError } = useWrite();
  const [filters, setFilters] = useState({});
  const [dueOnly, setDueOnly] = useState(false);
  const stagedPayments = paymentPilotActive(user);
  const creditDue = Boolean(stagedPayments && dueOnly);
  const { filters: appliedFilters } = useDebouncedFilters(
    filters,
    ["customer", "medicine"],
    creditDue,
  );
  const sales = useApiPage(
    canView ? "/sales" : null,
    { ...appliedFilters, creditDue },
    6,
    undefined,
    { keepPrevious: true },
  );
  const recents = sales.items.map(invoiceView);
  const summary = sales.data?.summary;
  useEffect(() => {
    if (params.get("new") !== "1") return;
    if (canCreate) setSaleOpen(true);
    const next = new URLSearchParams(params);
    next.delete("new");
    setParams(next, { replace: true });
  }, [canCreate, params, setParams]);
  function draftIdentity() {
    return {
      key: newOperationKey(),
      expiresAt: Date.now() + saleDraftLifetime,
    };
  }

  useEffect(() => {
    if (!saleOpen || (!cart.length && !pendingSale)) return;
    intent.current ??= draftIdentity();
    const current = intent.current;
    setStorageAvailable(
      saveSaleDraft(user, {
        ...current,
        cart,
        payment,
        pending: Boolean(pendingSale),
      }),
    );
    if (!current.expiresAt || current.expiresAt <= Date.now()) return;
    const expiry = setTimeout(
      () => {
        setCustomer("");
        setCustomerPhone("");
        if (pendingSale) {
          saveSaleDraft(user, { ...current, pending: true, cart: [] });
          setPendingSale({});
        } else {
          clearSaleDraft(user, current.key);
        }
      },
      current.expiresAt - Date.now() + 10,
    );
    return () => clearTimeout(expiry);
  }, [saleOpen, user?.storeId, user?.id, cart, payment, pendingSale]);

  useEffect(() => {
    if (!saleOpen || (!customer && !customerPhone)) return;
    const clear = setTimeout(() => {
      setCustomer("");
      setCustomerPhone("");
    }, saleDraftLifetime);
    return () => clearTimeout(clear);
  }, [saleOpen, Boolean(customer || customerPhone)]);

  const items = cart.map(({ id, quantity, quantityMode }) => ({
    medicineId: id,
    quantity,
    ...(quantityMode === "loose" ? { quantityMode } : {}),
  }));
  const cartSignature = JSON.stringify(items);
  const currentPreview =
    preview?.cartSignature === cartSignature ? preview : null;
  const quote = currentPreview?.quote;

  useEffect(() => {
    if (!canCreate || !saleOpen || pendingSale || cartSignature === "[]")
      return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      apiRequest("/sales/preview", {
        method: "POST",
        body: { items: JSON.parse(cartSignature) },
        signal: controller.signal,
      })
        .then((quote) => {
          if (!controller.signal.aborted) setPreview({ cartSignature, quote });
        })
        .catch((error) => {
          if (!controller.signal.aborted)
            setPreview({ cartSignature, error: errorText(error) });
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [canCreate, saleOpen, pendingSale, cartSignature, previewRevision]);

  function refreshPreview() {
    setPreview(null);
    setPreviewRevision((revision) => revision + 1);
  }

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
  function changeQuantity(id, next) {
    setCart((current) =>
      current.map((line) =>
        line.id === id ? { ...line, quantity: next } : line,
      ),
    );
  }
  const dirty = Boolean(
    cart.length || customer || customerPhone || query || payment !== "Cash",
  );
  const [confirmClear, setConfirmClear] = useState(false);
  const navigation = useBlocker(({ currentLocation, nextLocation }) =>
    Boolean(
      accessToken() &&
      canCreate &&
      saleOpen &&
      currentLocation.pathname !== nextLocation.pathname &&
      (saving || pendingSale || (dirty && shouldConfirmDiscard())),
    ),
  );
  const leaving = navigation.state === "blocked";

  function resetDraft() {
    clearSaleDraft(user, intent.current?.key);
    intent.current = null;
    setCart([]);
    setPreview(null);
    setConfirmSale(false);
    setPendingSale(null);
    setCustomer("");
    setCustomerPhone("");
    setPayment("Cash");
    setError("");
    setQuery("");
    setFeedback("");
  }

  function closeSale() {
    resetDraft();
    setSaleOpen(false);
  }

  function dismissDiscard() {
    if (leaving) navigation.reset();
    setConfirmClear(false);
  }
  function recorded(sale) {
    setSavedInvoice(invoiceView(sale));
    closeSale();
    sales.refresh();
  }

  function resolveInterruptedSale() {
    write(
      () =>
        apiRequest("/sales/resolve-intent", {
          method: "POST",
          idempotencyKey: intent.current.key,
          signal: AbortSignal.timeout(15_000),
        }),
      (result) => {
        if (result.outcome === "posted") {
          recorded(result.invoice);
          return;
        }
        clearSaleDraft(user, intent.current.key);
        intent.current = draftIdentity();
        setPendingSale(null);
        refreshPreview();
        setFeedback(
          "The previous submission was closed without posting. Your invoice total will recalculate.",
        );
      },
    );
  }

  function requestSave() {
    if (saving) return;
    if (pendingSale && !pendingSale.payload) {
      resolveInterruptedSale();
      return;
    }
    if (pendingSale?.payload) {
      complete();
      return;
    }
    if (!cart.length) return;
    setFeedback("");
    if (payment === "Credit" && (!customer.trim() || !customerPhone.trim())) {
      setError("Customer name and phone are required for Credit.");
      return;
    }
    if (quote) {
      setError("");
      setConfirmSale(true);
    }
  }

  function complete() {
    if (saving || (!quote && !pendingSale?.payload)) return;
    setConfirmSale(false);
    const payload = pendingSale?.payload ?? {
      customerName: customer,
      customerPhone,
      paymentMethod: payment,
      items,
      quoteId: quote.quoteId,
    };
    intent.current ??= draftIdentity();
    const current = intent.current;
    setStorageAvailable(
      saveSaleDraft(user, { ...current, cart, payment, pending: true }),
    );
    write(async () => {
      try {
        return await apiRequest("/sales", {
          method: "POST",
          body: payload,
          idempotencyKey: current.key,
          signal: AbortSignal.timeout(15_000),
        });
      } catch (error) {
        if (
          uncertainWrite(error) ||
          (pendingSale && [401, 403].includes(error.status))
        ) {
          setPendingSale({ payload });
          throw new Error(
            "The sale outcome is uncertain. Retry this same sale before creating another invoice.",
          );
        }
        if (error.code === "OPERATION_KEY_CONFLICT") {
          setPendingSale({});
          throw new Error(
            "Check the original sale before starting another invoice.",
          );
        }
        setPendingSale(null);
        refreshPreview();
        saveSaleDraft(user, { ...current, cart, payment, pending: false });
        throw error;
      }
    }, recorded);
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
              onClick={() => {
                setSavedInvoice(null);
                setSaleOpen(true);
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
            title="Gross invoiced sales"
            value={money(summary?.totalAmount)}
            note="Includes unpaid Credit"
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
            title="Average invoice total"
            value={money(summary?.averageInvoice)}
            note="Across recorded invoices"
            tone="bg-violet-50 text-violet-600"
          />
          <StatCard
            icon={CalendarClock}
            title="Unsettled invoice balance"
            value={money(summary?.amountDue)}
            note="Invoice totals less recorded payments"
            tone="bg-amber-50 text-amber-600"
          />
        </div>
      )}
      {savedInvoice && (
        <div
          role="status"
          className="mb-4 rounded-lg bg-brand-50 p-3 text-sm text-brand-700"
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
      {canView && (
        <section className="card mt-6 overflow-hidden">
          <div className="panel-toolbar">
            <SectionHeading
              title={creditDue ? "Credit due" : "Recent invoices"}
              action={
                stagedPayments && (
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={dueOnly}
                      onChange={(event) => {
                        setDueOnly(event.target.checked);
                        setFilters(
                          ({
                            paymentMethod: _method,
                            paymentStatus: _status,
                            ...current
                          }) => current,
                        );
                      }}
                    />
                    Credit due only
                  </label>
                )
              }
            />
            <p className="mt-1 text-sm text-slate-500">
              Review saved invoices and payment status.
            </p>
          </div>
          <div className="grid gap-3 px-4 pb-4 sm:grid-cols-2 lg:grid-cols-4">
            <InvoiceFilters
              values={filters}
              paymentLabel="Filter by payment method"
              creditOnly={creditDue}
              onChange={(key, value) =>
                setFilters((current) => ({ ...current, [key]: value }))
              }
            />
          </div>
          <ApiFeedback request={sales} loadingText="Loading invoices…" />
          <Table label="Saved invoices table">
            <thead className="table-head">
              <tr>
                {[
                  "Invoice No.",
                  "Customer",
                  "Items",
                  "Payment",
                  creditDue ? "Outstanding" : "Amount",
                  ...(creditDue ? ["Days since invoice"] : []),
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
                  <td className="table-cell">
                    {money(creditDue ? x.amountDue : x.total)}
                  </td>
                  {creditDue && (
                    <td className="table-cell">{x.ageDays ?? "—"}</td>
                  )}
                  <td className="table-cell">
                    <InvoiceStatus status={x.paymentStatus} />
                  </td>
                </tr>
              ))}
              {!sales.loading && !sales.error && !recents.length && (
                <tr>
                  <td colSpan={creditDue ? 7 : 6} className="empty-message">
                    {summary?.hasInvoices === false
                      ? "No invoices yet."
                      : "No invoices match these filters."}
                  </td>
                </tr>
              )}
            </tbody>
          </Table>
          <Pagination request={sales} />
        </section>
      )}
      {canCreate && saleOpen && !confirmClear && !leaving && (
        <Dialog
          title="New Sale"
          close={closeSale}
          dirty={dirty}
          busy={saving || Boolean(pendingSale)}
        >
          {({ requestClose }) => (
            <section
              className="dialog-panel sale-panel max-w-6xl"
              inert={confirmSale}
            >
              <DialogHeading title="New Sale" onClose={requestClose} />
              {pendingSale && !pendingSale.payload && (
                <p role="status" className="mx-5 text-sm text-slate-700">
                  Check the interrupted submission to recover its invoice or
                  close it safely. Customer details are cleared on reload.
                </p>
              )}
              {!storageAvailable && (
                <p role="status" className="mx-5 text-sm text-amber-800">
                  Browser storage is unavailable. Keep this tab open until the
                  sale is confirmed.
                </p>
              )}
              <div className="dialog-body grid items-start gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
                <fieldset
                  disabled={saving || Boolean(pendingSale)}
                  className="min-w-0 space-y-4"
                >
                  <SaleMedicinePicker
                    input={medicineSearchInput}
                    pilot={user?.phase5Enabled}
                    canEditCatalogue={canEditCatalogue}
                    query={query}
                    setQuery={setQuery}
                    onSelect={add}
                    availability={(item) =>
                      saleAvailability(
                        item,
                        cart.find((line) => line.id === item.id),
                      )
                    }
                    looseAvailable={looseAvailable}
                    disabled={saving || Boolean(pendingSale)}
                  />
                  <section className="card overflow-hidden">
                    <div className="panel-toolbar">
                      <SectionHeading title="Invoice items" />
                    </div>
                    {cart.length ? (
                      <ul
                        className="divide-y divide-slate-200"
                        aria-label="Invoice items"
                      >
                        {cart.map((line) => (
                          <li
                            key={line.id}
                            className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
                          >
                            <div className="col-span-2 min-w-0 [overflow-wrap:anywhere] sm:col-span-1">
                              <b>{line.name}</b>
                              <span className="block text-xs text-slate-600">
                                {line.brand} · {line.sku}
                              </span>
                            </div>
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              {looseAvailable(line) && line.stockQty > 0 ? (
                                <select
                                  className="input w-auto max-w-full max-sm:max-w-[7rem]"
                                  aria-label={`Sale unit for ${line.name}`}
                                  value={line.quantityMode}
                                  onChange={(event) => {
                                    const quantityMode = event.target.value;
                                    setCart((current) =>
                                      current.map((item) =>
                                        item.id === line.id
                                          ? {
                                              ...item,
                                              quantityMode,
                                              quantity: 1,
                                            }
                                          : item,
                                      ),
                                    );
                                  }}
                                >
                                  <option value="pack">
                                    {line.packageUnit || "Pack"}
                                  </option>
                                  <option value="loose">
                                    {line.baseUnit} (loose)
                                  </option>
                                </select>
                              ) : (
                                <span className="text-sm text-slate-600">
                                  {line.quantityMode === "loose"
                                    ? line.baseUnit
                                    : line.packageUnit || "Pack"}
                                </span>
                              )}
                              <SaleQuantity
                                key={line.quantityMode}
                                line={line}
                                onChange={(next) =>
                                  changeQuantity(line.id, next)
                                }
                              />
                            </div>
                            <button
                              type="button"
                              aria-label={`Remove ${line.name}`}
                              className="icon-button justify-self-start text-rose-700 hover:bg-rose-50"
                              onClick={() =>
                                setCart((current) =>
                                  current.filter((item) => item.id !== line.id),
                                )
                              }
                            >
                              <Trash2 size={16} aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="empty-message">
                        Search for a medicine to start this invoice.
                      </p>
                    )}
                    <div className="flex flex-wrap justify-between gap-2 border-t border-slate-200 px-4 py-3 text-sm text-slate-600">
                      <span>
                        {itemCount} {itemCount === 1 ? "item" : "items"}
                      </span>
                      <button
                        onClick={() => {
                          if (shouldConfirmDiscard()) setConfirmClear(true);
                          else {
                            resetDraft();
                            medicineSearchInput.current?.focus();
                          }
                        }}
                        disabled={!cart.length}
                        className="font-semibold text-brand-600"
                      >
                        Clear sale
                      </button>
                    </div>
                  </section>
                  <section className="card p-4 sm:p-5">
                    <SectionHeading icon={ShoppingCart} title="Sale details" />
                    <div className="mt-4 grid items-end gap-3 min-[390px]:grid-cols-2">
                      <label className="text-sm font-medium">
                        Customer name
                        <input
                          className="input mt-1"
                          required={payment === "Credit"}
                          value={customer}
                          onChange={(e) => setCustomer(e.target.value)}
                          placeholder={
                            payment === "Credit"
                              ? undefined
                              : "Walk-in customer"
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
                          onChange={(event) =>
                            setCustomerPhone(event.target.value)
                          }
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
                      <dt>Invoice total</dt>
                      <dd aria-live="polite">
                        {quote
                          ? money(quote.totalAmount)
                          : currentPreview?.error
                            ? "Unavailable"
                            : cart.length
                              ? "Calculating…"
                              : money(0)}
                      </dd>
                    </div>
                  </dl>
                  {quote && (
                    <>
                      <p className="mt-2 text-sm">
                        {quote.documentType === "gst_local"
                          ? "Local GST invoice"
                          : "Sales receipt"}
                      </p>
                      <p className="mt-2 text-sm">
                        GST included {money(quote.taxAmount)}
                      </p>
                      <ul className="mt-3 divide-y text-sm">
                        {quote.lines.map((line) => (
                          <li
                            className="py-2"
                            key={JSON.stringify([
                              line.medicineId,
                              line.batchNumber,
                              line.expiryDate,
                            ])}
                          >
                            <strong>{line.medicineName}</strong> ·{" "}
                            {line.batchNumber}
                            <div>
                              {line.quantity} × {money(line.unitPrice)} ={" "}
                              {money(line.lineTotal)}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  {currentPreview?.error && !pendingSale && (
                    <div className="mt-3 text-sm text-rose-700">
                      <p role="alert">{currentPreview.error}</p>
                      <button
                        type="button"
                        className="btn-secondary mt-2"
                        onClick={refreshPreview}
                      >
                        Recalculate total
                      </button>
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
              <div className="dialog-actions sale-actions">
                {quote && (
                  <span className="mr-auto font-semibold" aria-hidden="true">
                    {money(quote.totalAmount)}
                  </span>
                )}
                {error && (
                  <p
                    role="alert"
                    className="w-full text-sm text-rose-700 [overflow-wrap:anywhere]"
                  >
                    {error}
                  </p>
                )}

                <button
                  type="button"
                  className="btn-secondary"
                  disabled={saving || Boolean(pendingSale)}
                  onClick={requestClose}
                >
                  Cancel
                </button>
                <button
                  disabled={!quote && !pendingSale}
                  aria-disabled={saving || undefined}
                  onClick={requestSave}
                  type="button"
                  className="btn-primary aria-disabled:opacity-70"
                >
                  {saving
                    ? "Working…"
                    : pendingSale
                      ? pendingSale.payload
                        ? "Retry Sale"
                        : "Check Interrupted Sale"
                      : "Complete Sale"}{" "}
                  <ArrowRight size={18} />
                </button>
              </div>
            </section>
          )}
        </Dialog>
      )}
      {confirmSale && canCreate && saleOpen && quote && !leaving && (
        <Dialog title="Confirm sale" close={() => setConfirmSale(false)}>
          {({ requestClose }) => (
            <section className="dialog-panel max-w-sm">
              <DialogHeading title="Confirm sale" onClose={requestClose} />
              <p className="dialog-body">
                Save {itemCount} {itemCount === 1 ? "item" : "items"} for{" "}
                <strong>{money(quote.totalAmount)}</strong> using {payment}?
              </p>
              <div className="dialog-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={requestClose}
                  data-dialog-autofocus
                >
                  Back to sale
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={complete}
                >
                  Save Sale
                </button>
              </div>
            </section>
          )}
        </Dialog>
      )}
      {(confirmClear || leaving) && (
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
                  : pendingSale
                    ? "Retry the current sale to confirm whether an invoice was recorded."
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
                  disabled={saving || Boolean(pendingSale)}
                  onClick={() => {
                    setConfirmClear(false);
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

function SaleQuantity({ line, onChange }) {
  const [raw, setRaw] = useState(null);
  const [message, setMessage] = useState("");
  const maximum = stockFor(line, line.quantityMode);
  const label = `Quantity for ${line.name}`;

  function commit(value) {
    setRaw(null);
    if (!value.trim() || !Number.isInteger(Number(value))) {
      setMessage(`Enter a whole quantity from 1 to ${maximum}.`);
      return;
    }
    const quantity = Math.max(1, Math.min(maximum, Number(value)));
    onChange(quantity);
    setMessage(
      quantity === Number(value)
        ? ""
        : `Quantity set to ${quantity}. Available stock is ${maximum}.`,
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Decrease ${line.name} quantity`}
        className="quantity-button disabled:opacity-30"
        disabled={line.quantity <= 1}
        onClick={() => commit(String(line.quantity - 1))}
      >
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={maximum}
        step={1}
        className="input !w-[4.25rem] min-w-0 px-1 text-center tabular-nums"
        aria-label={label}
        value={raw ?? line.quantity}
        onChange={(event) => {
          const value = event.target.value;
          setRaw(value);
          setMessage("");
          const quantity = Number(value);
          if (
            Number.isInteger(quantity) &&
            quantity >= 1 &&
            quantity <= maximum
          )
            onChange(quantity);
        }}
        onBlur={(event) => {
          if (raw !== null) commit(event.currentTarget.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit(event.currentTarget.value);
          }
        }}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Increase ${line.name} quantity`}
        className="quantity-button disabled:opacity-30"
        disabled={line.quantity >= maximum}
        onClick={() => commit(String(line.quantity + 1))}
      >
        +
      </button>
      <span
        role="status"
        className={message ? "basis-full text-xs text-slate-700" : "sr-only"}
      >
        {message}
      </span>
    </div>
  );
}
