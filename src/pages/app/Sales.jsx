import { useRef, useState } from "react";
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

const MEDICINE_PAGE_SIZE = 12;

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
  const [saleOpen, setSaleOpen] = useState(false);
  const send = useOperation();
  const [cart, setCart] = useState([]);
  const [medicineSearch, setMedicineSearch] = useState({
    query: "",
    page: 1,
    previous: [],
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const { query, page, previous } = medicineSearch;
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
    canCreate && saleOpen && searchOpen
      ? queryPath("/sales/catalogue", {
          q: query.trim(),
          includeUnavailable: true,
          page,
          pageSize: MEDICINE_PAGE_SIZE,
        })
      : null,
  );
  const matches = previous
    .concat(medicines.data?.items || [])
    .map(medicineView);

  function setQuery(next) {
    setMedicineSearch({ query: next, page: 1, previous: [] });
  }

  function closeMedicineSearch() {
    setQuery("");
    setSearchOpen(false);
  }

  function loadMoreMedicines(event) {
    const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
    if (
      !medicines.data ||
      page * MEDICINE_PAGE_SIZE >= medicines.data.total ||
      scrollHeight - scrollTop - clientHeight > 48
    )
      return;
    setMedicineSearch((current) =>
      current === medicineSearch
        ? {
            query,
            page: page + 1,
            previous: previous.concat(medicines.data.items),
          }
        : current,
    );
  }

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
    closeMedicineSearch();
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
  const [confirmClear, setConfirmClear] = useState(false);
  const navigation = useBlocker(({ currentLocation, nextLocation }) =>
    Boolean(
      accessToken() &&
      canCreate &&
      saleOpen &&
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
    setError("");
    closeMedicineSearch();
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
        closeSale();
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
      {canCreate && saleOpen && !confirmClear && !leaving && (
        <Dialog title="New Sale" close={closeSale} dirty={dirty} busy={saving}>
          {({ requestClose }) => (
            <section className="dialog-panel max-w-6xl">
              <DialogHeading title="New Sale" onClose={requestClose} />
              <div className="dialog-body grid items-start gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
                <fieldset disabled={saving} className="min-w-0 space-y-4">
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
                      <div className="min-w-0">
                        <label
                          className="block text-sm font-medium"
                          htmlFor="sale-medicine-search"
                        >
                          Search medicines for sale
                        </label>
                        <div
                          className="search-field mt-1"
                          onBlur={(event) => {
                            if (
                              !event.currentTarget.contains(event.relatedTarget)
                            )
                              setSearchOpen(false);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Escape" && searchOpen) {
                              event.stopPropagation();
                              medicineSearchInput.current?.focus();
                              setSearchOpen(false);
                            }
                          }}
                        >
                          <Search aria-hidden="true" size={15} />
                          <input
                            id="sale-medicine-search"
                            ref={medicineSearchInput}
                            data-dialog-autofocus
                            aria-label="Search medicines for sale"
                            className="input pr-14"
                            value={query}
                            autoComplete="off"
                            maxLength={200}
                            onFocus={() => setSearchOpen(true)}
                            onClick={() => setSearchOpen(true)}
                            onChange={(event) => {
                              setQuery(event.target.value);
                              setSearchOpen(true);
                            }}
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
                          {searchOpen && (
                            <div
                              role="region"
                              aria-label="Medicine search results"
                              className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto overscroll-contain rounded-lg border bg-white shadow-lg"
                              tabIndex={0}
                              onScroll={loadMoreMedicines}
                              key={query}
                            >
                              {matches.map((item) => {
                                const unavailable = saleAvailability(
                                  item,
                                  cart.find((line) => line.id === item.id),
                                );
                                return (
                                  <button
                                    type="button"
                                    disabled={Boolean(unavailable)}
                                    onClick={() => add(item)}
                                    className="block w-full break-words px-4 py-3 text-left text-sm enabled:hover:bg-brand-50 disabled:cursor-default"
                                    key={item.id}
                                  >
                                    <b>{item.name}</b>
                                    <span className="block text-xs text-slate-600">
                                      {[item.brand, item.sku]
                                        .filter(Boolean)
                                        .join(" · ")}
                                    </span>
                                    <small className="block">
                                      {unavailable || (
                                        <>
                                          {item.stockQty > 0 &&
                                            `${item.stockQty} packs · ${money(item.price)} per pack`}
                                          {looseAvailable(item) &&
                                            `${item.stockQty > 0 ? " · " : ""}${item.stockInBaseUnits} ${item.baseUnit} available loose`}
                                        </>
                                      )}
                                    </small>
                                  </button>
                                );
                              })}
                              {(medicines.loading || medicines.error) && (
                                <div className="px-3 py-2">
                                  <ApiFeedback
                                    request={medicines}
                                    loadingText="Searching medicines…"
                                  />
                                </div>
                              )}
                              {medicines.data && !matches.length && (
                                <p
                                  role="status"
                                  className="px-4 py-3 text-sm text-slate-600"
                                >
                                  {query.trim()
                                    ? "No medicines match your search."
                                    : "No medicines in the catalogue."}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </section>
                  <section className="card overflow-hidden">
                    <div className="panel-toolbar">
                      <SectionHeading title="Invoice items" />
                    </div>
                    <Table minWidth={500}>
                      <thead className="table-head">
                        <tr>
                          {[
                            "Medicine",
                            "Unit price",
                            "Quantity",
                            "Total",
                            "",
                          ].map((x) => (
                            <th className="px-3 py-3" key={x}>
                              {x}
                            </th>
                          ))}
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
                                          ? {
                                              ...line,
                                              quantityMode,
                                              quantity: 1,
                                            }
                                          : line,
                                      ),
                                    );
                                  }}
                                >
                                  <option value="pack">
                                    {x.packageUnit || "Pack"}
                                  </option>
                                  <option value="loose">
                                    {x.baseUnit} (loose)
                                  </option>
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
                                disabled={
                                  x.quantity >= stockFor(x, x.quantityMode)
                                }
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
                  <p className="mt-3 text-xs leading-5 text-slate-400">
                    {cart.length
                      ? "Completing this sale records the invoice and updates stock."
                      : "Add an available medicine to complete the sale."}
                  </p>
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
              <div className="dialog-actions">
                {error && (
                  <p role="alert" className="w-full text-sm text-rose-700">
                    {error}
                  </p>
                )}

                <button
                  type="button"
                  className="btn-secondary"
                  disabled={saving}
                  onClick={requestClose}
                >
                  Cancel
                </button>
                <button
                  disabled={!cart.length || saving}
                  onClick={complete}
                  type="button"
                  className="btn-primary"
                >
                  {saving ? "Saving…" : "Complete Sale"}{" "}
                  <ArrowRight size={18} />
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
