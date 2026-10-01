import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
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
import { Layout, Table, money } from "../../components/app/PageLayout";
import {
  initializeInventory,
  getInventory,
  saveInventory,
  inventoryStatus,
} from "../../services/inventory";
import {
  getSales,
  getInvoiceHistory,
  nextInvoice,
  saleTotals,
  saveSale,
} from "../../services/sales";

export function Sales() {
  const [inventory, setInventory] = useState(() => initializeInventory());
  const [cart, setCart] = useState([]);
  const [query, setQuery] = useState("");
  const [customer, setCustomer] = useState("");
  const [payment, setPayment] = useState("Cash");
  const [invoice, setInvoice] = useState(nextInvoice());
  const [sales, setSales] = useState(getSales());
  const [feedback, setFeedback] = useState("");
  const [saving, setSaving] = useState(false);
  const matches = useMemo(
    () =>
      query
        ? inventory
            .filter(
              (x) =>
                x.stockQty >
                  (cart.find((line) => line.id === x.id)?.quantity || 0) &&
                inventoryStatus(x) !== "Expired" &&
                [x.name, x.brand, x.sku].some((v) =>
                  v.toLowerCase().includes(query.toLowerCase()),
                ),
            )
            .slice(0, 6)
        : [],
    [query, inventory, cart],
  );
  const total = saleTotals(cart);
  function add(item) {
    const current = cart.find((x) => x.id === item.id)?.quantity || 0;
    if (current >= item.stockQty)
      return setFeedback(`Only ${item.stockQty} ${item.name} are available.`);
    setCart((c) => {
      const found = c.find((x) => x.id === item.id);
      return found
        ? c.map((x) =>
            x.id === item.id ? { ...x, quantity: x.quantity + 1 } : x,
          )
        : [...c, { ...item, quantity: 1 }];
    });
    setQuery("");
  }
  function quantity(id, delta) {
    const current = cart.find((x) => x.id === id);
    if (delta > 0 && current?.quantity >= current?.stockQty)
      return setFeedback(
        `Only ${current.stockQty} ${current.name} are available.`,
      );
    setCart((c) =>
      c
        .map((x) => (x.id === id ? { ...x, quantity: x.quantity + delta } : x))
        .filter((x) => x.quantity > 0),
    );
  }
  function complete() {
    if (!cart.length || saving) return;
    try {
      localStorage.getItem("pharmaSenseInventory");
    } catch {
      return setFeedback(
        "Browser storage is unavailable. Your sale is still here; enable storage before saving.",
      );
    }
    const latest = getInventory();
    if (
      cart.some(
        (x) => (latest.find((y) => y.id === x.id)?.stockQty || 0) < x.quantity,
      )
    )
      return setFeedback(
        "Stock changed. Adjust the cart before saving this sale.",
      );
    const sale = {
      id: invoice,
      customer: customer.trim() || "Walk-in customer",
      items: cart.reduce((s, x) => s + x.quantity, 0),
      lines: cart.map((x) => ({
        name: x.name,
        sku: x.sku,
        quantity: x.quantity,
        price: x.price,
      })),
      subtotal: total.subtotal,
      tax: total.tax,
      payment,
      total: total.total,
      status: payment === "Credit" ? "Pending" : "Paid",
    };
    setSaving(true);
    try {
      saveSale(sale);
      try {
        const next = latest.map((item) => {
          const line = cart.find((x) => x.id === item.id);
          return line
            ? {
                ...item,
                stockQty: item.stockQty - line.quantity,
                totalPrice: item.price * (item.stockQty - line.quantity),
              }
            : item;
        });
        saveInventory(next);
        setInventory(next);
        setFeedback(
          `${sale.id} saved in this browser${sale.status === "Paid" ? " and marked paid locally" : " with payment due"}; stock quantities updated.`,
        );
      } catch {
        setFeedback(
          `${sale.id} was saved, but stock could not be updated. Check inventory before another sale.`,
        );
      }
      setSales(getSales());
      setCart([]);
      setCustomer("");
      setInvoice(nextInvoice());
    } catch {
      setFeedback(
        "Could not save the invoice in this browser. Your sale is still here.",
      );
    } finally {
      setSaving(false);
    }
  }
  const recents = getInvoiceHistory().slice(0, 6);
  return (
    <Layout>
      <PageHeading
        icon={ShoppingCart}
        title="Sales & Invoicing"
        description="Create invoices, record payments, and keep track of daily sales."
        action={
          <button
            className="btn-primary"
            onClick={() => {
              if (
                cart.length &&
                !window.confirm("Discard this unfinished sale?")
              )
                return;
              setCart([]);
              setCustomer("");
              setQuery("");
              setFeedback("");
            }}
          >
            <Plus size={18} />
            New Sale
          </button>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={CircleDollarSign}
          title="Local Sales Total"
          value={money(sales.reduce((sum, sale) => sum + sale.total, 0))}
          note="Recorded browser-local sales"
        />
        <StatCard
          icon={FileText}
          title="Invoices Created"
          value={sales.length}
          note="Created in this browser"
          tone="bg-sky-50 text-sky-600"
        />
        <StatCard
          icon={TrendingUp}
          title="Average Invoice"
          value={money(
            sales.length
              ? sales.reduce((sum, sale) => sum + sale.total, 0) / sales.length
              : 0,
          )}
          note="Across browser-local invoices"
          tone="bg-violet-50 text-violet-600"
        />
        <StatCard
          icon={CalendarClock}
          title="Amount Due"
          value={money(
            sales
              .filter((sale) => sale.status === "Pending")
              .reduce((sum, sale) => sum + sale.total, 0),
          )}
          note="Browser-local invoices pending payment"
          tone="bg-amber-50 text-amber-600"
        />
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <section className="card min-w-0 p-5">
          <div className="flex justify-between">
            <div>
              <span className="text-xs font-bold tracking-wider text-brand-600">
                NEW INVOICE
              </span>
              <h2 className="mt-1 text-xl font-bold">Create a sale</h2>
              <p className="text-sm text-slate-500">
                Search your stocked medicines and add them to this invoice.
              </p>
            </div>
            <span className="shrink-0 rounded-lg bg-brand-50 px-3 py-2 text-sm font-bold text-brand-700">
              {invoice}
            </span>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium">
              Customer name
              <input
                className="input mt-1"
                value={customer}
                onChange={(e) => setCustomer(e.target.value)}
                placeholder="Walk-in customer"
              />
            </label>
            <label className="text-sm font-medium">
              Payment method
              <select
                className="input mt-1"
                value={payment}
                onChange={(e) => setPayment(e.target.value)}
              >
                {["Cash", "UPI", "Card", "Credit"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="relative mt-4">
            <Search
              className="absolute left-3 top-3 text-slate-400"
              size={18}
            />
            <input
              aria-label="Search medicines for sale"
              className="input pl-9"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search medicine by name, brand, or SKU..."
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
                    className="flex w-full justify-between px-4 py-3 text-left text-sm hover:bg-brand-50"
                    key={x.id}
                  >
                    <span>
                      <b>{x.name}</b> · {x.brand}
                    </span>
                    <small>
                      {x.stockQty} in stock · {money(x.price)}
                    </small>
                  </button>
                ))}
              </div>
            )}
            {query.trim() && !matches.length && (
              <p className="mt-2 text-sm text-slate-500">
                No available medicines match “{query}”. Clear the search to try
                again.
              </p>
            )}
          </div>
          <Table>
            <thead className="table-head">
              <tr>
                {["Medicine", "Price", "Qty", "Total", ""].map((x) => (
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
                  <td className="table-cell">{money(x.price)}</td>
                  <td className="table-cell">
                    <button
                      aria-label={`Decrease ${x.name} quantity`}
                      onClick={() => quantity(x.id, -1)}
                      className="px-2"
                    >
                      −
                    </button>
                    {x.quantity}
                    <button
                      aria-label={`Increase ${x.name} quantity`}
                      disabled={x.quantity >= x.stockQty}
                      onClick={() => quantity(x.id, 1)}
                      className="px-2 disabled:opacity-30"
                    >
                      +
                    </button>
                  </td>
                  <td className="table-cell">{money(x.price * x.quantity)}</td>
                  <td className="table-cell">
                    <button
                      aria-label={`Remove ${x.name}`}
                      onClick={() => quantity(x.id, -99)}
                      className="text-rose-500"
                    >
                      <Trash2 size={16} />
                    </button>
                  </td>
                </tr>
              ))}
              {!cart.length && (
                <tr>
                  <td className="p-10 text-center text-slate-400" colSpan="5">
                    Search for a medicine to start this invoice.
                  </td>
                </tr>
              )}
            </tbody>
          </Table>
          <div className="mt-3 flex justify-between text-sm text-slate-500">
            <span>
              {cart.reduce((s, x) => s + x.quantity, 0)}{" "}
              {cart.reduce((s, x) => s + x.quantity, 0) === 1
                ? "item"
                : "items"}
            </span>
            <button
              onClick={() => {
                if (
                  cart.length &&
                  window.confirm("Clear this unfinished sale?")
                )
                  setCart([]);
              }}
              disabled={!cart.length}
              className="font-semibold text-brand-600"
            >
              Clear sale
            </button>
          </div>
        </section>
        <aside className="card h-fit p-5">
          <h2 className="font-bold">Invoice summary</h2>
          <dl className="mt-5 space-y-3 text-sm">
            <div className="flex justify-between">
              <dt>Subtotal</dt>
              <dd>{money(total.subtotal)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>
                GST <small>5%</small>
              </dt>
              <dd>{money(total.tax)}</dd>
            </div>
            <div className="flex justify-between border-t pt-4 text-lg font-bold">
              <dt>Total amount</dt>
              <dd>{money(total.total)}</dd>
            </div>
          </dl>
          <button
            disabled={!cart.length || saving}
            onClick={complete}
            className="btn-primary mt-6 w-full"
          >
            {saving ? "Saving…" : "Complete Sale"} <ArrowRight size={18} />
          </button>
          <p className="mt-3 text-xs leading-5 text-slate-400">
            Completing this sale saves the invoice locally and updates stock.
            Payment status is a local entry; no payment is verified.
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
      <section className="card mt-6 overflow-hidden">
        <div className="p-5">
          <h2 className="font-bold">Recent invoices</h2>
          <p className="mt-1 text-sm text-slate-500">
            Latest local and sample invoices. Sample invoices are for preview.
          </p>
        </div>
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
                    {x.id}
                  </Link>
                  {x.id.startsWith("INV-2026-04") &&
                  !sales.some((s) => s.id === x.id) ? (
                    <span className="ml-2 text-xs text-slate-400">Sample</span>
                  ) : null}
                </td>
                <td className="table-cell">{x.customer}</td>
                <td className="table-cell">
                  {x.items} {x.items === 1 ? "item" : "items"}
                </td>
                <td className="table-cell">{x.payment}</td>
                <td className="table-cell">{money(x.total)}</td>
                <td className="table-cell">
                  <span
                    className={`status ${x.status === "Paid" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}
                  >
                    {x.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </section>
    </Layout>
  );
}
