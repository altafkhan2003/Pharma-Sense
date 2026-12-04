import { FilterBar } from "../../components/app/FilterBar";
import { useState } from "react";
import {
  CircleDollarSign,
  ClipboardList,
  Pencil,
  Plus,
  Truck,
  UserCheck,
  UserRoundX,
} from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { PageHeading, StatCard } from "../../components/AppShell";
import {
  Layout,
  RecordFacts,
  SectionHeading,
  Table,
  money,
} from "../../components/app/PageLayout";
import { Dialog, DialogHeading } from "../../components/app/Dialog";
import { useCurrentUser } from "../../components/auth/Protected";
import { can } from "../../services/permissions";
import { apiRequest } from "../../services/api";
import { SupplierModal } from "../../components/app/SupplierModal";
import {
  useApiData,
  useApiPage,
  useDebouncedValue,
} from "../../hooks/useApiData";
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
  const [params, setParams] = useSearchParams();
  const filters = [
    "All",
    "Active",
    "Inactive",
    ...(canViewOrders ? ["Has Pending Order"] : []),
  ];
  const filterKey = (value) => value.toLowerCase().replaceAll(" ", "_");
  const filter =
    filters.find((option) => filterKey(option) === params.get("status")) ??
    "All";
  const settledQuery = useDebouncedValue(query.trim());
  const [supplierDialog, setSupplierDialog] = useState(null);
  const [feedback, setFeedback] = useState("");
  const navigate = useNavigate();
  const visibleFilter =
    filter === "Has Pending Order" && !canViewOrders ? "All" : filter;
  const request = useApiPage(
    "/suppliers",
    {
      q: settledQuery,
      status:
        visibleFilter === "Has Pending Order"
          ? "all"
          : visibleFilter.toLowerCase(),
      hasPendingOrder: visibleFilter === "Has Pending Order" ? true : undefined,
    },
    20,
    undefined,
    { keepPrevious: true, scope: canViewOrders },
  );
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
    supplierDialog?.id ? recordPath("suppliers", supplierDialog.id) : null,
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
        title="Suppliers"
        description="Manage supplier contacts and purchasing relationships."
        action={
          <button
            className="btn-primary"
            onClick={() => setSupplierDialog({ mode: "create" })}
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
      <div className="mb-4 metric-grid">
        <StatCard
          icon={Truck}
          title="Total Suppliers"
          to="/suppliers#supplier-directory"
          onClick={() => setQuery("")}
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
          to="/suppliers?status=active#supplier-directory"
          onClick={() => setQuery("")}
          value={summary?.active ?? "—"}
          note="Available for purchase orders"
          tone="bg-emerald-50 text-emerald-600"
        />
        {canViewOrders && (
          <>
            <StatCard
              icon={ClipboardList}
              title="Pending Deliveries"
              to="/orders?status=open"
              value={summary?.pending ?? "—"}
              note="Across open purchase orders"
              tone="bg-violet-50 text-violet-600"
            />
            <StatCard
              icon={CircleDollarSign}
              title="Approved Payable"
              to="/orders?status=unpaid_received"
              value={money(summary?.payable)}
              note={
                summary?.pendingPayableApprovals
                  ? `${summary.pendingPayableApprovals} received orders need approval`
                  : "Approved balances on received orders"
              }
              tone="bg-amber-50 text-amber-600"
            />
          </>
        )}
      </div>
      <div className="grid gap-4">
        <section
          id="supplier-directory"
          className="supplier-directory card overflow-hidden"
          aria-busy={request.loading}
        >
          <div className="panel-toolbar">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <SectionHeading title="Supplier directory" />
                <p className="mt-1 text-sm text-slate-500">
                  Search supplier contacts and keep purchasing relationships
                  organized.
                </p>
              </div>
              <span className="text-sm font-medium text-slate-400">
                {request.total ?? "—"} suppliers
              </span>
            </div>
            <FilterBar
              searchLabel="Search suppliers"
              placeholder="Search suppliers…"
              query={query}
              setQuery={setQuery}
              options={filters.map((option) => [option, option])}
              value={visibleFilter}
              onChange={(next) => setParams({ status: filterKey(next) })}
            />
          </div>
          <ApiFeedback request={request} loadingText="Loading suppliers…" />
          <Table minWidth={0} label="Supplier directory table">
            <thead className="table-head">
              <tr>
                {[
                  "Supplier Name",
                  "Contact Person",
                  "Phone/Email",
                  "Categories Supplied",
                  ...(canViewOrders
                    ? ["Last Order Date", "Received Orders Due"]
                    : []),
                  "Status",
                  "Actions",
                ].map((label) => (
                  <th
                    scope="col"
                    key={label}
                    className={
                      ["Supplier Name", "Status", "Actions"].includes(label)
                        ? undefined
                        : "hidden lg:table-cell"
                    }
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((supplier) => (
                <tr key={supplier.id}>
                  <td className="table-cell font-semibold">
                    <button
                      type="button"
                      className="workspace-link text-left"
                      onClick={() =>
                        setSupplierDialog({ mode: "view", id: supplier.id })
                      }
                    >
                      {supplier.name}
                    </button>
                  </td>
                  <td className="table-cell hidden lg:table-cell">
                    {supplier.contactPerson}
                  </td>
                  <td className="table-cell hidden lg:table-cell">
                    <span className="block">{supplier.phone}</span>
                    <span className="text-xs text-slate-400">
                      {supplier.email}
                    </span>
                  </td>
                  <td className="table-cell hidden max-w-44 text-sm lg:table-cell">
                    {supplier.categories}
                  </td>
                  {canViewOrders && (
                    <>
                      <td className="table-cell hidden lg:table-cell">
                        {displayDate(supplier.lastOrderDate)}
                      </td>
                      <td className="table-cell hidden font-medium lg:table-cell">
                        {money(supplier.outstandingAmount)}
                      </td>
                    </>
                  )}
                  <td className="table-cell">
                    <span
                      className={`status ${supplier.status === "Active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}
                    >
                      {supplier.status}
                    </span>
                  </td>
                  <td className="table-cell">
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        aria-label={`Edit ${supplier.name}`}
                        title="Edit supplier"
                        onClick={() =>
                          setSupplierDialog({ mode: "edit", id: supplier.id })
                        }
                        className="icon-button text-brand-700"
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        title={`Mark ${supplier.status === "Active" ? "inactive" : "active"}`}
                        aria-label={`Mark ${supplier.name} ${supplier.status === "Active" ? "inactive" : "active"}`}
                        onClick={() => toggleStatus(supplier)}
                        disabled={toggle.saving}
                        className="icon-button"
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
                          className="icon-button disabled:cursor-not-allowed disabled:opacity-40"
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
                  <td className="empty-message" colSpan={canViewOrders ? 8 : 6}>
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
        <aside className="grid items-start gap-4 lg:grid-cols-3">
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
                        <Link
                          className="workspace-link"
                          to={`/orders/${order.id}`}
                        >
                          {order.orderNumber}
                        </Link>
                        {" · "}
                        {order.expected} · {order.status}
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
      {supplierDialog &&
        (supplierDialog.mode === "create" ||
        (supplierDialog.mode === "edit" && detail.data) ? (
          <SupplierModal
            supplier={supplierDialog.id ? supplierView(detail.data) : undefined}
            close={() => setSupplierDialog(null)}
            onSaved={() => {
              request.refresh();
              setFeedback(
                supplierDialog.id ? "Supplier updated." : "Supplier added.",
              );
            }}
          />
        ) : (
          <Dialog
            title="Supplier details"
            close={() => setSupplierDialog(null)}
          >
            {({ requestClose }) => (
              <section className="dialog-panel max-w-md">
                <DialogHeading
                  title="Supplier details"
                  onClose={requestClose}
                />
                <div className="dialog-body">
                  <ApiFeedback
                    request={detail}
                    loadingText="Loading supplier details…"
                  />
                  {detail.data && (
                    <RecordFacts
                      items={[
                        ["Supplier", detail.data.name],
                        ["Status", supplierView(detail.data).status],
                        ["Contact person", detail.data.contactPerson || "—"],
                        ["Phone", detail.data.phone || "—"],
                        ["Email", detail.data.email || "—"],
                        ["Payment terms", detail.data.paymentTerms || "—"],
                        ...(canViewOrders
                          ? [
                              [
                                "Received orders due",
                                money(detail.data.outstandingAmount),
                              ],
                            ]
                          : []),
                        ["Address", detail.data.address || "—"],
                        ["Categories", detail.data.categories || "—"],
                        ["GSTIN", detail.data.gstin || "—"],
                      ]}
                    />
                  )}
                </div>
                <div className="dialog-actions">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={requestClose}
                  >
                    Done
                  </button>
                </div>
              </section>
            )}
          </Dialog>
        ))}
    </Layout>
  );
}
function Panel({ title, children, empty }) {
  const items = Array.isArray(children) ? children.flat() : [children];
  return (
    <section className="card break-words p-4 sm:p-5">
      <SectionHeading icon={ClipboardList} title={title} />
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
