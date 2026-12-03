import { useState } from "react";
import { Dialog, DialogHeading } from "./Dialog";
import { useWrite } from "../../hooks/useWrite";
import { useOperation } from "../../hooks/useOperation";

export function StockAdjustmentDialog({ batch, medicine, close, onSaved }) {
  const [quantity, setQuantity] = useState("");
  const [mode, setMode] = useState("packs");
  const [reason, setReason] = useState("");
  const write = useWrite();
  const send = useOperation();

  function submit(event) {
    event.preventDefault();
    const change = Number(quantity);
    if (!Number.isInteger(change) || change === 0 || !reason.trim()) {
      write.setError("Enter a nonzero whole-number change and a reason.");
      return;
    }
    write.submit(
      () =>
        send("/stock/adjustments", {
          batchId: batch.id,
          [mode === "packs"
            ? "quantityChangePacks"
            : "quantityChangeBaseUnits"]: change,
          reason,
        }),
      onSaved,
    );
  }

  return (
    <Dialog
      title="Adjust batch stock"
      close={close}
      busy={write.saving}
      dirty={Boolean(quantity || reason)}
    >
      {({ requestClose }) => (
        <form className="dialog-panel max-w-md" onSubmit={submit}>
          <DialogHeading
            title="Adjust batch stock"
            description={`${medicine.name} · Batch ${batch.batchNumber} · ${batch.quantityOnHand} packs on hand`}
            onClose={requestClose}
          />
          <div className="dialog-body">
            <fieldset className="space-y-4" disabled={write.saving}>
              {(medicine.looseSaleAllowed ||
                batch.stockInBaseUnits % (medicine.packageQuantity || 1) >
                  0) && (
                <label className="block text-sm font-medium">
                  Adjust by
                  <select
                    className="input mt-1"
                    value={mode}
                    onChange={(event) => setMode(event.target.value)}
                  >
                    <option value="packs">Packs</option>
                    <option value="loose">
                      {medicine.baseUnit || "Base units"}
                    </option>
                  </select>
                </label>
              )}
              <label className="block text-sm font-medium">
                Quantity change
                <input
                  className="input mt-1"
                  type="number"
                  step="1"
                  required
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                />
                <span className="mt-1 block text-xs text-slate-500">
                  Use a negative number to remove stock.
                </span>
              </label>
              <label className="block text-sm font-medium">
                Reason
                <textarea
                  className="input mt-1"
                  required
                  maxLength={250}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
            </fieldset>
            {write.error && (
              <p role="alert" className="api-error">
                {write.error}
              </p>
            )}
          </div>
          <div className="dialog-actions">
            <button
              className="btn-secondary"
              type="button"
              onClick={requestClose}
              disabled={write.saving}
            >
              Cancel
            </button>
            <button className="btn-primary" disabled={write.saving}>
              {write.saving ? "Saving…" : "Save adjustment"}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
