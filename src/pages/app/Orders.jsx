import { useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  Boxes,
  CircleDollarSign,
  PackagePlus,
  Plus,
  Truck,
} from "lucide-react";
import { PageHeading, StatCard } from "../../components/AppShell";
import {
  Layout,
  SectionHeading,
  Table,
  money,
} from "../../components/app/PageLayout";
import { FilterBar } from "../../components/app/FilterBar";
import {
  OrderModal,
  pendingOrderIntent,
} from "../../components/app/OrderModal";
import { useApiPage, useDebouncedValue } from "../../hooks/useApiData";
import { ApiFeedback, Pagination } from "../../components/app/ApiFeedback";
import { useCurrentUser } from "../../components/auth/Protected";
import { can } from "../../services/permissions";
import { orderView, statusKey } from "../../services/records";
const orderTone = {
  processing: "bg-sky-50 text-sky-700",
  in_transit: "bg-violet-50 text-violet-700",
  partially_received: "bg-amber-50 text-amber-700",
  received: "bg-emerald-50 text-emerald-700",
  short_closed: "bg-slate-100 text-slate-700",
  delayed: "bg-rose-50 text-rose-700",
};

export function Orders() {
  const user = useCurrentUser();
  const canCreate = can(user, "orders.create");
  const canView = can(user, "orders.view");
  const location = useLocation();
  const [query, setQuery] = useState("");
  const [params, setParams] = useSearchParams();
  const statusOptions = [
    "All",
    "Open",
    "Processing",
    "In transit",
    "Partially received",
    "Received",
    "Short closed",
    "Unpaid received",
    "Delayed",
    "Cancelled",
  ];
  const statusKey = (label) => label.toLowerCase().replaceAll(" ", "_");
  const status =
    statusOptions.find((label) => statusKey(label) === params.get("status")) ??
    "All";
  const [modal, setModal] = useState(() =>
    Boolean(location.state?.supplierId || pendingOrderIntent(user)),
  );
  const [feedback, setFeedback] = useState("");
  const settledQuery = useDebouncedValue(query.trim());
  const request = useApiPage(
    canView ? "/orders" : null,
    { q: settledQuery, status: statusKey(status) },
    20,
    undefined,
    { keepPrevious: true },
  );
  const shown = request.items.map(orderView);
  const summary = request.data?.summary;
  return (
    <Layout>
      <PageHeading
        title="Order Management"
        description="Create purchase orders and track deliveries."
        action={
          canCreate && (
            <button className="btn-primary" onClick={() => setModal(true)}>
              <Plus size={18} />
              New purchase order
            </button>
          )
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
      {canView && (
        <>
          <div className="mb-4 metric-grid">
            <StatCard
              icon={PackagePlus}
              title="Active Orders"
              value={summary?.activeCount ?? "—"}
              note="Open purchase orders"
            />
            <StatCard
              icon={Truck}
              title="Awaiting Delivery"
              value={summary?.inTransitCount ?? "—"}
              note="In transit, including delayed"
              tone="bg-violet-50 text-violet-600"
            />
            <StatCard
              icon={Boxes}
              title="Received Orders"
              value={summary?.receivedCount ?? "—"}
              note="Fully received orders"
              tone="bg-emerald-50 text-emerald-600"
            />
            <StatCard
              icon={CircleDollarSign}
              title="Open order quote balance"
              value={money(summary?.outstandingValue)}
              note="Quoted less recorded payments on open orders"
              tone="bg-amber-50 text-amber-600"
            />
            <StatCard
              icon={CircleDollarSign}
              title="Approved supplier balances"
              value={money(summary?.approvedAmountDue)}
              note="Positive balances on completed orders"
            />
          </div>
          <div className="split-layout">
            <section className="card overflow-hidden">
              <div className="panel-toolbar">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <SectionHeading title="Purchase orders" />
                    <p className="mt-1 text-sm text-slate-500">
                      A clear view of every supplier order and its delivery
                      status.
                    </p>
                  </div>
                  <span className="text-sm font-medium text-slate-400">
                    {request.total ?? "—"} orders
                  </span>
                </div>
                <FilterBar
                  searchLabel="Search orders"
                  placeholder="Search order or supplier…"
                  query={query}
                  setQuery={setQuery}
                  options={statusOptions.map((option) => [option, option])}
                  value={status}
                  onChange={(next) => setParams({ status: statusKey(next) })}
                />
              </div>
              <ApiFeedback
                request={request}
                loadingText="Loading purchase orders…"
              />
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
                        <Link className="underline" to={`/orders/${order.id}`}>
                          {order.orderNumber}
                        </Link>
                      </td>
                      <td className="table-cell">{order.supplier}</td>
                      <td className="table-cell">{order.items} items</td>
                      <td className="table-cell">{order.expected}</td>
                      <td className="table-cell font-medium">
                        {money(order.amount)}
                      </td>
                      <td className="table-cell">
                        <span
                          className={`status ${orderTone[statusKey(order.status)] || ""}`}
                        >
                          ● {order.status}
                        </span>
                        {order.deliveryStatus === "Delayed" &&
                          order.status !== "Delayed" && (
                            <span className="block text-xs text-rose-700">
                              Delayed
                            </span>
                          )}
                      </td>
                    </tr>
                  ))}
                  {!request.loading && !request.error && !shown.length && (
                    <tr>
                      <td className="empty-message" colSpan="6">
                        {query || status !== "All"
                          ? "No orders match. Clear filters to see all orders."
                          : "No orders yet. Create a purchase order to start."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </Table>
              <Pagination request={request} />
            </section>
            <aside className="space-y-5">
              <section className="card p-5">
                <SectionHeading icon={Truck} title="Delivery snapshot" />
                <div className="mt-5 space-y-4">
                  {[
                    [
                      "Processing",
                      summary?.processingCount ?? "—",
                      "text-sky-600 bg-sky-50",
                    ],
                    [
                      "In transit",
                      summary?.inTransitCount ?? "—",
                      "text-violet-600 bg-violet-50",
                    ],
                    [
                      "Delayed",
                      summary?.delayedCount ?? "—",
                      "text-rose-600 bg-rose-50",
                    ],
                  ].map(([label, count, style]) => (
                    <div
                      className="flex items-center justify-between"
                      key={label}
                    >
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
            </aside>
          </div>
        </>
      )}
      {modal && canCreate && (
        <OrderModal
          close={() => setModal(false)}
          onSaved={(order) => {
            request.refresh();
            setFeedback(`Purchase order ${order.orderNumber} saved.`);
          }}
          initialSupplier={location.state}
        />
      )}
    </Layout>
  );
}
