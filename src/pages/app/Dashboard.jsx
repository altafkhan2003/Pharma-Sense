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
  PackagePlus,
  Plus,
  ShoppingCart,
} from "lucide-react";
import { StatCard } from "../../components/AppShell";
import { Layout, money, SectionHeading } from "../../components/app/PageLayout";
import { PharmacyArtwork } from "../../components/auth/PharmacyArtwork";
import { MedicineModal } from "../../components/app/MedicineModal";
import { useApiData } from "../../hooks/useApiData";
import { ApiFeedback } from "../../components/app/ApiFeedback";
import { useCurrentUser } from "../../components/auth/Protected";
import { can } from "../../services/permissions";
import { identity } from "../../services/auth";

const SalesOverviewChart = lazy(
  () => import("../../components/app/SalesOverviewChart"),
);

export function Dashboard() {
  const [show, setShow] = useState(false);
  const [feedback, setFeedback] = useState("");
  const navigate = useNavigate();
  const user = useCurrentUser();
  const canInventory = can(user, "inventory.view");
  const canSales = can(user, "sales.view");
  const canChange = canInventory && can(user, "inventory.change");
  const canSell = can(user, "sales.create");
  const request = useApiData(
    "/dashboard/summary",
    `${canInventory}:${canSales}`,
  );
  const summary = request.data;
  const { firstName: name } = identity(user);
  return (
    <Layout>
      <header className="pharmacy-banner dashboard-banner mb-4">
        <div className="min-w-0">
          <h1>Welcome back, {name}!</h1>
          <p className="mt-2">Review your inventory and sales at a glance.</p>
          {canChange && (
            <button className="btn-primary mt-3" onClick={() => setShow(true)}>
              <Plus size={18} aria-hidden="true" />
              Add Medicine
            </button>
          )}
        </div>
        <PharmacyArtwork />
      </header>
      {feedback && (
        <p
          role="status"
          className="mb-4 rounded-lg bg-white p-3 text-sm text-brand-700"
        >
          {feedback}
        </p>
      )}
      <ApiFeedback request={request} loadingText="Loading dashboard…" />
      <div className="metric-grid">
        {canInventory && (
          <StatCard
            icon={Boxes}
            title="Total Medicines"
            to="/stock"
            value={summary?.totalMedicines ?? "—"}
            note="Medicine records"
          />
        )}
        {canSales && (
          <StatCard
            icon={CircleDollarSign}
            title="Sales"
            to="/sales"
            value={money(summary?.salesTotal)}
            note="Recorded sales"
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
            to="/stock?status=expiring_soon"
            value={summary?.expiringSoonCount ?? "—"}
            note="Within 30 days"
            tone="bg-rose-50 text-rose-600"
          />
        )}
      </div>
      <div
        className={`mt-4 ${canSales && (canInventory || canSell) ? "split-layout" : "grid gap-4"}`}
      >
        {canSales && (
          <section className="card p-4 sm:p-5">
            <SectionHeading icon={BarChart3} title="Weekly sales overview" />
            {summary?.weeklySales?.length ? (
              <Suspense
                fallback={
                  <p role="status" className="loading-state h-56">
                    Loading sales chart…
                  </p>
                }
              >
                <SalesOverviewChart data={summary.weeklySales} />
              </Suspense>
            ) : (
              summary && (
                <p className="mt-4 grid h-32 place-items-center rounded-lg bg-slate-50 px-4 text-center text-sm text-slate-600 sm:h-48">
                  No weekly sales recorded.
                </p>
              )
            )}
          </section>
        )}
        {(canInventory || canSell) && (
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
                  ["Add Medicine", PackagePlus, () => setShow(true), canChange],
                  [
                    "Create Invoice",
                    ShoppingCart,
                    () => navigate("/sales"),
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
      {show && canChange && (
        <MedicineModal
          canAdjust={can(user, "stock.adjust")}
          close={() => setShow(false)}
          onSaved={() => {
            request.refresh();
            setFeedback("Medicine saved.");
          }}
        />
      )}
    </Layout>
  );
}
