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
import { getWeeklySales, getSales } from "../../services/sales";
import { initializeInventory, inventoryStatus } from "../../services/inventory";
import { inventoryExpiry } from "../../services/expiry";
import { money } from "../../components/app/PageLayout";

export function Dashboard() {
  const [show, setShow] = useState(false);
  const [feedback, setFeedback] = useState("");
  const navigate = useNavigate();
  const salesData = getWeeklySales();
  const inventory = initializeInventory();
  const expiry = inventoryExpiry(inventory);
  const sales = getSales();
  const name =
    JSON.parse(
      localStorage.getItem("pharmaSenseSession") || "{}",
    ).fullName?.split(" ")[0] || "User";
  return (
    <Layout>
      <PageHeading
        icon={Boxes}
        title="Dashboard"
        description="Review browser-local inventory and sales at a glance."
        action={
          <button className="btn-primary" onClick={() => setShow(true)}>
            <Plus size={18} />
            Add Medicine
          </button>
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
          Here's the overview of records in this browser.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={Boxes}
          title="Total Medicines"
          value={inventory.length}
          note="Medicine records"
        />
        <StatCard
          icon={CircleDollarSign}
          title="Local Sales"
          value={money(sales.reduce((sum, sale) => sum + sale.total, 0))}
          note="Recorded in this browser"
          tone="bg-sky-50 text-sky-600"
        />
        <StatCard
          icon={AlertTriangle}
          title="Low Stock Items"
          value={
            inventory.filter((x) => inventoryStatus(x) === "Low Stock").length
          }
          note="Medicines below minimum stock"
          tone="bg-amber-50 text-amber-600"
        />
        <StatCard
          icon={CalendarClock}
          title="Expiring Soon"
          value={
            expiry.filter((x) => x.state === "week" || x.state === "month")
              .length
          }
          note="Within the next 30 days"
          tone="bg-rose-50 text-rose-600"
        />
      </div>
      <div className="mt-7 grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <section className="card p-6">
          <h2 className="font-bold">Sample sales overview</h2>
          <p className="mt-1 text-sm text-slate-500">
            Demo weekly values for illustration; separate from local sales.
          </p>
          <SalesOverviewChart data={salesData} />
        </section>
        <section className="card p-6">
          <h2 className="font-bold">Quick Actions</h2>
          <div className="mt-4 space-y-2">
            {[
              ["Add Medicine", PackagePlus, () => setShow(true)],
              ["Create Invoice", ShoppingCart, () => navigate("/sales")],
              ["View Expiry Alerts", CalendarClock, () => navigate("/expiry")],
            ].map(([x, I, action]) => (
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
      </div>
      {show && (
        <MedicineModal
          close={() => setShow(false)}
          onSaved={() => setFeedback("Medicine saved in this browser.")}
        />
      )}
    </Layout>
  );
}
