import { lazy, Suspense, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Boxes,
  BarChart3,
  Zap,
  CalendarClock,
  ChevronRight,
  CircleDollarSign,
  ClipboardList,
  ShoppingCart,
} from "lucide-react";
import { StatCard } from "../../components/AppShell";
import { Layout, money, SectionHeading } from "../../components/app/PageLayout";
import { PharmacyArtwork } from "../../components/auth/PharmacyArtwork";
import { queryPath, useApiData } from "../../hooks/useApiData";
import { ApiFeedback } from "../../components/app/ApiFeedback";
import { useCurrentUser } from "../../components/auth/Protected";
import { can } from "../../services/permissions";
import { identity } from "../../services/auth";

const SalesOverviewChart = lazy(
  () => import("../../components/app/SalesOverviewChart"),
);

export function Dashboard() {
  const [days, setDays] = useState("7");
  const [selectedMetric, setMetric] = useState("sales");
  const navigate = useNavigate();
  const user = useCurrentUser();
  const canInventory = can(user, "inventory.view");
  const canSales = can(user, "sales.view");
  const canOrders = can(user, "orders.view");
  const canSell = can(user, "sales.create");
  const request = useApiData(
    "/dashboard/summary",
    `${canInventory}:${canSales}`,
  );
  const summary = request.data;
  const metrics = [
    ["sales", "Gross invoiced sales", canSales],
    ["invoices", "Invoice count", canSales],
    ["movements", "Stock movement count", canInventory],
  ].filter(([, , allowed]) => allowed);
  const [metric, metricLabel] =
    metrics.find(([key]) => key === selectedMetric) || metrics[0] || [];
  const chart = useApiData(
    metric ? queryPath("/dashboard/summary", { days, metric }) : null,
    `${canInventory}:${canSales}`,
  );
  const { firstName: name } = identity(user);
  return (
    <Layout>
      <header className="pharmacy-banner dashboard-banner mb-4">
        <div className="min-w-0">
          <h1>Welcome back, {name}!</h1>
          <p className="mt-2">Review your inventory and sales at a glance.</p>
        </div>
        <PharmacyArtwork />
      </header>
      <ApiFeedback request={request} loadingText="Loading dashboard…" />
      <div className="metric-grid">
        {canInventory && (
          <StatCard
            icon={Boxes}
            title="Medicines in stock"
            to="/stock?status=in_stock"
            value={summary?.inStockCount ?? "—"}
            note="Unexpired packs or stock eligible for loose sale"
          />
        )}
        {canSales && (
          <StatCard
            icon={CircleDollarSign}
            title="Gross invoiced sales"
            to="/sales"
            value={money(summary?.salesTotal)}
            note="Invoice totals, including unpaid Credit"
            tone="bg-emerald-50 text-emerald-700"
          />
        )}
        {canInventory && (
          <StatCard
            icon={AlertTriangle}
            title="Low Stock Items"
            to="/stock?status=low_stock"
            value={summary?.lowStockCount ?? "—"}
            note="Below minimum"
            tone="bg-amber-50 text-amber-600"
          />
        )}
        {canInventory && (
          <StatCard
            icon={CalendarClock}
            title="Expiring Soon"
            to="/expiry?status=expiring_soon"
            value={summary?.expiringSoonCount ?? "—"}
            note="Distinct medicines with batches due within 30 days"
            tone="bg-rose-50 text-rose-600"
          />
        )}
      </div>
      <div
        className={`mt-4 ${metric && (canInventory || canSell || canOrders) ? "split-layout" : "grid gap-4"}`}
      >
        {metric && (
          <section className="card p-4 sm:p-5">
            <SectionHeading icon={BarChart3} title="Activity overview" />
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">
                Date range
                <select
                  className="input mt-1"
                  value={days}
                  onChange={(event) => setDays(event.target.value)}
                >
                  {["7", "30", "90"].map((day) => (
                    <option key={day} value={day}>
                      Last {day} days
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                Metric
                <select
                  className="input mt-1"
                  value={metric}
                  onChange={(event) => setMetric(event.target.value)}
                >
                  {metrics.map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <ApiFeedback request={chart} loadingText="Loading activity…" />
            {chart.data?.chart && (
              <Suspense
                fallback={
                  <p role="status" className="loading-state h-56">
                    Loading chart…
                  </p>
                }
              >
                <SalesOverviewChart
                  data={chart.data.chart}
                  label={metricLabel}
                  currency={metric === "sales"}
                />
              </Suspense>
            )}
          </section>
        )}
        {(canInventory || canSell || canOrders) && (
          <aside className="grid min-w-0 gap-4">
            {canInventory && (
              <section className="card p-4 sm:p-5">
                <SectionHeading icon={AlertTriangle} title="Inventory alerts" />
                <div className="mt-3 space-y-2">
                  {[
                    [
                      AlertTriangle,
                      summary?.lowStockCount === 1
                        ? "low-stock medicine"
                        : "low-stock medicines",
                      summary?.lowStockCount,
                      "low_stock",
                    ],
                    [
                      CalendarClock,
                      summary?.expiringSoonCount === 1
                        ? "medicine expiring soon"
                        : "medicines expiring soon",
                      summary?.expiringSoonCount,
                      "expiring_soon",
                    ],
                  ].map(([Icon, label, count, status]) => (
                    <Link
                      className="dashboard-shortcut"
                      key={status}
                      to={`/stock?status=${status}`}
                    >
                      <Icon
                        size={17}
                        className="text-brand-600"
                        aria-hidden="true"
                      />
                      <span>
                        <b className="tabular-nums">{count ?? "—"}</b> {label}
                      </span>
                      <ChevronRight
                        className="ml-auto text-brand-600"
                        size={16}
                        aria-hidden="true"
                      />
                    </Link>
                  ))}
                </div>
              </section>
            )}
            <section className="card p-4 sm:p-5">
              <SectionHeading icon={Zap} title="Quick Actions" />
              <div className="mt-3 space-y-2">
                {[
                  [
                    "Check Orders",
                    ClipboardList,
                    () => navigate("/orders"),
                    canOrders,
                  ],
                  [
                    "Create Invoice",
                    ShoppingCart,
                    () => navigate("/sales?new=1"),
                    canSell,
                  ],
                  [
                    "View Expiry Alerts",
                    CalendarClock,
                    () => navigate("/expiry"),
                    canInventory,
                  ],
                ]
                  .filter((entry) => entry[3])
                  .map(([label, Icon, action]) => (
                    <button
                      key={label}
                      onClick={action}
                      className="dashboard-shortcut"
                    >
                      <Icon
                        className="text-brand-600"
                        size={17}
                        aria-hidden="true"
                      />
                      <span>{label}</span>
                      <ChevronRight
                        className="ml-auto text-brand-600"
                        size={16}
                        aria-hidden="true"
                      />
                    </button>
                  ))}
              </div>
            </section>
          </aside>
        )}
      </div>
    </Layout>
  );
}
