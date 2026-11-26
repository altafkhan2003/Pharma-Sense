import { useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  Boxes,
  CalendarClock,
  Plus,
  Search,
} from "lucide-react";
import { PageHeading, StatCard } from "../../components/AppShell";
import { Layout, Table, inventoryTone } from "../../components/app/PageLayout";
import { MedicineModal } from "../../components/app/MedicineModal";
import { useApiPage } from "../../hooks/useApiData";
import { ApiFeedback, Pagination } from "../../components/app/ApiFeedback";
import { useCurrentUser } from "../../components/auth/Protected";
import { can } from "../../services/permissions";
import { displayDate, medicineView } from "../../services/records";

export function Stock() {
  const user = useCurrentUser();
  const canChange = can(user, "inventory.change");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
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
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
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
        <div className="flex flex-col gap-3 border-b p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2">
            {[
              ["all", "All Medicines"],
              ["low_stock", "Low Stock"],
              ["expired", "Expired"],
              ["expiring_soon", "Expiring Soon"],
              ["out_of_stock", "Out of Stock"],
            ].map(([v, l]) => (
              <button
                onClick={() => setFilter(v)}
                aria-pressed={filter === v}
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
              aria-label="Search medicines"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="input pl-9"
              placeholder="Search by name, brand, or SKU..."
            />
          </label>
          {(query || filter !== "all") && (
            <button
              className="text-sm font-semibold text-brand-700"
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
            >
              Clear filters
            </button>
          )}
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
                <td className="table-cell font-semibold">
                  <Link
                    className="text-brand-700 underline"
                    to={`/stock/${x.id}`}
                  >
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
                  <div className="flex flex-wrap gap-1">
                    {x.statusLabels.map((label) => (
                      <span
                        key={label}
                        className={`status ${inventoryTone[label] || ""}`}
                      >
                        ● {label}
                      </span>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
            {!request.loading && !request.error && !shown.length && (
              <tr>
                <td colSpan="7" className="p-8 text-center text-slate-400">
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
