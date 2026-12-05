import { stockQuantity } from "../../services/records";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Boxes } from "lucide-react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { PageHeading } from "../../components/AppShell";
import {
  Layout,
  RecordFacts,
  SectionHeading,
  Table,
  InventoryStatuses,
  money,
} from "../../components/app/PageLayout";
import { MedicineIdentityDialog } from "../../components/app/MedicineIdentityDialog";
import { BatchQualityDialog } from "../../components/app/BatchQualityDialog";
import { StockAdjustmentDialog } from "../../components/app/StockAdjustmentDialog";
import { useCurrentUser } from "../../components/auth/Protected";
import { can } from "../../services/permissions";
import { useApiData, useApiPage } from "../../hooks/useApiData";
import { MedicineMaintenanceDialog } from "../../components/app/MedicineMaintenanceDialog";
import { Dialog, DialogHeading } from "../../components/app/Dialog";
import { useWrite } from "../../hooks/useWrite";
import { apiRequest } from "../../services/api";
import { ApiFeedback, Pagination } from "../../components/app/ApiFeedback";
import {
  displayDate,
  displayEventTimestamp,
  medicinePack,
  medicineView,
  recordPath,
  statusLabel,
} from "../../services/records";

export function MedicineDetails() {
  const user = useCurrentUser();
  const canChange = can(user, "inventory.change");
  const canAdjust = can(user, "stock.adjust");
  const owner = user?.role === "owner";
  const [pricing, setPricing] = useState(null);
  const reactivation = useWrite();
  const [identityOpen, setIdentityOpen] = useState(false);
  const [quality, setQuality] = useState(null);
  const [adjusting, setAdjusting] = useState(null);
  const [mode, setMode] = useState(null);
  const [feedback, setFeedback] = useState("");
  const { medicineId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const batchTarget = params.get("batch");
  const expirySearch = location.state?.expirySearch;
  const batchFocus = useRef(null);
  const lastFocused = useRef(null);
  const path = recordPath("medicines", medicineId);
  const request = useApiData(path);
  const batches = useApiData(request.data ? `${path}/batches` : null);
  const selectedBatch = batches.data?.items.find(
    (batch) => String(batch.id) === batchTarget,
  );
  const movements = useApiPage(
    request.data && (!batchTarget || batches.data) ? "/stock/movements" : null,
    { medicineId, batchId: selectedBatch?.id },
    10,
  );
  useEffect(() => {
    if (!batchFocus.current || lastFocused.current === batchTarget) return;
    lastFocused.current = batchTarget;
    batchFocus.current.scrollIntoView({ block: "center", behavior: "auto" });
    batchFocus.current.focus({ preventScroll: true });
  }, [batchTarget, batches.data]);

  function refresh() {
    request.refresh();
    batches.refresh();
    movements.refresh();
  }
  const medicine = request.data ? medicineView(request.data) : null;
  const back = (
    <button
      className="btn-secondary"
      onClick={() =>
        navigate(
          expirySearch !== undefined ? `/expiry${expirySearch}` : "/stock",
        )
      }
    >
      <ArrowLeft size={18} />{" "}
      {expirySearch !== undefined ? "Back to expiry alerts" : "Back to stock"}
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
            {owner && !medicine.isActive && (
              <button
                className="btn-primary"
                disabled={reactivation.saving}
                onClick={() =>
                  reactivation.submit(
                    () => apiRequest(`${path}/reactivate`, { method: "POST" }),
                    () => {
                      setFeedback("Medicine reactivated.");
                      refresh();
                    },
                  )
                }
              >
                Reactivate medicine
              </button>
            )}
            {owner && user.phase5Enabled && (
              <button
                className="btn-secondary"
                onClick={() => setIdentityOpen(true)}
              >
                Review medicine identity
              </button>
            )}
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
      {reactivation.error && (
        <p role="alert" className="api-error">
          {reactivation.error}
        </p>
      )}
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
              ["Available stock", stockQuantity(medicine)],
              ["Type", medicine.dosageForm || medicine.unit],
              ["Pack", medicinePack(medicine) || "—"],
              ...(medicine.strength ? [["Strength", medicine.strength]] : []),
              ...(medicine.activeIngredient
                ? [["Active ingredient", medicine.activeIngredient]]
                : []),
              ...(medicine.barcode ? [["Pack barcode", medicine.barcode]] : []),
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
          {batchTarget &&
            batches.data &&
            !batches.data.items.some(
              (batch) => String(batch.id) === batchTarget,
            ) && (
              <p role="status" className="mt-2 text-sm text-slate-700">
                The requested batch is not listed for this medicine.
              </p>
            )}
          {batches.data?.items?.length ? (
            <ul className="mt-3 divide-y divide-slate-200 text-sm">
              {batches.data.items.map((batch) => (
                <li
                  key={batch.id}
                  id={`batch-${batch.id}`}
                  ref={String(batch.id) === batchTarget ? batchFocus : null}
                  tabIndex={String(batch.id) === batchTarget ? -1 : undefined}
                  aria-label={`Batch ${batch.batchNumber}`}
                  className={
                    String(batch.id) === batchTarget
                      ? "space-y-2 rounded-md border border-slate-400 bg-slate-50 p-3 [overflow-wrap:anywhere]"
                      : "space-y-2 py-3 first:pt-0 [overflow-wrap:anywhere]"
                  }
                >
                  <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 tabular-nums">
                    <strong>{batch.batchNumber}</strong>
                    {batch.qualityStatus &&
                      batch.qualityStatus !== "available" && (
                        <span className="status bg-amber-50 text-amber-900">
                          {statusLabel(batch.qualityStatus)}
                          {batch.qualityStatus === "held" &&
                          batch.holdKind === "recall"
                            ? " · Recall"
                            : ""}
                        </span>
                      )}
                    {String(batch.id) === batchTarget && (
                      <span className="text-xs font-semibold text-slate-700">
                        Selected batch
                      </span>
                    )}
                    <span>
                      {stockQuantity({
                        ...medicine,
                        ...batch,
                        looseQuantity: undefined,
                      })}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-slate-600">
                      Expires {displayDate(batch.expiryDate)}
                    </span>
                    {owner && medicine.isActive && (
                      <button
                        className="btn-secondary"
                        onClick={() => setPricing(batch)}
                        aria-label={`Approve lot price for batch ${batch.batchNumber}`}
                      >
                        {batch.priceApprovalId
                          ? "Review lot price"
                          : "Approve lot price"}
                      </button>
                    )}
                    {owner && (user.phase5Enabled || batch.qualityEventId) && (
                      <button
                        className="btn-secondary"
                        onClick={() => setQuality(batch)}
                        aria-label={`Batch quality for ${batch.batchNumber}`}
                      >
                        Batch quality
                      </button>
                    )}
                    {canAdjust &&
                      Boolean(medicine.isActive) &&
                      (!batch.qualityStatus ||
                        batch.qualityStatus === "available") && (
                        <button
                          className="btn-secondary"
                          onClick={() => setAdjusting(batch)}
                          aria-label={`Adjust stock for batch ${batch.batchNumber}`}
                        >
                          Adjust stock
                        </button>
                      )}
                  </div>
                  {String(batch.id) === batchTarget &&
                    typeof expirySearch === "string" && (
                      <Link
                        to={`/expiry${expirySearch}`}
                        className="workspace-link inline-block text-sm"
                      >
                        Return to expiry alerts
                      </Link>
                    )}
                  <p className="text-xs text-slate-600">
                    {batch.priceApprovalId
                      ? `Approved MRP ${money(batch.mrp)}${batch.currentPriceLimit == null ? "" : ` · Current limit ${money(batch.currentPriceLimit)}`}`
                      : "Optional lot price approval"}
                  </p>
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
          <SectionHeading
            title={
              selectedBatch
                ? `Stock movements for ${selectedBatch.batchNumber}`
                : "Stock movement history"
            }
          />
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
                      {displayEventTimestamp(movement.createdAt)}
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
      {pricing && owner && (
        <LotPriceDialog
          medicine={medicine}
          batch={pricing}
          path={path}
          close={() => setPricing(null)}
          onSaved={() => {
            setPricing(null);
            setFeedback("Lot price approval recorded.");
            refresh();
          }}
        />
      )}
      {identityOpen && owner && user.phase5Enabled && (
        <MedicineIdentityDialog
          path={path}
          medicine={medicine}
          close={() => setIdentityOpen(false)}
          onSaved={() => {
            setIdentityOpen(false);
            setFeedback("Medicine identity approved.");
            refresh();
          }}
        />
      )}
      {quality && owner && (
        <BatchQualityDialog
          batch={quality}
          baseUnit={medicine.baseUnit}
          canChange={user.phase5Enabled}
          close={() => setQuality(null)}
          onSaved={() => {
            setQuality(null);
            setFeedback("Batch quality action recorded.");
            refresh();
          }}
        />
      )}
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

function LotPriceDialog({ medicine, batch, path, close, onSaved }) {
  const write = useWrite();

  function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const currentPriceLimit = fields.get("currentPriceLimit");
    write.submit(
      () =>
        apiRequest(`${path}/batches/${batch.id}/price-approval`, {
          method: "POST",
          body: {
            printedMrp: fields.get("printedMrp"),
            currentPriceLimit: currentPriceLimit || null,
            packQuantity: fields.get("packQuantity"),
            packUnit: fields.get("packUnit"),
            baseUnit: fields.get("baseUnit"),
            sourceReference: fields.get("sourceReference"),
            correctRecordedMrp: fields.has("correctRecordedMrp"),
          },
        }),
      onSaved,
    );
  }

  return (
    <Dialog title="Approve lot price" close={close} busy={write.saving}>
      {({ requestClose }) => (
        <form className="dialog-panel max-w-lg" onSubmit={submit}>
          <DialogHeading
            title="Approve lot price"
            description={`${medicine.name} · ${batch.batchNumber}`}
            onClose={requestClose}
          />
          <fieldset
            disabled={write.saving}
            className="dialog-body grid gap-3 sm:grid-cols-2"
          >
            <p className="text-sm sm:col-span-2">
              Compare the label with the configured pack of{" "}
              {medicine.packageQuantity ?? "—"} {medicine.baseUnit} per{" "}
              {medicine.packageUnit}. Recorded MRP {money(batch.mrp)}.
            </p>
            <label className="text-sm font-medium">
              Printed pack MRP
              <input
                className="input mt-1"
                name="printedMrp"
                type="number"
                required
                min="0"
                step="0.01"
              />
            </label>
            <label className="text-sm font-medium">
              Current pack price limit, if applicable
              <input
                className="input mt-1"
                name="currentPriceLimit"
                type="number"
                min="0"
                step="0.01"
              />
            </label>
            <label className="text-sm font-medium">
              Verified units per pack
              <input
                className="input mt-1"
                name="packQuantity"
                type="number"
                required
                min="1"
                step="1"
              />
            </label>
            <label className="text-sm font-medium">
              Verified pack unit
              <input
                className="input mt-1"
                name="packUnit"
                required
                maxLength={40}
              />
            </label>
            <label className="text-sm font-medium">
              Verified base unit
              <input className="input mt-1" name="baseUnit" maxLength={40} />
            </label>
            <label className="text-sm font-medium">
              Label and price-list reference
              <input
                className="input mt-1"
                name="sourceReference"
                required
                maxLength={500}
              />
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input name="correctRecordedMrp" type="checkbox" /> Confirm
              correction if the recorded MRP differs from the verified label.
            </label>
            {write.error && (
              <p role="alert" className="api-error sm:col-span-2">
                {write.error}
              </p>
            )}
          </fieldset>
          <div className="dialog-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={requestClose}
            >
              Cancel
            </button>
            <button className="btn-primary" disabled={write.saving}>
              Approve lot price
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
