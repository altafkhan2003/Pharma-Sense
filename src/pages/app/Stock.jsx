import { useState } from "react";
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
import {
  filterInventory,
  getInventory,
  initializeInventory,
} from "../../services/inventory";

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
                  <span className={`status ${inventoryTone[x.status]}`}>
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
