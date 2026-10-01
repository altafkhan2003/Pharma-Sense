import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Boxes,
  CalendarClock,
  FileText,
  Plus,
  Search,
} from "lucide-react";
import { PageHeading, StatCard } from "../../components/AppShell";
import { Layout, Table } from "../../components/app/PageLayout";
import { MedicineModal } from "../../components/app/MedicineModal";
import { filterExpiry, inventoryExpiry } from "../../services/expiry";
import { initializeInventory } from "../../services/inventory";
import { exportCsv } from "../../services/export";
const labels = {
  expired: "Expired",
  week: "Due in 7 days",
  month: "Due in 30 days",
  safe: "Safe",
};
export function Expiry() {
  const [query, setQuery] = useState("");
  const [state, setState] = useState("all");
  const [modal, setModal] = useState(false);
  const [version, setVersion] = useState(0);
  const [feedback, setFeedback] = useState("");
  const navigate = useNavigate();
  const alerts = inventoryExpiry(initializeInventory());
  const rows = filterExpiry(alerts, query, state);
  const count = (type) => alerts.filter((x) => x.state === type).length;
  function download() {
    try {
      exportCsv(
        "pharma-sense-expiry.csv",
        ["Medicine", "Brand", "Batch", "Expiry date", "Days left", "Status"],
        rows.map((x) => [
          x.name,
          x.brand,
          x.batch,
          x.date,
          x.days,
          labels[x.state],
        ]),
      );
      setFeedback(
        `CSV download started for ${rows.length} visible expiry records.`,
      );
    } catch {
      setFeedback("Could not prepare the expiry CSV. Please try again.");
    }
  }
  return (
    <Layout>
      <PageHeading
        icon={CalendarClock}
        title="Expiry Alerts"
        description="Review expiry dates in browser inventory, including sample medicines."
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={AlertTriangle}
          title="Expired"
          value={count("expired")}
          note="past their expiry date"
          tone="bg-rose-50 text-rose-600"
        />
        <StatCard
          icon={CalendarClock}
          title="Due in 7 Days"
          value={count("week")}
          note="within 7 days"
          tone="bg-amber-50 text-amber-600"
        />
        <StatCard
          icon={Boxes}
          title="Due in 30 Days"
          value={count("month")}
          note="8 to 30 days"
        />
        <StatCard
          icon={AlertTriangle}
          title="Total At Risk"
          value={count("expired") + count("week") + count("month")}
          note="expired or due within 30 days"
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
                ["safe", "Safe"],
              ].map(([value, label]) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={state === value}
                  onClick={() => setState(value)}
                  className={`rounded-lg px-3 py-2 text-sm font-medium ${state === value ? "bg-brand-50 text-brand-700" : "text-slate-500"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="relative max-w-md">
              <span className="sr-only">Search expiry records</span>
              <Search
                className="absolute left-3 top-2.5 text-slate-400"
                size={18}
              />
              <input
                className="input pl-9"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search medicine, brand or batch..."
              />
            </label>
            {(query || state !== "all") && (
              <button
                className="self-start text-sm font-semibold text-brand-700"
                onClick={() => {
                  setQuery("");
                  setState("all");
                }}
              >
                Clear filters
              </button>
            )}
          </div>
          <Table>
            <thead className="table-head">
              <tr>
                {[
                  "Medicine",
                  "Brand",
                  "Batch",
                  "Expiry date",
                  "Days left",
                  "Status",
                ].map((x) => (
                  <th scope="col" className="px-4 py-3" key={x}>
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
                <tr key={`${x.batch}-${x.name}`}>
                  <td className="table-cell font-semibold">{x.name}</td>
                  <td className="table-cell">{x.brand}</td>
                  <td className="table-cell">{x.batch}</td>
                  <td className="table-cell">{x.date}</td>
                  <td className="table-cell">{x.days}</td>
                  <td className="table-cell">{labels[x.state]}</td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan="6" className="p-8 text-center text-slate-500">
                    {alerts.length
                      ? "No expiry records match. Clear filters to see all dates."
                      : "No medicines with expiry dates recorded yet."}
                  </td>
                </tr>
              )}
            </tbody>
          </Table>
          <p className="p-4 text-sm text-slate-500">
            Showing {rows.length} of {alerts.length} dated medicines
          </p>
        </section>
        <aside className="space-y-5">
          <section className="card space-y-3 p-5">
            <h2 className="font-bold">Quick Actions</h2>
            <button
              className="btn-secondary w-full"
              onClick={() => setModal(true)}
            >
              <Plus size={17} /> Add Medicine
            </button>
            <button
              className="btn-secondary w-full"
              onClick={() => navigate("/stock")}
            >
              Update Stock
            </button>
            <button
              className="btn-primary w-full"
              onClick={download}
              disabled={!rows.length}
            >
              <FileText size={17} /> Generate Expiry Report (CSV)
            </button>
            {feedback && (
              <p role="status" className="text-sm text-brand-700">
                {feedback}
              </p>
            )}
          </section>
        </aside>
      </div>
      {modal && (
        <MedicineModal
          close={() => setModal(false)}
          onSaved={() => {
            setVersion(version + 1);
            setFeedback(
              "Medicine saved in this browser; expiry counts updated.",
            );
          }}
        />
      )}
    </Layout>
  );
}
