import { useState } from "react";
import {
  CircleDollarSign,
  ClipboardList,
  Pencil,
  Plus,
  Search,
  Truck,
  UserCheck,
  UserRoundX,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { PageHeading, StatCard } from "../../components/AppShell";
import { Layout, Table, money } from "../../components/app/PageLayout";
import { Dialog } from "../../components/app/Dialog";
import { useCurrentUser } from "../../components/auth/Protected";
import { can } from "../../services/permissions";
import { apiRequest } from "../../services/api";
import { SupplierModal } from "../../components/app/SupplierModal";
import { useApiData, useApiPage } from "../../hooks/useApiData";
import { useWrite } from "../../hooks/useWrite";
import { ApiFeedback, Pagination } from "../../components/app/ApiFeedback";
import {
  displayDate,
  orderView,
  recordPath,
  saveApiSupplier,
  supplierView,
} from "../../services/records";

export function Suppliers() {
  const user = useCurrentUser();
  const canViewOrders = can(user, "orders.view");
  const canCreateOrder = can(user, "orders.create");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [modalSupplier, setModalSupplier] = useState(undefined);
  const [feedback, setFeedback] = useState("");
  const navigate = useNavigate();
  const visibleFilter =
    filter === "Has Pending Order" && !canViewOrders ? "All" : filter;
  const request = useApiPage("/suppliers", {
    q: query.trim(),
    status:
      visibleFilter === "Has Pending Order"
        ? "all"
        : visibleFilter.toLowerCase(),
    hasPendingOrder: visibleFilter === "Has Pending Order" ? true : undefined,
  });
  const delayedRequest = useApiPage(
    canViewOrders ? "/orders" : null,
    { status: "delayed" },
    5,
  );
  const shown = request.items.map(supplierView);
  const summary = request.data?.summary;
  const delayed = delayedRequest.items.map(orderView);
  const followUps = shown.filter((supplier) => supplier.followUp);
  const topSuppliers = [...shown]
    .sort((a, b) => b.monthlyOrderValue - a.monthlyOrderValue)
    .slice(0, 3);
  const toggle = useWrite();
  const detail = useApiData(
    modalSupplier ? recordPath("suppliers", modalSupplier) : null,
  );
  function toggleStatus(supplier) {
    const status = supplier.status === "Active" ? "Inactive" : "Active";
    setFeedback("");
    toggle.submit(
      async () => {
        const stored = await apiRequest(recordPath("suppliers", supplier.id));
        return saveApiSupplier({ ...supplierView(stored), status });
      },
      () => {
        request.refresh();
        setFeedback(`${supplier.name} marked ${status.toLowerCase()}.`);
      },
    );
  }
  return (
    <Layout>
      <PageHeading
        icon={Truck}
        title="Suppliers"
        description="Manage supplier contacts and purchasing relationships."
        action={
          <button
            className="btn-primary"
            onClick={() => setModalSupplier(null)}
          >
            <Plus size={18} />
            Add Supplier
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
      {toggle.error && (
        <p role="alert" className="mb-4 text-sm text-rose-700">
          {toggle.error}
        </p>
      )}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={Truck}
          title="Total Suppliers"
          value={
            summary?.total ??
            (filter === "All" && !query ? request.total : undefined) ??
            "—"
          }
          note="In your supplier directory"
        />
        <StatCard
          icon={UserCheck}
          title="Active Suppliers"
          value={summary?.active ?? "—"}
          note="Available for purchase orders"
          tone="bg-emerald-50 text-emerald-600"
        />
        {canViewOrders && (
          <>
            <StatCard
              icon={ClipboardList}
              title="Pending Deliveries"
              value={summary?.pending ?? "—"}
              note="Across open purchase orders"
              tone="bg-violet-50 text-violet-600"
            />
            <StatCard
              icon={CircleDollarSign}
              title="Amount Payable"
              value={money(summary?.payable)}
              note="Current outstanding balances"
              tone="bg-amber-50 text-amber-600"
            />
          </>
        )}
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <section className="card overflow-hidden">
          <div className="flex flex-col gap-4 border-b p-5">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="font-bold">Supplier directory</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Search supplier contacts and keep purchasing relationships
                  organized.
                </p>
              </div>
              <span className="text-sm font-medium text-slate-400">
                {request.total ?? "—"} suppliers
              </span>
            </div>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap gap-1">
                {[
                  "All",
                  "Active",
                  "Inactive",
                  ...(canViewOrders ? ["Has Pending Order"] : []),
                ].map((value) => (
                  <button
                    key={value}
                    onClick={() => setFilter(value)}
                    aria-pressed={filter === value}
                    className={`rounded-lg px-3 py-2 text-sm font-medium ${filter === value ? "bg-brand-50 text-brand-700" : "text-slate-500 hover:bg-slate-50"}`}
                  >
                    {value}
                  </button>
                ))}
              </div>
              <label className="relative">
                <Search
                  className="absolute left-3 top-2.5 text-slate-400"
                  size={18}
                />
                <input
                  aria-label="Search suppliers"
                  className="input pl-9"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search suppliers..."
                />
              </label>
              {(query || filter !== "All") && (
                <button
                  className="text-sm font-semibold text-brand-700"
                  onClick={() => {
                    setQuery("");
                    setFilter("All");
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>
          <ApiFeedback request={request} loadingText="Loading suppliers…" />
          <Table>
            <thead className="table-head">
              <tr>
                {[
                  "Supplier Name",
                  "Contact Person",
                  "Phone/Email",
                  "Categories Supplied",
                  ...(canViewOrders
                    ? ["Last Order Date", "Outstanding Amount"]
                    : []),
                  "Status",
                  "Actions",
                ].map((label) => (
                  <th className="px-4 py-3" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((supplier) => (
                <tr key={supplier.id}>
                  <td className="table-cell font-semibold text-brand-700">
                    {supplier.name}
                  </td>
                  <td className="table-cell">{supplier.contactPerson}</td>
                  <td className="table-cell">
                    <span className="block">{supplier.phone}</span>
                    <span className="text-xs text-slate-400">
                      {supplier.email}
                    </span>
                  </td>
                  <td className="table-cell max-w-44 text-sm">
                    {supplier.categories}
                  </td>
                  {canViewOrders && (
                    <>
                      <td className="table-cell">
                        {displayDate(supplier.lastOrderDate)}
                      </td>
                      <td className="table-cell font-medium">
                        {money(supplier.outstandingAmount)}
                      </td>
                    </>
                  )}
                  <td className="table-cell">
                    <span
                      className={`status ${supplier.status === "Active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}
                    >
                      ● {supplier.status}
                    </span>
                  </td>
                  <td className="table-cell">
                    <div className="flex items-center gap-1">
                      <button
                        aria-label={`Edit ${supplier.name}`}
                        title="Edit supplier"
                        onClick={() => setModalSupplier(supplier.id)}
                        className="rounded-lg p-2 text-brand-700 hover:bg-brand-50"
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        title={`Mark ${supplier.status === "Active" ? "inactive" : "active"}`}
                        aria-label={`Mark ${supplier.name} ${supplier.status === "Active" ? "inactive" : "active"}`}
                        onClick={() => toggleStatus(supplier)}
                        disabled={toggle.saving}
                        className="rounded-lg p-2 text-slate-500 hover:bg-slate-50"
                      >
                        {supplier.status === "Active" ? (
                          <UserRoundX size={16} />
                        ) : (
                          <UserCheck size={16} />
                        )}
                      </button>
                      {canCreateOrder && (
                        <button
                          title="Create purchase order"
                          aria-label={`Create purchase order for ${supplier.name}`}
                          disabled={supplier.status !== "Active"}
                          onClick={() =>
                            navigate("/orders", {
                              state: {
                                supplierId: supplier.id,
                                supplierName: supplier.name,
                              },
                            })
                          }
                          className="rounded-lg p-2 text-slate-500 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <ClipboardList size={16} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!request.loading && !request.error && !shown.length && (
                <tr>
                  <td
                    className="p-10 text-center text-slate-400"
                    colSpan={canViewOrders ? 8 : 6}
                  >
                    {query || filter !== "All"
                      ? "No suppliers match. Clear filters to see all suppliers."
                      : "No suppliers yet. Add a supplier to start the directory."}
                  </td>
                </tr>
              )}
            </tbody>
          </Table>
          <Pagination request={request} />
        </section>
        <aside className="space-y-5">
          <Panel
            title="Follow-ups on this page"
            empty="No supplier follow-ups right now."
          >
            {followUps.map((supplier) => (
              <div className="flex justify-between gap-3" key={supplier.id}>
                <div>
                  <p className="text-sm font-semibold">{supplier.name}</p>
                  <p className="text-xs text-slate-400">
                    {supplier.contactPerson}
                  </p>
                </div>
                <span className="text-xs font-medium text-amber-700">
                  Follow up
                </span>
              </div>
            ))}
          </Panel>
          {canViewOrders && (
            <>
              <Panel title="Delayed deliveries" empty="No delayed deliveries.">
                {(delayedRequest.error || delayedRequest.loading) && (
                  <ApiFeedback request={delayedRequest} />
                )}
                {delayed.map((order) => (
                  <div className="flex justify-between gap-3" key={order.id}>
                    <div>
                      <p className="text-sm font-semibold">{order.supplier}</p>
                      <p className="text-xs text-slate-400">
                        {order.orderNumber} · {order.expected}
                      </p>
                    </div>
                    <span className="text-xs font-medium text-rose-700">
                      Delayed
                    </span>
                  </div>
                ))}
              </Panel>
              <Panel
                title="Monthly order values on this page"
                empty="No monthly order value yet."
              >
                {topSuppliers
                  .filter((supplier) => supplier.monthlyOrderValue)
                  .map((supplier) => (
                    <div
                      className="flex justify-between gap-3"
                      key={supplier.id}
                    >
                      <span className="text-sm font-medium">
                        {supplier.name}
                      </span>
                      <span className="text-sm font-bold text-brand-700">
                        {money(supplier.monthlyOrderValue)}
                      </span>
                    </div>
                  ))}
              </Panel>
            </>
          )}
        </aside>
      </div>
      {modalSupplier && !detail.data && (
        <Dialog
          title="Supplier details"
          close={() => setModalSupplier(undefined)}
        >
          {({ requestClose }) => (
            <section className="card w-full max-w-md p-6">
              <h2 className="text-lg font-bold">Supplier details</h2>
              <ApiFeedback
                request={detail}
                loadingText="Loading supplier details…"
              />
              <button
                type="button"
                className="btn-secondary"
                onClick={requestClose}
              >
                Close
              </button>
            </section>
          )}
        </Dialog>
      )}
      {(modalSupplier === null || (modalSupplier && detail.data)) && (
        <SupplierModal
          supplier={modalSupplier ? supplierView(detail.data) : undefined}
          close={() => setModalSupplier(undefined)}
          onSaved={() => {
            request.refresh();
            setFeedback(
              `${modalSupplier ? "Supplier updated" : "Supplier added"}.`,
            );
          }}
        />
      )}
    </Layout>
  );
}
function Panel({ title, children, empty }) {
  const items = Array.isArray(children) ? children.flat() : [children];
  return (
    <section className="card p-5">
      <h2 className="font-bold">{title}</h2>
      <div className="mt-4 space-y-4">
        {items.length && items.some(Boolean) ? (
          items
        ) : (
          <p className="text-sm text-slate-400">{empty}</p>
        )}
      </div>
    </section>
  );
}
