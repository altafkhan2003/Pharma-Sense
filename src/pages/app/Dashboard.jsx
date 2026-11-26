import { useState } from "react";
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
  TrendingUp,
} from "lucide-react";
import { PageHeading, StatCard } from "../../components/AppShell";
import { Layout } from "../../components/app/PageLayout";
import { MedicineModal } from "../../components/app/MedicineModal";
import { SalesOverviewChart } from "../../components/app/SalesOverviewChart";
import { useApiData } from "../../hooks/useApiData";
import { ApiFeedback } from "../../components/app/ApiFeedback";
import { money } from "../../components/app/PageLayout";
import { useCurrentUser } from "../../components/auth/Protected";
import { can } from "../../services/permissions";
import { identity } from "../../services/auth";

export function Dashboard() {
  const [show, setShow] = useState(false);
  const [feedback, setFeedback] = useState("");
  const navigate = useNavigate();
  const user = useCurrentUser();
  const canInventory = can(user, "inventory.view");
  const canSales = can(user, "sales.view");
  const canChange = canInventory && can(user, "inventory.change");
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
      <div className="mb-7 rounded-2xl bg-gradient-to-r from-brand-700 to-brand-500 p-6 text-white">
        <p className="text-xs font-bold tracking-widest text-brand-100">
          PHARMACY OVERVIEW
        </p>
        <h2 className="mt-2 text-2xl font-bold">Welcome, {name} 👋</h2>
        <p className="mt-1 text-brand-100">
          Here's the overview for your pharmacy.
        </p>
      </div>
      <ApiFeedback request={request} loadingText="Loading dashboard…" />
      <div
        className={`grid gap-4 sm:grid-cols-2 ${canInventory && canSales ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}
      >
        {canInventory && (
          <StatCard
            icon={Boxes}
            title="Total Medicines"
            value={summary?.totalMedicines ?? "—"}
            note="Medicine records"
          />
        )}
        {canSales && (
          <StatCard
            icon={CircleDollarSign}
            title="Sales"
            value={money(summary?.salesTotal)}
            note="Recorded sales"
            tone="bg-sky-50 text-sky-600"
          />
        )}
        {canInventory && (
          <>
            <StatCard
              icon={AlertTriangle}
              title="Low Stock Items"
              value={summary?.lowStockCount ?? "—"}
              note="Medicines below minimum stock"
              tone="bg-amber-50 text-amber-600"
            />
            <StatCard
              icon={CalendarClock}
              title="Expiring Soon"
              value={summary?.expiringSoonCount ?? "—"}
              note="Medicines with a batch due within 30 days"
              tone="bg-rose-50 text-rose-600"
            />
            <StatCard
              icon={AlertTriangle}
              title="Out of Stock"
              value={summary?.outOfStockCount ?? "—"}
              note="Medicines with zero sellable packs"
            />
          </>
        )}
      </div>
      <div className="mt-7 grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        {canSales && (
          <section className="card p-6">
            <h2 className="font-bold">Weekly sales overview</h2>
            {summary?.weeklySales?.length ? (
              <SalesOverviewChart data={summary.weeklySales} />
            ) : (
              summary && (
                <p className="mt-2 text-sm text-slate-500">
                  No weekly sales recorded.
                </p>
              )
            )}
          </section>
        )}
        {(canChange || can(user, "sales.create") || canInventory) && (
          <section className="card p-6">
            <h2 className="font-bold">Quick Actions</h2>
            <div className="mt-4 space-y-2">
              {[
                ["Add Medicine", PackagePlus, () => setShow(true), canChange],
                [
                  "Create Invoice",
                  ShoppingCart,
                  () => navigate("/sales"),
                  can(user, "sales.create"),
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
