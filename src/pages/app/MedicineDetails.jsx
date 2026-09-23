import { ArrowLeft, Boxes } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { EmptyState, PageHeading } from "../../components/AppShell";
import { Layout, inventoryTone, money } from "../../components/app/PageLayout";
import { initializeInventory } from "../../services/inventory";

export function MedicineDetails() {
  const { medicineId } = useParams();
  const navigate = useNavigate();
  const medicine = initializeInventory().find((item) => item.id === medicineId);
  if (!medicine)
    return (
      <Layout>
        <PageHeading
          icon={Boxes}
          title="Medicine details"
          description="Review medicine information."
        />
        <EmptyState
          icon={Boxes}
          title="Medicine not found"
          message="This medicine is no longer available in local inventory."
        />
      </Layout>
    );
  return (
    <Layout>
      <PageHeading
        icon={Boxes}
        title={medicine.name}
        description={`${medicine.brand} · ${medicine.sku}`}
        action={
          <button className="btn-secondary" onClick={() => navigate("/stock")}>
            <ArrowLeft size={18} />
            Back to stock
          </button>
        }
      />
      <section className="card max-w-3xl p-6">
        <div className="flex items-center justify-between gap-4 border-b pb-5">
          <div>
            <p className="text-xs font-bold tracking-widest text-brand-600">
              MEDICINE DETAILS
            </p>
            <h2 className="mt-1 text-xl font-bold">{medicine.name}</h2>
          </div>
          <span className={`status ${inventoryTone[medicine.status]}`}>
            ● {medicine.status}
          </span>
        </div>
        <dl className="mt-6 grid gap-5 sm:grid-cols-2">
          {[
            ["Brand", medicine.brand],
            ["SKU", medicine.sku],
            ["Category", medicine.category],
            [
              "Available stock",
              `${medicine.stockQty.toLocaleString("en-IN")} ${medicine.unit}`,
            ],
            ["Minimum stock", `${medicine.minStock} ${medicine.unit}`],
            ["Unit price", money(medicine.price)],
            ["Batch number", medicine.batchNumber],
            [
              "Expiry date",
              medicine.expiryDate
                ? new Intl.DateTimeFormat("en-IN", {
                    month: "long",
                    year: "numeric",
                  }).format(new Date(`${medicine.expiryDate}T00:00:00`))
                : "Not recorded",
            ],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-slate-400">{label}</dt>
              <dd className="mt-1 font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </Layout>
  );
}
