import { lazy, Suspense, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Boxes,
  CalendarClock,
  ChevronRight,
  CircleDollarSign,
  PackagePlus,
  Plus,
  ShoppingCart,
} from "lucide-react";
import { PageHeading, StatCard } from "../../components/AppShell";
import { Layout } from "../../components/app/PageLayout";
import { MedicineModal } from "../../components/app/MedicineModal";
import { useApiData } from "../../hooks/useApiData";
import { ApiFeedback } from "../../components/app/ApiFeedback";
import { money } from "../../components/app/PageLayout";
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
      <PageHeading
        icon={Boxes}
        title="Dashboard"
        description="Review your inventory and sales at a glance."
        action={
          canChange && (
            <button className="btn-primary" onClick={() => setShow(true)}>
              <Plus size={18} />
              Add Medicine
            </button>
          )
        }
      />
      {feedback && (
        <p
          role="status"
          className="mb-4 rounded-lg bg-white p-3 text-sm text-brand-700"
        >
          {feedback}
        </p>
      )}
      <p className="mb-3 text-sm text-slate-600">Welcome, {name}.</p>
      <ApiFeedback request={request} loadingText="Loading dashboard…" />
      <div className="grid gap-3 min-[360px]:grid-cols-2 xl:grid-cols-4">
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
            tone="bg-sky-50 text-sky-600"
          />
        )}
        {canInventory && (
          <StatCard
            icon={AlertTriangle}
            title="Low Stock Items"
            to="/stock?status=low_stock"
            value={summary?.lowStockCount ?? "—"}
            note="Medicines below minimum stock"
            tone="bg-amber-50 text-amber-600"
          />
        )}
        {canInventory && (
          <StatCard
            icon={CalendarClock}
            title="Expiring Soon"
            to="/stock?status=expiring_soon"
            value={summary?.expiringSoonCount ?? "—"}
            note="Within the next 30 days"
            tone="bg-rose-50 text-rose-600"
          />
        )}
      </div>
      <div className="mt-7 grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        {canSales && (
          <section className="card p-6">
            <h2 className="font-bold">Weekly sales overview</h2>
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
                <p className="mt-2 text-sm text-slate-500">
                  No weekly sales recorded.
                </p>
              )
            )}
          </section>
        )}
        {(canChange || canSell || canInventory) && (
          <section className="card p-6">
            <h2 className="font-bold">Quick Actions</h2>
            <div className="mt-4 space-y-2">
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
                .map(([x, I, action]) => (
                  <button
                    key={x}
                    onClick={action}
                    className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-brand-50"
                  >
                    <I className="text-brand-600" size={19} />
                    <span className="font-medium">{x}</span>
                    <ChevronRight className="ml-auto" size={17} />
                  </button>
                ))}
            </div>
          </section>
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
