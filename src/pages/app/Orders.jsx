import { useState } from "react";
import { useLocation } from "react-router-dom";
import {
  Boxes,
  CircleDollarSign,
  PackagePlus,
  Plus,
  Search,
  Truck,
} from "lucide-react";
import { PageHeading, StatCard } from "../../components/AppShell";
import { Layout, Table, money } from "../../components/app/PageLayout";
import { OrderModal } from "../../components/app/OrderModal";
import {
  filterOrders,
  getOrders,
  initializeOrders,
} from "../../services/orders";
const orderTone = {
  Processing: "bg-sky-50 text-sky-700",
  "In transit": "bg-violet-50 text-violet-700",
  Received: "bg-emerald-50 text-emerald-700",
  Delayed: "bg-rose-50 text-rose-700",
};

export function Orders() {
  const location = useLocation();
  const [orders, setOrders] = useState(() => initializeOrders());
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("All");
  const [modal, setModal] = useState(() =>
    Boolean(location.state?.supplierName),
  );
  const [feedback, setFeedback] = useState("");
  const shown = filterOrders(orders, query, status);
  const active = orders.filter((order) => order.status !== "Received");
  return (
    <Layout>
      <PageHeading
        icon={PackagePlus}
        title="Order Management"
        description="Create purchase orders and review local records, including samples."
        action={
          <button className="btn-primary" onClick={() => setModal(true)}>
            <Plus size={18} />
            New purchase order
          </button>
        }
      />
      {feedback && (
        <p
          role="status"
          className="mb-4 rounded-lg bg-brand-50 p-3 text-sm text-brand-700"
        >
          {feedback}
        </p>
      )}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={PackagePlus}
          title="Active Orders"
          value={active.length}
          note="Open purchase orders"
        />
        <StatCard
          icon={Truck}
          title="Awaiting Delivery"
          value={orders.filter((order) => order.status === "In transit").length}
          note="In transit"
          tone="bg-violet-50 text-violet-600"
        />
        <StatCard
          icon={Boxes}
          title="Received Orders"
          value={orders.filter((order) => order.status === "Received").length}
          note="In local records"
          tone="bg-emerald-50 text-emerald-600"
        />
        <StatCard
          icon={CircleDollarSign}
          title="Outstanding Value"
          value={money(active.reduce((sum, order) => sum + order.amount, 0))}
          note="Across open purchase orders"
          tone="bg-amber-50 text-amber-600"
        />
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_300px]">
        <section className="card overflow-hidden">
          <div className="flex flex-col gap-4 border-b p-5">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="font-bold">Purchase orders</h2>
                <p className="mt-1 text-sm text-slate-500">
                  A clear view of every supplier order and its delivery status.
                </p>
              </div>
              <span className="text-sm font-medium text-slate-400">
                {shown.length} orders
              </span>
            </div>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap gap-1">
                {["All", "Processing", "In transit", "Received", "Delayed"].map(
                  (value) => (
                    <button
                      key={value}
                      onClick={() => setStatus(value)}
                      aria-pressed={status === value}
                      className={`rounded-lg px-3 py-2 text-sm font-medium ${status === value ? "bg-brand-50 text-brand-700" : "text-slate-500 hover:bg-slate-50"}`}
                    >
                      {value}
                    </button>
                  ),
                )}
              </div>
              <label className="relative">
                <Search
                  className="absolute left-3 top-2.5 text-slate-400"
                  size={18}
                />
                <input
                  aria-label="Search orders"
                  className="input pl-9"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search order or supplier..."
                />
              </label>
              {(query || status !== "All") && (
                <button
                  className="text-sm font-semibold text-brand-700"
                  onClick={() => {
                    setQuery("");
                    setStatus("All");
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>
          <Table>
            <thead className="table-head">
              <tr>
                {[
                  "Order No.",
                  "Supplier",
                  "Items",
                  "Expected delivery",
                  "Amount",
                  "Status",
                ].map((label) => (
                  <th className="px-4 py-3" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((order) => (
                <tr key={order.id}>
                  <td className="table-cell font-semibold text-brand-700">
                    {order.id}
                  </td>
                  <td className="table-cell">{order.supplier}</td>
                  <td className="table-cell">{order.items} items</td>
                  <td className="table-cell">{order.expected}</td>
                  <td className="table-cell font-medium">
                    {money(order.amount)}
                  </td>
                  <td className="table-cell">
                    <span className={`status ${orderTone[order.status]}`}>
                      ● {order.status}
                    </span>
                  </td>
                </tr>
              ))}
              {!shown.length && (
                <tr>
                  <td className="p-10 text-center text-slate-400" colSpan="6">
                    {orders.length
                      ? "No orders match. Clear filters to see all orders."
                      : "No orders yet. Create a purchase order to start."}
                  </td>
                </tr>
              )}
            </tbody>
          </Table>
        </section>
        <aside className="space-y-5">
          <section className="card p-5">
            <h2 className="font-bold">Delivery snapshot</h2>
            <div className="mt-5 space-y-4">
              {[
                [
                  "Processing",
                  orders.filter((x) => x.status === "Processing").length,
                  "text-sky-600 bg-sky-50",
                ],
                [
                  "In transit",
                  orders.filter((x) => x.status === "In transit").length,
                  "text-violet-600 bg-violet-50",
                ],
                [
                  "Delayed",
                  orders.filter((x) => x.status === "Delayed").length,
                  "text-rose-600 bg-rose-50",
                ],
              ].map(([label, count, style]) => (
                <div className="flex items-center justify-between" key={label}>
                  <span className="text-sm text-slate-500">{label}</span>
                  <span
                    className={`grid h-8 min-w-8 place-items-center rounded-lg text-sm font-bold ${style}`}
                  >
                    {count}
                  </span>
                </div>
              ))}
            </div>
          </section>
          <section className="rounded-2xl bg-brand-700 p-6 text-white">
            <Truck size={24} />
            <h2 className="mt-4 text-xl font-bold">
              Keep essential stock moving.
            </h2>
            <p className="mt-3 text-sm leading-6 text-brand-100">
              Create purchase orders early and stay ahead of low-stock
              medicines.
            </p>
            <button
              className="mt-5 text-sm font-semibold text-white underline underline-offset-4"
              onClick={() => setModal(true)}
            >
              Create an order
            </button>
          </section>
        </aside>
      </div>
      {modal && (
        <OrderModal
          close={() => setModal(false)}
          onSaved={() => {
            setOrders(getOrders());
            setFeedback("Purchase order saved in this browser.");
          }}
          initialSupplier={location.state?.supplierName}
        />
      )}
    </Layout>
  );
}
