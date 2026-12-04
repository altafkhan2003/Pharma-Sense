import { stockQuantity } from "../../services/records";
import { FilterBar } from "../../components/app/FilterBar";
import { useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  AlertTriangle,
  Boxes,
  CalendarClock,
  FileText,
  Zap,
} from "lucide-react";
import { PageHeading, StatCard } from "../../components/AppShell";
import { Layout, SectionHeading, Table } from "../../components/app/PageLayout";
import { exportCsv } from "../../services/export";
import { useApiPage } from "../../hooks/useApiData";
import { ApiFeedback, Pagination } from "../../components/app/ApiFeedback";
import { expiryView, fetchReportSnapshot } from "../../services/records";
import { useCurrentUser } from "../../components/auth/Protected";
import { can } from "../../services/permissions";
import { useWrite } from "../../hooks/useWrite";

const labels = {
  expired: "Expired",
  held: "Held",
  week: "Due in 7 days",
  month: "Due in 8–30 days",
  safe: "Safe",
};
const expiryTone = {
  expired: "bg-rose-50 text-rose-700",
  held: "bg-amber-50 text-amber-900",
  week: "bg-orange-50 text-orange-700",
  month: "bg-amber-50 text-amber-700",
  safe: "bg-emerald-50 text-emerald-700",
};
const statusFilters = [
  ["all", "All"],
  ["expired", "Expired"],
  ["held", "Held batches"],
  ["week", "7 Days"],
  ["month", "8–30 Days"],
  ["expiring_soon", "Expiring Soon"],
  ["safe", "Safe"],
];

export function Expiry() {
  const user = useCurrentUser();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const requested = Number(params.get("page") ?? 1);
  const page =
    Number.isInteger(requested) && requested >= 1 && requested <= 50001
      ? requested
      : 1;

  function updateView(values, replace = false) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [name, value] of Object.entries(values)) {
          if (value) next.set(name, value);
          else next.delete(name);
        }
        return next;
      },
      { replace },
    );
  }
  const status = params.get("status");
  const state = statusFilters.some(([key]) => key === status) ? status : "all";
  const [feedback, setFeedback] = useState("");
  const navigate = useNavigate();
  const request = useApiPage(
    "/expiry",
    { q: query.trim(), status: state },
    20,
    {
      page,
      setPage: (next) => updateView({ page: next === 1 ? null : next }),
    },
  );
  const rows = request.items.map(expiryView);
  const counts = request.data?.counts;
  const count = (key) => counts?.[key] ?? "—";
  const csv = useWrite();
  function download() {
    setFeedback("");
    csv.submit(
      async () => {
        const records = await fetchReportSnapshot("/reports/expiry", {
          q: query.trim(),
          status: state,
        });
        const alerts = records.map(expiryView);
        exportCsv(
          "pharma-sense-expiry.csv",
          [
            "Medicine",
            "Brand",
            "Batch",
            "Expiry date",
            "Days left",
            "Pack quantity",
            "Pack unit",
            "Loose quantity",
            "Base unit",
            "Status",
          ],
          alerts.map((x) => [
            x.name,
            x.brand,
            x.batch,
            x.date,
            x.days,
            x.quantityOnHand,
            x.packageUnit,
            x.looseQuantity,
            x.baseUnit,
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
        title="Expiry Alerts"
        description="Review expiry dates for medicine batches."
      />
      <div className="mb-4 metric-grid">
        <StatCard
          icon={AlertTriangle}
          title="Expired"
          value={count("expired")}
          note="Batches past expiry"
          tone="bg-rose-50 text-rose-600"
        />
        <StatCard
          icon={CalendarClock}
          title="Due in 7 Days"
          value={count("week")}
          note="Batches due within 7 days"
          tone="bg-amber-50 text-amber-600"
        />
        <StatCard
          icon={Boxes}
          title="Due in 8–30 Days"
          value={count("month")}
          note="Batches due in 8–30 days"
        />
        <StatCard
          icon={AlertTriangle}
          title="Expiring Soon"
          value={request.data?.expiringSoonMedicineCount ?? "—"}
          note="Distinct medicines due within 30 days"
          tone="bg-violet-50 text-violet-700"
        />
      </div>
      <div className="split-layout">
        <section className="card overflow-hidden">
          <div className="panel-toolbar">
            <SectionHeading title="Batch expiry" />
            <FilterBar
              searchLabel="Search expiry records"
              placeholder="Search medicine, brand or batch…"
              query={query}
              setQuery={(next) => updateView({ q: next, page: null }, true)}
              options={statusFilters}
              value={state}
              onClear={() => updateView({ status: null, q: null, page: null })}
              onChange={(next) =>
                updateView({ status: next === "all" ? null : next, page: null })
              }
            />
          </div>
          <ApiFeedback request={request} loadingText="Loading expiry alerts…" />
          <Table label="Batch expiry table">
            <thead className="table-head">
              <tr>
                {[
                  "Medicine and batch",
                  "Brand",
                  "Expiry date",
                  "Days left",
                  "Stock",
                  "Status",
                ].map((x) => (
                  <th scope="col" key={x}>
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((x) => (
                <tr className="stock-activity-row" key={x.id}>
                  <td className="table-cell font-semibold">
                    <Link
                      className="workspace-link"
                      aria-label={`${x.name}, batch ${x.batch}`}
                      to={`/stock/${x.medicineId}?batch=${x.id}`}
                      state={{ expirySearch: location.search }}
                    >
                      {x.name}
                      <span className="block text-xs font-normal">
                        {x.batch}
                      </span>
                    </Link>
                  </td>
                  <td className="table-cell">{x.brand}</td>
                  <td className="table-cell">{x.date}</td>
                  <td className="table-cell">{x.days}</td>
                  <td className="table-cell">{stockQuantity(x)}</td>
                  <td className="table-cell">
                    <span className={`status ${expiryTone[x.state] || ""}`}>
                      {labels[x.state] || "—"}
                    </span>
                  </td>
                </tr>
              ))}
              {!request.loading && !request.error && !rows.length && (
                <tr>
                  <td colSpan="6" className="empty-message">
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
            <SectionHeading icon={Zap} title="Quick Actions" />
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
    </Layout>
  );
}
