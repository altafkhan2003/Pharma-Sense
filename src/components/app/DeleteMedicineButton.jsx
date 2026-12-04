import { useId, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { useWrite } from "../../hooks/useWrite";
import { apiRequest } from "../../services/api";
import { recordPath } from "../../services/records";

export function DeleteMedicineButton({ medicine, onDeleted }) {
  const id = useId();
  const [dependencies, setDependencies] = useState(null);
  const check = useWrite();
  const path = recordPath("medicines", medicine.id);
  const trigger = useRef(null);
  const confirmation = useRef(null);
  const { submit, saving, error, setError } = useWrite();

  function position() {
    const anchor = trigger.current.getBoundingClientRect();
    const panel = confirmation.current;
    const width = Math.min(256, window.innerWidth - 16);
    panel.style.left = `${Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8))}px`;
    const showAbove = anchor.top >= 235;
    const y = showAbove ? anchor.top - 6 : anchor.bottom + 6;
    panel.style.top = `${y}px`;
    panel.style.transform = showAbove ? "translateY(-100%)" : "";
    panel.style.maxHeight = `${Math.max(88, (showAbove ? y : window.innerHeight - y) - 8)}px`;
  }

  function confirm() {
    submit(
      () => apiRequest(path, { method: "DELETE" }),
      () => {
        confirmation.current?.hidePopover();
        onDeleted();
      },
    );
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        popoverTarget={id}
        aria-label={`Archive ${medicine.name}`}
        title="Archive medicine"
        className="icon-button text-rose-700 hover:bg-rose-50 hover:text-rose-800"
        onClick={() => {
          setError("");
          setDependencies(null);
          check.submit(
            () => apiRequest(`${path}/archive-check`),
            setDependencies,
          );
          if (trigger.current.getBoundingClientRect().top < 200) {
            trigger.current.scrollIntoView({
              block: "center",
              inline: "nearest",
            });
          }
          position();
        }}
      >
        <Trash2 size={16} aria-hidden="true" />
      </button>
      <div
        ref={confirmation}
        id={id}
        popover="auto"
        role="alertdialog"
        aria-labelledby={`${id}-title`}
        className="card fixed inset-auto m-0 w-64 max-w-[calc(100vw-1rem)] overflow-auto whitespace-normal p-3 text-sm shadow-lg"
      >
        <h2 id={`${id}-title`} className="text-base font-bold">
          Archive medicine?
        </h2>
        <p className="mt-1 break-words text-slate-600">
          {medicine.name} will be removed from active stock. Its history is
          kept.
        </p>
        {check.saving && (
          <p role="status" className="mt-2">
            Checking stock and purchase orders…
          </p>
        )}
        {Boolean(
          dependencies?.stockedBatches || dependencies?.openOrderCount,
        ) && (
          <p className="mt-2 text-rose-700" role="status">
            {dependencies.baseUnits} base units in {dependencies.stockedBatches}{" "}
            stocked batch(es) · {dependencies.openOrderCount} open purchase
            order line(s).
          </p>
        )}
        {(error || check.error) && (
          <p className="mt-2 text-rose-700" role="alert">
            {error || check.error}
          </p>
        )}
        <div className="mt-3 flex justify-end gap-2">
          <button
            type="button"
            className="btn-secondary"
            popoverTarget={id}
            popoverTargetAction="hide"
            autoFocus
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary bg-rose-700 enabled:hover:bg-rose-800"
            disabled={
              saving ||
              check.saving ||
              !dependencies ||
              Boolean(
                dependencies.stockedBatches || dependencies.openOrderCount,
              )
            }
            onClick={confirm}
          >
            {saving ? "Archiving…" : "Archive"}
          </button>
        </div>
      </div>
    </>
  );
}
