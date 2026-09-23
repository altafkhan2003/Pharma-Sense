import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Boxes,
  CalendarClock,
  ChevronRight,
  FileText,
  Plus,
  Search,
} from "lucide-react";
import { PageHeading, StatCard } from "../../components/AppShell";
import { Layout, Table } from "../../components/app/PageLayout";
import { MedicineModal } from "../../components/app/MedicineModal";
import { expiryAlerts, filterExpiry } from "../../services/expiry";

export function Expiry() {
  const [query, setQuery] = useState("");
  const [state, setState] = useState("all");
  const [report, setReport] = useState(false);
  const [medicineModal, setMedicineModal] = useState(false);
  const navigate = useNavigate();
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
            {[
              ["Add Medicine", () => setMedicineModal(true)],
              ["Update Stock", () => navigate("/stock")],
              [
                "View All Expiry Alerts",
                () => {
                  setQuery("");
                  setState("all");
                },
              ],
            ].map(([x, action]) => (
              <button
                onClick={action}
                className="flex w-full items-center gap-2 border-b py-4 text-left text-sm font-medium"
                key={x}
              >
                <Plus size={17} className="text-brand-600" />
                {x}
                <ChevronRight className="ml-auto" size={16} />
              </button>
            ))}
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
      {medicineModal && <MedicineModal close={() => setMedicineModal(false)} />}
    </Layout>
  );
}
