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
import { getWeeklySales } from "../../services/sales";

export function Dashboard() {
  const [show, setShow] = useState(false);
  const navigate = useNavigate();
  const salesData = getWeeklySales();
  const name =
    JSON.parse(
      localStorage.getItem("pharmaSenseSession") || "{}",
    ).fullName?.split(" ")[0] || "User";
  return (
    <Layout>
      <PageHeading
        icon={Boxes}
        title="Dashboard"
        description="Welcome back! Here's what's happening today."
        action={
          <button className="btn-primary" onClick={() => setShow(true)}>
            <Plus size={18} />
            Add Medicine
          </button>
        }
      />
      <div className="mb-7 rounded-2xl bg-gradient-to-r from-brand-700 to-brand-500 p-6 text-white">
        <p className="text-xs font-bold tracking-widest text-brand-100">
          PHARMACY OVERVIEW
        </p>
        <h2 className="mt-2 text-2xl font-bold">Good evening, {name} 👋</h2>
        <p className="mt-1 text-brand-100">
          Here's your pharmacy overview for today.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={Boxes}
          title="Total Medicines"
          value="1,524"
          note="Compared to last month"
        />
        <StatCard
          icon={CircleDollarSign}
          title="Today's Sales"
          value="₹24,680"
          note="Compared to yesterday"
          tone="bg-sky-50 text-sky-600"
        />
        <StatCard
          icon={AlertTriangle}
          title="Low Stock Items"
          value="18"
          note="Medicines below minimum stock"
          tone="bg-amber-50 text-amber-600"
        />
        <StatCard
          icon={CalendarClock}
          title="Expiring Soon"
          value="32"
          note="Within the next 30 days"
          tone="bg-rose-50 text-rose-600"
        />
      </div>
      <div className="mt-7 grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <section className="card p-6">
          <h2 className="font-bold">Sales Overview</h2>
          <p className="mt-1 text-sm text-slate-500">
            Track your sales performance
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
      {show && <MedicineModal close={() => setShow(false)} />}
    </Layout>
  );
}
