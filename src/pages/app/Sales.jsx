import { useMemo, useState } from "react";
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
import { initializeInventory } from "../../services/inventory";
import {
  getSales,
  nextInvoice,
  saleTotals,
  saveSale,
} from "../../services/sales";

export function Sales() {
  const [inventory] = useState(() => initializeInventory());
  const [cart, setCart] = useState([]);
  const [query, setQuery] = useState("");
  const [customer, setCustomer] = useState("");
  const [payment, setPayment] = useState("Cash");
  const [invoice, setInvoice] = useState(nextInvoice());
  const [sales, setSales] = useState(getSales());
  const [feedback, setFeedback] = useState("");
  const matches = useMemo(
    () =>
      query
        ? inventory
            .filter(
              (x) =>
                x.stockQty > 0 &&
                [x.name, x.brand, x.sku].some((v) =>
                  v.toLowerCase().includes(query.toLowerCase()),
                ),
            )
            .slice(0, 6)
        : [],
    [query, inventory],
  );
  const total = saleTotals(cart);
  function add(item) {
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
    setCart((c) =>
      c
        .map((x) => (x.id === id ? { ...x, quantity: x.quantity + delta } : x))
        .filter((x) => x.quantity > 0),
    );
  }
  function complete() {
    if (!cart.length) return;
    const sale = {
      id: invoice,
      customer: customer.trim() || "Walk-in customer",
      items: cart.reduce((s, x) => s + x.quantity, 0),
      payment,
      total: total.total,
      status: payment === "Credit" ? "Pending" : "Paid",
    };
    saveSale(sale);
    setSales(getSales());
    setFeedback(
      `${sale.id} saved locally${sale.status === "Paid" ? " as paid" : " as payment due"}.`,
    );
    setCart([]);
    setCustomer("");
    setInvoice(`INV-2026-${String(44 + getSales().length).padStart(3, "0")}`);
  }
  const recents = [
    ...sales,
    {
      id: "INV-2026-042",
      customer: "Aarav Shah",
      items: 3,
      payment: "UPI",
      total: 1248,
      status: "Paid",
    },
    {
      id: "INV-2026-041",
      customer: "Walk-in customer",
      items: 2,
      payment: "Cash",
      total: 436,
      status: "Paid",
    },
  ].slice(0, 6);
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
              setCart([]);
              setCustomer("");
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
          title="Today's Sales"
          value="₹24,680"
          note="↑ 12.5% compared to yesterday"
        />
        <StatCard
          icon={FileText}
          title="Invoices Created"
          value={42 + sales.length}
          note="5 invoices pending payment"
          tone="bg-sky-50 text-sky-600"
        />
        <StatCard
          icon={TrendingUp}
          title="Average Invoice"
          value="₹588"
          note="Across today's completed sales"
          tone="bg-violet-50 text-violet-600"
        />
        <StatCard
          icon={CalendarClock}
          title="Amount Due"
          value="₹3,240"
          note="From 5 pending invoices"
          tone="bg-amber-50 text-amber-600"
        />
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <section className="card p-5">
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
            <span className="rounded-lg bg-brand-50 px-3 py-2 text-sm font-bold text-brand-700">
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
              className="input pl-9"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search medicine by name, brand, or SKU..."
            />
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
                    <button onClick={() => quantity(x.id, -1)} className="px-2">
                      −
                    </button>
                    {x.quantity}
                    <button onClick={() => quantity(x.id, 1)} className="px-2">
                      +
                    </button>
                  </td>
                  <td className="table-cell">{money(x.price * x.quantity)}</td>
                  <td className="table-cell">
                    <button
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
            <span>{cart.reduce((s, x) => s + x.quantity, 0)} items</span>
            <button
              onClick={() => setCart([])}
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
            disabled={!cart.length}
            onClick={complete}
            className="btn-primary mt-6 w-full"
          >
            Complete Sale <ArrowRight size={18} />
          </button>
          <p className="mt-3 text-xs leading-5 text-slate-400">
            Completing this sale saves the invoice locally and updates the sales
            overview.
          </p>
          {feedback && (
            <p className="mt-3 rounded-lg bg-brand-50 p-3 text-sm text-brand-700">
              {feedback}
            </p>
          )}
        </aside>
      </div>
      <section className="card mt-6 overflow-hidden">
        <div className="p-5">
          <h2 className="font-bold">Recent invoices</h2>
          <p className="mt-1 text-sm text-slate-500">
            Today’s latest sales activity.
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
                <td className="table-cell font-semibold">{x.id}</td>
                <td className="table-cell">{x.customer}</td>
                <td className="table-cell">{x.items} items</td>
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
