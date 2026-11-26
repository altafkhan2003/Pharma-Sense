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
import { exportCsv } from "../../services/export";
import { useApiPage } from "../../hooks/useApiData";
import { ApiFeedback, Pagination } from "../../components/app/ApiFeedback";
import { expiryView, fetchAllPages } from "../../services/records";
import { useCurrentUser } from "../../components/auth/Protected";
import { can } from "../../services/permissions";
import { useWrite } from "../../hooks/useWrite";

const labels = {
  expired: "Expired",
  week: "Due in 7 days",
  month: "Due in 8–30 days",
  safe: "Safe",
};
export function Expiry() {
  const user = useCurrentUser();
  const canChange = can(user, "inventory.change");
  const [query, setQuery] = useState("");
  const [state, setState] = useState("all");
  const [modal, setModal] = useState(false);
  const [feedback, setFeedback] = useState("");
  const navigate = useNavigate();
  const request = useApiPage("/expiry", { q: query.trim(), status: state });
  const rows = request.items.map(expiryView);
  const counts = request.data?.counts;
  const count = (key) => counts?.[key] ?? "—";
  const csv = useWrite();
  function download() {
    setFeedback("");
    csv.submit(
      async () => {
        const records = await fetchAllPages("/reports/expiry", {
          q: query.trim(),
          status: state,
        });
        const alerts = records.map(expiryView);
        exportCsv(
          "pharma-sense-expiry.csv",
          ["Medicine", "Brand", "Batch", "Expiry date", "Days left", "Status"],
          alerts.map((x) => [
            x.name,
            x.brand,
            x.batch,
            x.date,
            x.days,
            labels[x.state],
          ]),
        );
        return alerts.length;
      },
      (length) =>
        setFeedback(`CSV download started for ${length} expiry records.`),
    );
  }
  return (
    <Layout>
      <PageHeading
        icon={CalendarClock}
        title="Expiry Alerts"
        description="Review expiry dates for medicine batches."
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
          title="Due in 8–30 Days"
          value={count("month")}
          note="8 to 30 days"
        />
        <StatCard
          icon={AlertTriangle}
          title="Expiring Soon"
          value={request.data?.expiringSoonMedicineCount ?? "—"}
          note="medicines with a batch due within 30 days"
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
                ["month", "8–30 Days"],
                ["expiring_soon", "Expiring Soon"],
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
          <ApiFeedback request={request} loadingText="Loading expiry alerts…" />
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
                <tr key={x.id}>
                  <td className="table-cell font-semibold">{x.name}</td>
                  <td className="table-cell">{x.brand}</td>
                  <td className="table-cell">{x.batch}</td>
                  <td className="table-cell">{x.date}</td>
                  <td className="table-cell">{x.days}</td>
                  <td className="table-cell">{labels[x.state]}</td>
                </tr>
              ))}
              {!request.loading && !request.error && !rows.length && (
                <tr>
                  <td colSpan="6" className="p-8 text-center text-slate-500">
                    {query || state !== "all"
                      ? "No expiry records match. Clear filters to see all dates."
                      : "No medicines with expiry dates recorded yet."}
                  </td>
                </tr>
              )}
            </tbody>
          </Table>
          <Pagination request={request} />
        </section>
        <aside className="space-y-5">
          <section className="card space-y-3 p-5">
            <h2 className="font-bold">Quick Actions</h2>
            {canChange && (
              <button
                className="btn-secondary w-full"
                onClick={() => setModal(true)}
              >
                <Plus size={17} /> Add Medicine
              </button>
            )}
            <button
              className="btn-secondary w-full"
              onClick={() => navigate("/stock")}
            >
              View Stock
            </button>
            {can(user, "reports.view") && (
              <button
                className="btn-primary w-full"
                onClick={download}
                disabled={
                  csv.saving ||
                  !request.total ||
                  Boolean(request.error) ||
                  request.loading
                }
              >
                <FileText size={17} />{" "}
                {csv.saving ? "Preparing CSV…" : "Generate Expiry Report (CSV)"}
              </button>
            )}
            {csv.error && (
              <p role="alert" className="text-sm text-rose-700">
                {csv.error}
              </p>
            )}
            {feedback && (
              <p role="status" className="text-sm text-brand-700">
                {feedback}
              </p>
            )}
          </section>
        </aside>
      </div>
      {modal && canChange && (
        <MedicineModal
          canAdjust={can(user, "stock.adjust")}
          close={() => setModal(false)}
          onSaved={() => {
            request.refresh();
            setFeedback("Medicine saved.");
          }}
        />
      )}
    </Layout>
  );
}
