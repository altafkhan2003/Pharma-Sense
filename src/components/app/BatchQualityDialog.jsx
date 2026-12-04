import { useState } from "react";
import { ApiFeedback, Pagination } from "./ApiFeedback";
import { Dialog, DialogHeading } from "./Dialog";
import { useApiPage } from "../../hooks/useApiData";
import { useOperation } from "../../hooks/useOperation";
import { useWrite } from "../../hooks/useWrite";
import { displayEventTimestamp, statusLabel } from "../../services/records";

const labels = {
  quality: "Quality review",
  recall: "Recall",
  expired: "Expired",
};

export function BatchQualityDialog({
  batch,
  baseUnit,
  canChange,
  close,
  onSaved,
}) {
  const [action, setAction] = useState(
    batch.qualityStatus === "held" ? "dispose" : "hold",
  );
  const [kind, setKind] = useState("quality");
  const [evidence, setEvidence] = useState("");
  const path = `/stock/batches/${batch.id}/quality`;
  const history = useApiPage(path, {}, 5);
  const write = useWrite();
  const send = useOperation();
  const editable = canChange && batch.qualityStatus !== "disposed";
  const held = batch.qualityStatus === "held";

  function submit(event) {
    event.preventDefault();
    write.submit(
      () =>
        send(path, {
          action,
          holdKind: action === "hold" ? kind : null,
          expectedStatus: batch.qualityStatus,
          expectedUnits: batch.stockInBaseUnits,
          expectedEventId: batch.qualityEventId ?? null,
          sourceReference: evidence.trim(),
        }),
      onSaved,
    );
  }

  const title = `Batch quality · ${batch.batchNumber}`;
  return (
    <Dialog
      title={title}
      close={close}
      dirty={Boolean(evidence.trim())}
      busy={write.saving}
    >
      {({ requestClose }) => (
        <section className="dialog-panel max-w-xl">
          <DialogHeading title={title} onClose={requestClose} />
          <div className="dialog-body">
            <p className="text-sm text-slate-600">
              {statusLabel(batch.qualityStatus)} · {batch.stockInBaseUnits}{" "}
              {baseUnit || "base units"}
            </p>
            {editable && (
              <form className="mt-4 space-y-3" onSubmit={submit}>
                <label className="block text-sm font-medium">
                  Batch action
                  <select
                    className="input mt-1"
                    value={action}
                    onChange={(event) => {
                      setAction(event.target.value);
                      if (held && event.target.value === "hold")
                        setKind("recall");
                    }}
                  >
                    {held ? (
                      <>
                        <option value="dispose">Dispose of entire batch</option>
                        {batch.holdKind === "quality" && (
                          <option value="release">Release batch</option>
                        )}
                        {batch.holdKind !== "recall" && (
                          <option value="hold">Record recall</option>
                        )}
                      </>
                    ) : (
                      <option value="hold">Hold batch</option>
                    )}
                  </select>
                </label>
                {action === "hold" && !held && (
                  <label className="block text-sm font-medium">
                    Hold reason
                    <select
                      className="input mt-1"
                      value={kind}
                      onChange={(event) => setKind(event.target.value)}
                    >
                      {Object.entries(labels).map(([value, name]) => (
                        <option key={value} value={value}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="block text-sm font-medium">
                  Evidence reference
                  <input
                    className="input mt-1"
                    value={evidence}
                    onChange={(event) => setEvidence(event.target.value)}
                    required
                    maxLength={250}
                  />
                </label>
                {action === "dispose" && (
                  <p className="text-sm">
                    Dispose of all {batch.stockInBaseUnits}{" "}
                    {baseUnit || "base units"} in this batch.
                  </p>
                )}
                {write.error && (
                  <p role="alert" className="api-error">
                    {write.error}
                  </p>
                )}
                <button
                  className="btn-primary"
                  disabled={write.saving || !evidence.trim()}
                >
                  {write.saving ? "Recording…" : "Record batch action"}
                </button>
              </form>
            )}
            <section className="mt-5" aria-label="Batch quality history">
              <h3 className="font-semibold">Quality history</h3>
              <ApiFeedback request={history} />
              {history.data && !history.total && (
                <p className="text-sm text-slate-600">
                  No quality actions recorded.
                </p>
              )}
              <ul className="divide-y text-sm">
                {history.items.map((entry) => (
                  <li key={entry.id} className="py-2">
                    <p>
                      {statusLabel(entry.action)} · {labels[entry.holdKind]} ·{" "}
                      {displayEventTimestamp(entry.recordedAt)}
                    </p>
                    <p>
                      Account #{entry.actorId} · {entry.unitsBefore} →{" "}
                      {entry.unitsAfter} base units
                    </p>
                    <p className="[overflow-wrap:anywhere]">
                      {entry.sourceReference}
                    </p>
                  </li>
                ))}
              </ul>
              <Pagination request={history} />
            </section>
          </div>
        </section>
      )}
    </Dialog>
  );
}
