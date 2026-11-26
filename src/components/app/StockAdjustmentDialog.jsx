import { useState } from "react";
import { Dialog } from "./Dialog";
import { useWrite } from "../../hooks/useWrite";
import { useOperation } from "../../hooks/useOperation";

export function StockAdjustmentDialog({ batch, medicine, close, onSaved }) {
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const write = useWrite();
  const send = useOperation();

  function submit(event) {
    event.preventDefault();
    const packs = Number(quantity);
    if (!Number.isInteger(packs) || packs === 0 || !reason.trim()) {
      write.setError("Enter a nonzero whole-pack change and a reason.");
      return;
    }
    write.submit(
      () =>
        send("/stock/adjustments", {
          batchId: batch.id,
          quantityChangePacks: packs,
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
        <form className="card w-full max-w-md p-6" onSubmit={submit}>
          <h2 className="text-xl font-bold">Adjust batch stock</h2>
          <p className="mt-1 text-sm text-slate-500">
            {medicine.name} · Batch {batch.batchNumber} · {batch.quantityOnHand}{" "}
            packs on hand
          </p>
          <fieldset className="mt-4 space-y-4" disabled={write.saving}>
            <label className="block text-sm font-medium">
              Quantity change in packs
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
            <p role="alert" className="mt-4 text-sm text-rose-700">
              {write.error}
            </p>
          )}
          <div className="mt-5 flex justify-end gap-3">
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
