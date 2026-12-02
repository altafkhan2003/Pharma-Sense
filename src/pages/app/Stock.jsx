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
  ["low_stock", "Low Stock"],
  ["expired", "Expired"],
  ["expiring_soon", "Expiring Soon"],
  ["out_of_stock", "Out of Stock"],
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

  const [editing, setEditing] = useState(null);
  const [modal, setModal] = useState(false);
  const [feedback, setFeedback] = useState("");
  const request = useApiPage("/medicines", { q: query.trim(), status: filter });
  const shown = request.items.map(medicineView);
  const summary = request.data?.summary;
  return (
    <Layout>
      <PageHeading
        icon={Boxes}
        title="Stock Management"
        description="Track your pharmacy inventory."
        action={
          canChange && (
            <button className="btn-primary" onClick={() => setModal(true)}>
              <Plus size={18} />
              Add Medicine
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
      <div className="mb-4 grid gap-3 min-[360px]:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={Boxes}
          title="Total Medicines"
          value={
            summary?.totalMedicines ??
            (filter === "all" && !query ? request.total : undefined) ??
            "—"
          }
          note="medicine records"
        />
        <StatCard
          icon={AlertTriangle}
          title="Low Stock Items"
          value={summary?.lowStockCount ?? "—"}
          note="need attention"
          tone="bg-amber-50 text-amber-600"
        />
        <StatCard
          icon={CalendarClock}
          title="Expiring Soon"
          value={summary?.expiringSoonCount ?? "—"}
          note="within 30 days"
          tone="bg-orange-50 text-orange-600"
        />
        <StatCard
          icon={AlertTriangle}
          title="Out of Stock"
          value={summary?.outOfStockCount ?? "—"}
          note="items"
          tone="bg-slate-100 text-slate-600"
        />
      </div>
      <section className="card overflow-hidden">
        <div className="border-b p-3">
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
                "Unit",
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
              <tr key={x.id}>
                <td className="table-cell font-semibold">
                  <Link className="workspace-link" to={`/stock/${x.id}`}>
                    {x.name}
                  </Link>
                </td>
                <td className="table-cell">{x.brand}</td>
                <td className="table-cell">{x.category}</td>
                <td className="table-cell">
                  {x.stockQty?.toLocaleString("en-IN") ?? "—"}
                </td>
                <td className="table-cell">{x.unit}</td>
                <td className="table-cell">
                  {displayDate(x.expiryDate, {
                    month: "short",
                    year: "numeric",
                  })}
                </td>
                <td className="table-cell">
                  <InventoryStatuses statuses={x.statuses} />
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
                      <DeleteMedicineButton
                        medicine={x}
                        onDeleted={() => {
                          if (shown.length === 1 && request.page > 1)
                            request.setPage(request.page - 1);
                          request.refresh();
                          setFeedback("Medicine removed from active stock.");
                        }}
                      />
                    </div>
                  </td>
                )}
              </tr>
            ))}
            {!request.loading && !request.error && !shown.length && (
              <tr>
                <td
                  colSpan={canChange ? 8 : 7}
                  className="p-8 text-center text-slate-400"
                >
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
