import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CalendarClock,
  ChevronRight,
  CircleDollarSign,
  FileText,
  PackagePlus,
  Plus,
  Search,
  ShoppingCart,
  Truck,
  Trash2,
  TrendingUp,
} from "lucide-react";
import {
  AppShell,
  EmptyState,
  PageHeading,
  StatCard,
} from "../components/AppShell";
import {
  filterInventory,
  getInventory,
  initializeInventory,
  saveInventory,
} from "../services/inventory";
import { expiryAlerts, filterExpiry } from "../services/expiry";
import { getSales, nextInvoice, saleTotals, saveSale } from "../services/sales";
import {
  filterOrders,
  getOrders,
  initializeOrders,
  nextOrder,
  saveOrder,
} from "../services/orders";
const money = (n) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n);
const tone = {
  "In Stock": "bg-emerald-50 text-emerald-700",
  "Low Stock": "bg-amber-50 text-amber-700",
  "Expiring Soon": "bg-orange-50 text-orange-700",
  "Out of Stock": "bg-rose-50 text-rose-700",
};
function Layout({ children }) {
  return <AppShell>{children}</AppShell>;
}
export function Dashboard() {
  const [show, setShow] = useState(false);
  const name =
    JSON.parse(
      localStorage.getItem("pharmaSenseSession") || "{}",
    ).fullName?.split(" ")[0] || "User";
  return (
    <Layout>
      <PageHeading
        icon={Boxes}
        title="Dashboard"
        description="Welcome back! Here's what's happening today."
        action={
          <button className="btn-primary" onClick={() => setShow(true)}>
            <Plus size={18} />
            Add Medicine
          </button>
        }
      />
      <div className="mb-7 rounded-2xl bg-gradient-to-r from-brand-700 to-brand-500 p-6 text-white">
        <p className="text-xs font-bold tracking-widest text-brand-100">
          PHARMACY OVERVIEW
        </p>
        <h2 className="mt-2 text-2xl font-bold">Good evening, {name} 👋</h2>
        <p className="mt-1 text-brand-100">
          Here's your pharmacy overview for today.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={Boxes}
          title="Total Medicines"
          value="1,524"
          note="Compared to last month"
        />
        <StatCard
          icon={CircleDollarSign}
          title="Today's Sales"
          value="₹24,680"
          note="Compared to yesterday"
          tone="bg-sky-50 text-sky-600"
        />
        <StatCard
          icon={AlertTriangle}
          title="Low Stock Items"
          value="18"
          note="Medicines below minimum stock"
          tone="bg-amber-50 text-amber-600"
        />
        <StatCard
          icon={CalendarClock}
          title="Expiring Soon"
          value="32"
          note="Within the next 30 days"
          tone="bg-rose-50 text-rose-600"
        />
      </div>
      <div className="mt-7 grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <section className="card p-6">
          <h2 className="font-bold">Sales Overview</h2>
          <p className="mt-1 text-sm text-slate-500">
            Track your sales performance
          </p>
          <div className="mt-8 flex h-44 items-end gap-3">
            {[40, 55, 48, 75, 64, 90, 70].map((x, i) => (
              <div key={i} className="flex flex-1 flex-col items-center gap-2">
                <div
                  className="w-full rounded-t bg-brand-500/80"
                  style={{ height: `${x}%` }}
                />
                <small className="text-slate-400">
                  {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i]}
                </small>
              </div>
            ))}
          </div>
        </section>
        <section className="card p-6">
          <h2 className="font-bold">Quick Actions</h2>
          <div className="mt-4 space-y-2">
            {[
              ["Add Medicine", PackagePlus],
              ["Create Invoice", ShoppingCart],
              ["View Expiry Alerts", CalendarClock],
            ].map(([x, I]) => (
              <button
                key={x}
                className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-brand-50"
              >
                <I className="text-brand-600" size={19} />
                <span className="font-medium">{x}</span>
                <ChevronRight className="ml-auto" size={17} />
              </button>
            ))}
          </div>
        </section>
      </div>
      {show && <MedicineModal close={() => setShow(false)} />}
    </Layout>
  );
}
function MedicineModal({ close, onSaved }) {
  const [data, setData] = useState({
    name: "",
    sku: "",
    brand: "",
    category: "Pain Relief",
    stockQty: "",
    minStock: "",
    unit: "Tablet",
    expiryDate: "",
    status: "In Stock",
    price: "",
    batchNumber: "",
  });
  const [err, setErr] = useState("");
  function submit(e) {
    e.preventDefault();
    const inventory = getInventory();
    if (inventory.some((x) => x.sku === data.sku.trim().toUpperCase()))
      return setErr("A medicine with this SKU already exists.");
    saveInventory([
      ...inventory,
      {
        ...data,
        id: `medicine-${Date.now()}`,
        sku: data.sku.trim().toUpperCase(),
        stockQty: +data.stockQty,
        minStock: +data.minStock,
        price: +data.price,
      },
    ]);
    onSaved?.();
    close();
  }
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-sm">
      <form
        onSubmit={submit}
        className="card max-h-[90vh] w-full max-w-2xl overflow-auto p-6"
      >
        <div className="flex justify-between">
          <div>
            <h2 className="text-xl font-bold">Add Medicine</h2>
            <p className="text-sm text-slate-500">
              Add an item to your pharmacy inventory.
            </p>
          </div>
          <button type="button" onClick={close}>
            ×
          </button>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {[
            ["name", "Medicine Name"],
            ["sku", "SKU"],
            ["brand", "Brand"],
            ["stockQty", "Stock Quantity", "number"],
            ["minStock", "Minimum Stock Quantity", "number"],
            ["expiryDate", "Expiry Date", "date"],
            ["price", "Price (₹)", "number"],
            ["batchNumber", "Batch Number"],
          ].map(([key, label, type]) => (
            <label className="text-sm font-medium" key={key}>
              {label}
              <input
                required
                type={type || "text"}
                value={data[key]}
                onChange={(e) => setData({ ...data, [key]: e.target.value })}
                className="input mt-1"
              />
            </label>
          ))}
          <label className="text-sm font-medium">
            Status
            <select
              className="input mt-1"
              value={data.status}
              onChange={(e) => setData({ ...data, status: e.target.value })}
            >
              {["In Stock", "Low Stock", "Expiring Soon", "Out of Stock"].map(
                (x) => (
                  <option key={x}>{x}</option>
                ),
              )}
            </select>
          </label>
          <label className="text-sm font-medium">
            Unit
            <select
              className="input mt-1"
              value={data.unit}
              onChange={(e) => setData({ ...data, unit: e.target.value })}
            >
              {[
                "Tablet",
                "Capsule",
                "Bottle",
                "Syrup",
                "Injection",
                "Tube",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        </div>
        {err && <p className="mt-3 text-sm text-rose-600">{err}</p>}
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" onClick={close} className="btn-secondary">
            Cancel
          </button>
          <button className="btn-primary">Add Medicine</button>
        </div>
      </form>
    </div>
  );
}
export function Stock() {
  const [items, setItems] = useState(() => initializeInventory());
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [modal, setModal] = useState(false);
  const shown = filterInventory(items, query, filter);
  return (
    <Layout>
      <PageHeading
        icon={Boxes}
        title="Stock Management"
        description="Track and manage your medicine inventory in real time."
        action={
          <button className="btn-primary" onClick={() => setModal(true)}>
            <Plus size={18} />
            Add Medicine
          </button>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={Boxes}
          title="Total Medicines"
          value="1,524"
          note="in stock"
        />
        <StatCard
          icon={AlertTriangle}
          title="Low Stock Items"
          value="18"
          note="need attention"
          tone="bg-amber-50 text-amber-600"
        />
        <StatCard
          icon={CalendarClock}
          title="Expiring Soon"
          value="32"
          note="within 30 days"
          tone="bg-orange-50 text-orange-600"
        />
        <StatCard
          icon={AlertTriangle}
          title="Out of Stock"
          value="6"
          note="items"
          tone="bg-slate-100 text-slate-600"
        />
      </div>
      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2">
            {[
              ["all", "All Medicines"],
              ["Low Stock", "Low Stock"],
              ["Expiring Soon", "Expiring Soon"],
              ["Out of Stock", "Out of Stock"],
            ].map(([v, l]) => (
              <button
                onClick={() => setFilter(v)}
                className={`rounded-lg px-3 py-2 text-sm font-medium ${filter === v ? "bg-brand-50 text-brand-700" : "text-slate-500"}`}
                key={v}
              >
                {l}
              </button>
            ))}
          </div>
          <label className="relative">
            <Search
              className="absolute left-3 top-2.5 text-slate-400"
              size={18}
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="input pl-9"
              placeholder="Search by name, brand, or SKU..."
            />
          </label>
        </div>
        <Table>
          <thead className="table-head">
            <tr>
              {[
                "Medicine Name",
                "Brand",
                "Category",
                "Stock Qty",
                "Unit",
                "Expiry Date",
                "Status",
              ].map((x) => (
                <th className="px-4 py-3" key={x}>
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((x) => (
              <tr key={x.id}>
                <td className="table-cell font-semibold">{x.name}</td>
                <td className="table-cell">{x.brand}</td>
                <td className="table-cell">{x.category}</td>
                <td className="table-cell">
                  {x.stockQty.toLocaleString("en-IN")}
                </td>
                <td className="table-cell">{x.unit}</td>
                <td className="table-cell">
                  {x.expiryDate
                    ? new Intl.DateTimeFormat("en-IN", {
                        month: "short",
                        year: "numeric",
                      }).format(new Date(`${x.expiryDate}T00:00:00`))
                    : "—"}
                </td>
                <td className="table-cell">
                  <span className={`status ${tone[x.status]}`}>
                    ● {x.status}
                  </span>
                </td>
              </tr>
            ))}
            {!shown.length && (
              <tr>
                <td colSpan="7" className="p-8 text-center text-slate-400">
                  No medicines match this filter.
                </td>
              </tr>
            )}
          </tbody>
        </Table>
      </section>
      {modal && (
        <MedicineModal
          close={() => setModal(false)}
          onSaved={() => setItems(getInventory())}
        />
      )}
    </Layout>
  );
}
function Table({ children }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px]">{children}</table>
    </div>
  );
}
export function Expiry() {
  const [query, setQuery] = useState("");
  const [state, setState] = useState("all");
  const [report, setReport] = useState(false);
  const rows = filterExpiry(expiryAlerts, query, state);
  const labels = {
    expired: "Expired",
    week: "Due in 7 Days",
    month: "Due in 30 Days",
    safe: "Safe",
  };
  return (
    <Layout>
      <PageHeading
        icon={CalendarClock}
        title="Expiry Alerts"
        description="Track medicines nearing expiry and take action on time."
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={AlertTriangle}
          title="Expired"
          value="6"
          note="items already expired"
          tone="bg-rose-50 text-rose-600"
        />
        <StatCard
          icon={CalendarClock}
          title="Due in 7 Days"
          value="12"
          note="items expiring soon"
          tone="bg-amber-50 text-amber-600"
        />
        <StatCard
          icon={Boxes}
          title="Due in 30 Days"
          value="28"
          note="items expiring within 30 days"
        />
        <StatCard
          icon={AlertTriangle}
          title="Total At Risk"
          value="40"
          note="items need attention"
          tone="bg-orange-50 text-orange-600"
        />
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_280px]">
        <section className="card overflow-hidden">
          <div className="flex flex-col gap-3 border-b p-4">
            <div className="flex flex-wrap gap-2">
              {[
                ["all", "All"],
                ["expired", "Expired"],
                ["week", "7 Days"],
                ["month", "30 Days"],
              ].map(([v, l]) => (
                <button
                  key={v}
                  onClick={() => setState(v)}
                  className={`rounded-lg px-3 py-2 text-sm font-medium ${state === v ? "bg-brand-50 text-brand-700" : "text-slate-500"}`}
                >
                  {l}
                </button>
              ))}
            </div>
            <label className="relative max-w-md">
              <Search
                className="absolute left-3 top-2.5 text-slate-400"
                size={18}
              />
              <input
                className="input pl-9"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by medicine name, brand or batch..."
              />
            </label>
          </div>
          <Table>
            <thead className="table-head">
              <tr>
                {[
                  "Medicine Name",
                  "Brand",
                  "Batch No.",
                  "Expiry Date",
                  "Days Left",
                  "Status",
                ].map((x) => (
                  <th className="px-4 py-3" key={x}>
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.batch}>
                  <td className="table-cell font-semibold">{x.name}</td>
                  <td className="table-cell">{x.brand}</td>
                  <td className="table-cell">{x.batch}</td>
                  <td className="table-cell">{x.date}</td>
                  <td
                    className={`table-cell font-bold ${x.days < 0 ? "text-rose-600" : "text-amber-600"}`}
                  >
                    {x.days}
                  </td>
                  <td className="table-cell">
                    <span
                      className={`status ${x.state === "expired" ? "bg-rose-50 text-rose-700" : x.state === "safe" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}
                    >
                      ● {labels[x.state]}
                    </span>
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td className="p-8 text-center text-slate-400" colSpan="6">
                    No expiry alerts match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </Table>
          <p className="p-4 text-sm text-slate-400">
            Showing {rows.length} of {expiryAlerts.length} items
          </p>
        </section>
        <aside className="space-y-5">
          <section className="card p-5">
            <h2 className="font-bold">Quick Actions</h2>
            {["Add Medicine", "Update Stock", "View All Expiry Alerts"].map(
              (x) => (
                <button
                  className="flex w-full items-center gap-2 border-b py-4 text-left text-sm font-medium"
                  key={x}
                >
                  <Plus size={17} className="text-brand-600" />
                  {x}
                  <ChevronRight className="ml-auto" size={16} />
                </button>
              ),
            )}
            <button
              onClick={() => setReport(true)}
              className="flex w-full items-center gap-2 pt-4 text-sm font-medium"
            >
              <FileText size={17} className="text-brand-600" />
              Generate Expiry Report
              <ChevronRight className="ml-auto" size={16} />
            </button>
            {report && (
              <p className="mt-4 rounded-lg bg-brand-50 p-3 text-sm text-brand-700">
                Your local expiry report is ready to review.
              </p>
            )}
          </section>
          <section className="rounded-2xl bg-brand-700 p-6 text-white">
            <CalendarClock />
            <h2 className="mt-4 text-xl font-bold">
              Prevent losses
              <br />
              with timely action.
            </h2>
            <p className="mt-3 text-sm text-brand-100">
              Keep your stock fresh and your business running.
            </p>
          </section>
        </aside>
      </div>
    </Layout>
  );
}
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
const orderTone = {
  Processing: "bg-sky-50 text-sky-700",
  "In transit": "bg-violet-50 text-violet-700",
  Received: "bg-emerald-50 text-emerald-700",
  Delayed: "bg-rose-50 text-rose-700",
};
function OrderModal({ close, onSaved }) {
  const [inventory] = useState(() => initializeInventory());
  const [supplier, setSupplier] = useState("MedPlus Distributors");
  const [expected, setExpected] = useState("");
  const [query, setQuery] = useState("");
  const [lineItems, setLineItems] = useState([]);
  const matches = useMemo(
    () =>
      query
        ? inventory
            .filter((item) =>
              [item.name, item.brand, item.sku].some((value) =>
                value.toLowerCase().includes(query.toLowerCase()),
              ),
            )
            .slice(0, 5)
        : [],
    [inventory, query],
  );
  const amount = lineItems.reduce((total, item) => total + item.price * item.quantity, 0);
  function add(item) {
    setLineItems((current) => {
      const exists = current.find((line) => line.id === item.id);
      return exists
        ? current.map((line) =>
            line.id === item.id ? { ...line, quantity: line.quantity + 1 } : line,
          )
        : [...current, { ...item, quantity: 1 }];
    });
    setQuery("");
  }
  function submit(event) {
    event.preventDefault();
    if (!lineItems.length) return;
    const date = new Date(`${expected}T00:00:00`);
    saveOrder({
      id: nextOrder(),
      supplier,
      items: lineItems.reduce((total, item) => total + item.quantity, 0),
      amount,
      status: "Processing",
      expected: new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(date),
    });
    onSaved();
    close();
  }
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-sm">
      <form onSubmit={submit} className="card max-h-[90vh] w-full max-w-2xl overflow-auto p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold tracking-widest text-brand-600">NEW PURCHASE ORDER</p>
            <h2 className="mt-1 text-xl font-bold">Restock your pharmacy</h2>
            <p className="mt-1 text-sm text-slate-500">Choose a supplier and add medicines from your inventory.</p>
          </div>
          <button type="button" onClick={close} className="rounded-lg p-1 text-2xl leading-none text-slate-400 hover:bg-slate-50" aria-label="Close">×</button>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">Supplier
            <select className="input mt-1" value={supplier} onChange={(event) => setSupplier(event.target.value)}>
              {["MedPlus Distributors", "HealthFirst Pharma", "CareWell Agencies"].map((name) => <option key={name}>{name}</option>)}
            </select>
          </label>
          <label className="text-sm font-medium">Expected delivery
            <input className="input mt-1" type="date" required value={expected} onChange={(event) => setExpected(event.target.value)} />
          </label>
        </div>
        <div className="relative mt-4">
          <Search className="absolute left-3 top-3 text-slate-400" size={18} />
          <input className="input pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search medicine to add..." />
          {matches.length > 0 && <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border bg-white shadow-lg">
            {matches.map((item) => <button type="button" onClick={() => add(item)} className="flex w-full items-center justify-between px-4 py-3 text-left text-sm hover:bg-brand-50" key={item.id}><span><b>{item.name}</b><span className="ml-1 text-slate-400">· {item.brand}</span></span><span className="font-medium text-brand-700">Add</span></button>)}
          </div>}
        </div>
        <div className="mt-4 overflow-hidden rounded-xl border border-slate-100">
          {lineItems.length ? lineItems.map((item) => <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 text-sm last:border-0" key={item.id}><span><b>{item.name}</b><span className="block text-xs text-slate-400">{money(item.price)} each</span></span><span className="flex items-center gap-2"><button type="button" onClick={() => setLineItems((current) => current.map((line) => line.id === item.id ? { ...line, quantity: line.quantity - 1 } : line).filter((line) => line.quantity > 0))} className="grid h-7 w-7 place-items-center rounded border text-slate-500">−</button>{item.quantity}<button type="button" onClick={() => setLineItems((current) => current.map((line) => line.id === item.id ? { ...line, quantity: line.quantity + 1 } : line))} className="grid h-7 w-7 place-items-center rounded border text-slate-500">+</button></span></div>) : <p className="p-6 text-center text-sm text-slate-400">Add medicines to build this purchase order.</p>}
        </div>
        <div className="mt-5 flex items-center justify-between border-t pt-5"><span className="text-sm text-slate-500">{lineItems.reduce((total, item) => total + item.quantity, 0)} items</span><strong className="text-lg">{money(amount)}</strong></div>
        <div className="mt-5 flex justify-end gap-3"><button type="button" onClick={close} className="btn-secondary">Cancel</button><button disabled={!lineItems.length} className="btn-primary">Create order <ArrowRight size={18} /></button></div>
      </form>
    </div>
  );
}
export function Orders() {
  const [orders, setOrders] = useState(() => initializeOrders());
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("All");
  const [modal, setModal] = useState(false);
  const shown = filterOrders(orders, query, status);
  return (
    <Layout>
      <PageHeading icon={PackagePlus} title="Order Management" description="Create purchase orders and keep supplier deliveries on track." action={<button className="btn-primary" onClick={() => setModal(true)}><Plus size={18} />New purchase order</button>} />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={PackagePlus} title="Active Orders" value="12" note="2 more than last week" />
        <StatCard icon={Truck} title="Awaiting Delivery" value="4" note="Expected in the next 7 days" tone="bg-violet-50 text-violet-600" />
        <StatCard icon={Boxes} title="Received This Month" value="28" note="Orders successfully received" tone="bg-emerald-50 text-emerald-600" />
        <StatCard icon={CircleDollarSign} title="Outstanding Value" value="₹24,880" note="Across open purchase orders" tone="bg-amber-50 text-amber-600" />
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_300px]">
        <section className="card overflow-hidden">
          <div className="flex flex-col gap-4 border-b p-5">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><h2 className="font-bold">Purchase orders</h2><p className="mt-1 text-sm text-slate-500">A clear view of every supplier order and its delivery status.</p></div><span className="text-sm font-medium text-slate-400">{shown.length} orders</span></div>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"><div className="flex flex-wrap gap-1">{["All", "Processing", "In transit", "Received", "Delayed"].map((value) => <button key={value} onClick={() => setStatus(value)} className={`rounded-lg px-3 py-2 text-sm font-medium ${status === value ? "bg-brand-50 text-brand-700" : "text-slate-500 hover:bg-slate-50"}`}>{value}</button>)}</div><label className="relative"><Search className="absolute left-3 top-2.5 text-slate-400" size={18} /><input className="input pl-9" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search order or supplier..." /></label></div>
          </div>
          <Table><thead className="table-head"><tr>{["Order No.", "Supplier", "Items", "Expected delivery", "Amount", "Status"].map((label) => <th className="px-4 py-3" key={label}>{label}</th>)}</tr></thead><tbody>{shown.map((order) => <tr key={order.id}><td className="table-cell font-semibold text-brand-700">{order.id}</td><td className="table-cell">{order.supplier}</td><td className="table-cell">{order.items} items</td><td className="table-cell">{order.expected}</td><td className="table-cell font-medium">{money(order.amount)}</td><td className="table-cell"><span className={`status ${orderTone[order.status]}`}>● {order.status}</span></td></tr>)}{!shown.length && <tr><td className="p-10 text-center text-slate-400" colSpan="6">No orders match this filter.</td></tr>}</tbody></Table>
        </section>
        <aside className="space-y-5">
          <section className="card p-5"><h2 className="font-bold">Delivery snapshot</h2><div className="mt-5 space-y-4">{[["Due today", "1", "text-rose-600 bg-rose-50"], ["This week", "3", "text-amber-600 bg-amber-50"], ["Received", "8", "text-emerald-600 bg-emerald-50"]].map(([label, count, style]) => <div className="flex items-center justify-between" key={label}><span className="text-sm text-slate-500">{label}</span><span className={`grid h-8 min-w-8 place-items-center rounded-lg text-sm font-bold ${style}`}>{count}</span></div>)}</div></section>
          <section className="rounded-2xl bg-brand-700 p-6 text-white"><Truck size={24} /><h2 className="mt-4 text-xl font-bold">Keep essential stock moving.</h2><p className="mt-3 text-sm leading-6 text-brand-100">Create purchase orders early and stay ahead of low-stock medicines.</p><button className="mt-5 text-sm font-semibold text-white underline underline-offset-4" onClick={() => setModal(true)}>Create an order</button></section>
        </aside>
      </div>
      {modal && <OrderModal close={() => setModal(false)} onSaved={() => setOrders(getOrders())} />}
    </Layout>
  );
}
export function Placeholder() {
  const key = location.pathname.slice(1);
  const defs = {
    reports: [
      FileText,
      "Reports",
      "This workspace is ready for your first report.",
    ],
    suppliers: [
      Boxes,
      "Suppliers",
      "This workspace is ready for your first supplier.",
    ],
    settings: [
      Boxes,
      "Settings",
      "This workspace is ready for your first setting.",
    ],
  };
  const [Icon, title, message] = defs[key] || defs.orders;
  return (
    <Layout>
      <PageHeading icon={Icon} title={title} description={message} />
      <EmptyState icon={Icon} title={title} message={message} />
    </Layout>
  );
}
