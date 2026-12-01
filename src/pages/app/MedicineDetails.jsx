import { useState } from "react";
import { ArrowLeft, Boxes } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { PageHeading } from "../../components/AppShell";
import { Layout, inventoryTone, money } from "../../components/app/PageLayout";
import { useApiData } from "../../hooks/useApiData";
import { MedicineMaintenanceDialog } from "../../components/app/MedicineMaintenanceDialog";
import { ApiFeedback } from "../../components/app/ApiFeedback";
import { displayDate, medicineView, recordPath } from "../../services/records";

export function MedicineDetails() {
  const [mode, setMode] = useState(null);
  const [feedback, setFeedback] = useState("");
  const { medicineId } = useParams();
  const navigate = useNavigate();
  const path = recordPath("medicines", medicineId);
  const request = useApiData(path);
  const batches = useApiData(request.data ? `${path}/batches` : null);
  const medicine = request.data ? medicineView(request.data) : null;
  const back = (
    <button className="btn-secondary" onClick={() => navigate("/stock")}>
      <ArrowLeft size={18} /> Back to stock
    </button>
  );
  if (!medicine) {
    return (
      <Layout>
        <PageHeading icon={Boxes} title="Medicine details" action={back} />
        {path ? (
          <ApiFeedback request={request} loadingText="Loading medicine…" />
        ) : (
          <p role="alert" className="p-3 text-sm text-rose-700">
            Open a saved medicine from the stock page.
          </p>
        )}
      </Layout>
    );
  }
  return (
    <Layout>
      <PageHeading
        icon={Boxes}
        title={medicine.name}
        description={`${medicine.brand} · ${medicine.sku}`}
        action={back}
      />
      {feedback && (
        <p role="status" className="mb-4 text-sm text-brand-700">
          {feedback}
        </p>
      )}
      <div className="mb-4 flex flex-wrap gap-2">
        <button className="btn-secondary" onClick={() => setMode("catalogue")}>
          Edit catalogue entry
        </button>
        <button className="btn-primary" onClick={() => setMode("batch")}>
          Add batch
        </button>
      </div>
      <section className="card max-w-3xl p-6">
        <div className="flex items-center justify-between gap-4 border-b pb-5">
          <div>
            <p className="text-xs font-bold tracking-widest text-brand-600">
              MEDICINE DETAILS
            </p>
            <h2 className="mt-1 text-xl font-bold">{medicine.name}</h2>
          </div>
          <span
            className={`status ${inventoryTone[medicine.statusLabel] || ""}`}
          >
            ● {medicine.statusLabel}
          </span>
        </div>
        <dl className="mt-6 grid gap-5 sm:grid-cols-2">
          {[
            ["Brand", medicine.brand],
            ["SKU", medicine.sku],
            ["Category", medicine.category],
            [
              "Available stock",
              medicine.stockQty == null
                ? "—"
                : `${medicine.stockQty.toLocaleString("en-IN")} ${medicine.unit}`,
            ],
            ["Type", medicine.dosageForm || medicine.unit],
            ["Package quantity", medicine.packageQuantity ?? "—"],
            ["Selling price per pack", money(medicine.price)],
            [
              "GST rate",
              medicine.gstRate == null
                ? "Requires verification"
                : `${medicine.gstRate}%`,
            ],
            [
              "Total price",
              money(
                medicine.price == null || medicine.stockQty == null
                  ? null
                  : medicine.price * medicine.stockQty,
              ),
            ],
            ["Batch number", medicine.batchNumber || "—"],
            ["Expiry date", displayDate(medicine.expiryDate)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-slate-400">{label}</dt>
              <dd className="mt-1 font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-6 border-t pt-5">
          <h3 className="font-bold">Batches</h3>
          <ApiFeedback request={batches} loadingText="Loading batches…" />
          {batches.data?.items?.length ? (
            <ul className="mt-3 space-y-2 text-sm">
              {batches.data.items.map((batch) => (
                <li
                  key={batch.id}
                  className="flex flex-wrap justify-between gap-2"
                >
                  <strong>{batch.batchNumber}</strong>
                  <span>Expires {displayDate(batch.expiryDate)}</span>
                  <span>
                    {batch.quantityOnHand} {medicine.unit}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            batches.data && (
              <p className="mt-3 text-sm text-slate-500">
                No batches recorded.
              </p>
            )
          )}
        </div>
      </section>
      {mode && (
        <MedicineMaintenanceDialog
          medicine={medicine}
          path={path}
          mode={mode}
          close={() => setMode(null)}
          onSaved={() => {
            setFeedback(
              mode === "catalogue" ? "Catalogue entry saved." : "Batch saved.",
            );
            setMode(null);
            request.refresh();
            batches.refresh();
          }}
        />
      )}
    </Layout>
  );
}
