import { useState } from "react";
import { Dialog, DialogHeading } from "./Dialog";
import { money } from "./PageLayout";
import { useOperation } from "../../hooks/useOperation";
import { useWrite } from "../../hooks/useWrite";

export function PaymentDialog({
  title,
  path,
  amount,
  payableApprovalId,
  close,
  onSaved,
}) {
  const [method, setMethod] = useState("Cash");
  const send = useOperation();
  const write = useWrite();
  return (
    <Dialog title={title} close={close} busy={write.saving}>
      {({ requestClose }) => (
        <form
          className="dialog-panel max-w-md"
          onSubmit={(event) => {
            event.preventDefault();
            write.submit(
              () =>
                send(path, {
                  method,
                  ...(payableApprovalId == null ? {} : { payableApprovalId }),
                }),
              onSaved,
            );
          }}
        >
          <DialogHeading
            title={title}
            description={`Full balance ${money(amount)}`}
            onClose={requestClose}
          />
          <div className="dialog-body">
            <label className="block text-sm font-medium">
              Payment method
              <select
                className="input mt-1"
                aria-label="Payment method"
                value={method}
                disabled={write.saving}
                onChange={(event) => setMethod(event.target.value)}
              >
                {["Cash", "UPI", "Card"].map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            </label>
            {write.error && (
              <p className="api-error mt-3" role="alert">
                {write.error}
              </p>
            )}
          </div>
          <div className="dialog-actions">
            <button
              type="button"
              className="btn-secondary"
              disabled={write.saving}
              onClick={requestClose}
            >
              Cancel
            </button>
            <button className="btn-primary" disabled={write.saving}>
              {write.saving ? "Recording…" : "Record payment"}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
