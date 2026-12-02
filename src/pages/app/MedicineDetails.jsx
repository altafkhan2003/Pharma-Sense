import { useState } from "react";
import { ArrowLeft, Boxes } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { PageHeading } from "../../components/AppShell";
import {
  Layout,
  RecordFacts,
  SectionHeading,
  Table,
  InventoryStatuses,
  money,
} from "../../components/app/PageLayout";
import { StockAdjustmentDialog } from "../../components/app/StockAdjustmentDialog";
import { useCurrentUser } from "../../components/auth/Protected";
import { can } from "../../services/permissions";
import { useApiData, useApiPage } from "../../hooks/useApiData";
import { MedicineMaintenanceDialog } from "../../components/app/MedicineMaintenanceDialog";
import { ApiFeedback, Pagination } from "../../components/app/ApiFeedback";
import {
  displayDate,
  medicineView,
  recordPath,
  statusLabel,
} from "../../services/records";

export function MedicineDetails() {
  const user = useCurrentUser();
  const canChange = can(user, "inventory.change");
  const canAdjust = can(user, "stock.adjust");
  const [adjusting, setAdjusting] = useState(null);
  const [mode, setMode] = useState(null);
  const [feedback, setFeedback] = useState("");
  const { medicineId } = useParams();
  const navigate = useNavigate();
  const path = recordPath("medicines", medicineId);
  const request = useApiData(path);
  const batches = useApiData(request.data ? `${path}/batches` : null);
  const movements = useApiPage(
    request.data ? "/stock/movements" : null,
    { medicineId },
    10,
  );
  function refresh() {
    request.refresh();
    batches.refresh();
    movements.refresh();
  }
  const medicine = request.data ? medicineView(request.data) : null;
  const back = (
    <button className="btn-secondary" onClick={() => navigate("/stock")}>
      <ArrowLeft size={18} /> Back to stock
    </button>
  );
  if (!medicine) {
    return (
      <Layout>
        <PageHeading title="Medicine details" action={back} />
        {path ? (
          <ApiFeedback request={request} loadingText="Loading medicine…" />
        ) : (
          <p role="alert" className="api-error">
            Open a saved medicine from the stock page.
          </p>
        )}
      </Layout>
    );
  }
  return (
    <Layout>
      <PageHeading
        title={medicine.name}
        description={[medicine.brand, medicine.sku].filter(Boolean).join(" · ")}
        action={
          <>
            {back}
            {canChange && (
              <button
                className="btn-secondary"
                onClick={() => setMode("catalogue")}
              >
                Edit catalogue entry
              </button>
            )}
            {canChange && Boolean(medicine.isActive) && (
              <button className="btn-primary" onClick={() => setMode("batch")}>
                Add batch
              </button>
            )}
          </>
        }
      />
      {feedback && (
        <p role="status" className="mb-4 text-brand-700">
          {feedback}
        </p>
      )}
      <div className="split-layout">
        <section className="card space-y-4 p-4 sm:p-5">
          <SectionHeading
            icon={Boxes}
            title="Catalogue details"
            action={<InventoryStatuses statuses={medicine.statuses} />}
          />
          <RecordFacts
            items={[
              ["Brand", medicine.brand || "—"],
              ["SKU", medicine.sku],
              ["Category", medicine.category || "—"],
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
            ]}
          />
        </section>
        <section className="card p-4 sm:p-5">
          <SectionHeading icon={Boxes} title="Batches" />
          <ApiFeedback request={batches} loadingText="Loading batches…" />
          {batches.data?.items?.length ? (
            <ul className="mt-3 divide-y divide-slate-200 text-sm">
              {batches.data.items.map((batch) => (
                <li
                  key={batch.id}
                  className="space-y-2 break-words py-3 first:pt-0"
                >
                  <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 tabular-nums">
                    <strong>{batch.batchNumber}</strong>
                    <span>
                      {batch.quantityOnHand} packs · {batch.stockInBaseUnits}{" "}
                      {medicine.baseUnit || medicine.unit}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-slate-600">
                      Expires {displayDate(batch.expiryDate)}
                    </span>
                    {canAdjust && Boolean(medicine.isActive) && (
                      <button
                        className="btn-secondary"
                        onClick={() => setAdjusting(batch)}
                        aria-label={`Adjust stock for batch ${batch.batchNumber}`}
                      >
                        Adjust stock
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            batches.data && (
              <p className="mt-3 text-sm text-slate-600">
                No batches recorded.
              </p>
            )
          )}
        </section>
      </div>
      <section className="card mt-4 overflow-hidden">
        <div className="panel-toolbar">
          <SectionHeading title="Stock movement history" />
        </div>
        <ApiFeedback
          request={movements}
          loadingText="Loading stock movements…"
        />
        {movements.data &&
          (movements.items.length ? (
            <Table>
              <thead className="table-head">
                <tr>
                  {[
                    "Batch",
                    "Type",
                    "Quantity change",
                    "User",
                    "Timestamp",
                    "Reference",
                    "Reason",
                  ].map((label) => (
                    <th key={label} scope="col" className="px-4 py-3">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {movements.items.map((movement) => (
                  <tr key={movement.id}>
                    <td className="table-cell">{movement.batchNumber}</td>
                    <td className="table-cell">
                      {statusLabel(movement.movementType)}
                    </td>
                    <td className="table-cell">
                      {movement.quantityChange > 0 ? "+" : ""}
                      {movement.quantityChange} {movement.unit}
                    </td>
                    <td className="table-cell">
                      {movement.performedBy || "—"}
                    </td>
                    <td className="table-cell whitespace-nowrap">
                      {movement.createdAt}
                    </td>
                    <td className="table-cell">
                      {movement.referenceNumber ||
                        (movement.referenceType &&
                          statusLabel(movement.referenceType)) ||
                        "—"}
                      {!movement.referenceNumber &&
                        movement.referenceId != null &&
                        ` #${movement.referenceId}`}
                    </td>
                    <td className="table-cell">{movement.reason || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : (
            <p className="px-5 pb-5 text-sm text-slate-500">
              No stock movements recorded.
            </p>
          ))}
        <Pagination request={movements} />
      </section>
      {adjusting && canAdjust && (
        <StockAdjustmentDialog
          batch={adjusting}
          medicine={medicine}
          close={() => setAdjusting(null)}
          onSaved={() => {
            setAdjusting(null);
            setFeedback("Stock adjustment saved.");
            refresh();
          }}
        />
      )}
      {mode && canChange && (
        <MedicineMaintenanceDialog
          medicine={medicine}
          path={path}
          mode={mode}
          canAdjust={canAdjust}
          close={() => setMode(null)}
          onSaved={() => {
            setFeedback(
              mode === "catalogue" ? "Catalogue entry saved." : "Batch saved.",
            );
            setMode(null);
            refresh();
          }}
        />
      )}
    </Layout>
  );
}
