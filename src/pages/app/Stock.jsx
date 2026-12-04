import { stockQuantity } from "../../services/records";
import { CatalogueReview } from "../../components/app/CatalogueReview";
import { FilterBar } from "../../components/app/FilterBar";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  Boxes,
  CalendarClock,
  Pencil,
  Plus,
} from "lucide-react";
import { PageHeading, StatCard } from "../../components/AppShell";
import {
  Layout,
  SectionHeading,
  Table,
  InventoryStatuses,
} from "../../components/app/PageLayout";
import { DeleteMedicineButton } from "../../components/app/DeleteMedicineButton";
import { MedicineMaintenanceDialog } from "../../components/app/MedicineMaintenanceDialog";
import { MedicineModal } from "../../components/app/MedicineModal";
import { useApiPage } from "../../hooks/useApiData";
import { ApiFeedback, Pagination } from "../../components/app/ApiFeedback";
import { useCurrentUser } from "../../components/auth/Protected";
import { can } from "../../services/permissions";
import { displayDate, medicineView, recordPath } from "../../services/records";

const stockFilters = [
  ["all", "All Medicines"],
  ["in_stock", "In Stock"],
  ["low_stock", "Low Stock"],
  ["expired", "Expired"],
  ["expiring_soon", "Expiring Soon"],
  ["out_of_stock", "Out of Stock"],
  ["archived", "Archived"],
];

export function Stock() {
  const user = useCurrentUser();
  const canChange = can(user, "inventory.change");
  const [query, setQuery] = useState("");
  const [params, setParams] = useSearchParams();
  const status = params.get("status");
  const filter = stockFilters.some(([key]) => key === status) ? status : "all";

  function setFilter(nextStatus) {
    if (nextStatus === filter && status === (filter === "all" ? null : filter))
      return;
    const next = new URLSearchParams(params);
    if (nextStatus === "all") next.delete("status");
    else next.set("status", nextStatus);
    setParams(next);
  }

  const [reviewing, setReviewing] = useState(false);
  const [editing, setEditing] = useState(null);
  const [modal, setModal] = useState(false);
  const [feedback, setFeedback] = useState("");
  const request = useApiPage("/medicines", { q: query.trim(), status: filter });
  const shown = request.items.map(medicineView);
  const summary = request.data?.summary;
  return (
    <Layout>
      <PageHeading
        title="Stock Management"
        description="Track your pharmacy inventory."
        action={
          <>
            {user?.role === "owner" && (
              <button
                className="btn-secondary"
                onClick={() => setReviewing(true)}
              >
                Catalogue review
              </button>
            )}
            {canChange && (
              <button className="btn-primary" onClick={() => setModal(true)}>
                <Plus size={18} />
                Add Medicine
              </button>
            )}
          </>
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
      <div className="mb-4 metric-grid">
        <StatCard
          icon={Boxes}
          title="Total Medicines"
          value={
            summary?.totalMedicines ??
            (filter === "all" && !query ? request.total : undefined) ??
            "—"
          }
          note="Medicine records"
        />
        <StatCard
          icon={AlertTriangle}
          title="Low Stock Items"
          value={summary?.lowStockCount ?? "—"}
          note="Below minimum"
          tone="bg-amber-50 text-amber-600"
        />
        <StatCard
          icon={CalendarClock}
          title="Expiring Soon"
          value={summary?.expiringSoonCount ?? "—"}
          note="Within 30 days"
          tone="bg-violet-50 text-violet-700"
        />
        <StatCard
          icon={AlertTriangle}
          title="Out of Stock"
          value={summary?.outOfStockCount ?? "—"}
          note="No sellable stock"
          tone="bg-rose-50 text-rose-700"
        />
      </div>
      <section className="card overflow-hidden">
        <div className="panel-toolbar">
          <SectionHeading title="Medicine catalogue" />
          <FilterBar
            searchLabel="Search medicines"
            placeholder="Search by name, brand, or SKU…"
            query={query}
            setQuery={setQuery}
            options={stockFilters}
            value={filter}
            onChange={setFilter}
          />
        </div>
        <ApiFeedback request={request} loadingText="Loading medicines…" />
        <Table>
          <thead className="table-head">
            <tr>
              {[
                "Medicine Name",
                "Brand",
                "Category",
                "Stock Qty",
                "Expiry Date",
                "Status",
                ...(canChange ? ["Actions"] : []),
              ].map((x) => (
                <th scope="col" key={x}>
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((x) => (
              <tr className="stock-activity-row" key={x.id}>
                <td className="table-cell font-semibold">
                  <Link className="workspace-link" to={`/stock/${x.id}`}>
                    {x.name}
                  </Link>
                </td>
                <td className="table-cell">{x.brand}</td>
                <td className="table-cell">{x.category}</td>
                <td className="table-cell">{stockQuantity(x)}</td>
                <td className="table-cell">
                  {displayDate(x.expiryDate, {
                    month: "short",
                    year: "numeric",
                  })}
                </td>
                <td className="table-cell">
                  {x.isActive ? (
                    <InventoryStatuses statuses={x.statuses} />
                  ) : (
                    "Archived"
                  )}
                </td>
                {canChange && (
                  <td className="table-cell">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Edit ${x.name}`}
                        title="Edit medicine"
                        onClick={() => setEditing(x)}
                      >
                        <Pencil size={16} aria-hidden="true" />
                      </button>
                      {x.isActive && (
                        <DeleteMedicineButton
                          medicine={x}
                          onDeleted={() => {
                            if (shown.length === 1 && request.page > 1)
                              request.setPage(request.page - 1);
                            request.refresh();
                            setFeedback("Medicine removed from active stock.");
                          }}
                        />
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
            {!request.loading && !request.error && !shown.length && (
              <tr>
                <td colSpan={canChange ? 7 : 6} className="empty-message">
                  {query || filter !== "all"
                    ? "No medicines match. Clear filters to see all records."
                    : "No medicine records yet. Add one to start your inventory."}
                </td>
              </tr>
            )}
          </tbody>
        </Table>
        <Pagination request={request} />
      </section>
      {reviewing && user?.role === "owner" && (
        <CatalogueReview
          close={() => setReviewing(false)}
          onApplied={request.refresh}
        />
      )}
      {editing && canChange && (
        <MedicineMaintenanceDialog
          medicine={editing}
          path={recordPath("medicines", editing.id)}
          mode="catalogue"
          close={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            request.refresh();
            setFeedback("Catalogue entry saved.");
          }}
        />
      )}
      {modal && canChange && (
        <MedicineModal
          canAdjust={can(user, "stock.adjust")}
          close={() => setModal(false)}
          onEdited={() => {
            request.refresh();
            setFeedback("Catalogue entry saved.");
          }}
          onSaved={() => {
            request.refresh();
            setFeedback(
              "Medicine saved. Clear filters if it is not shown below.",
            );
          }}
        />
      )}
    </Layout>
  );
}
