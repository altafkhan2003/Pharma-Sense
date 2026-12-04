import { useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../../services/api";
import { useApiPage, useBusinessDate } from "../../hooks/useApiData";
import { useWrite } from "../../hooks/useWrite";
import { ApiFeedback, Pagination } from "./ApiFeedback";
import { Dialog, DialogHeading } from "./Dialog";
import { Table } from "./PageLayout";

const path = "/medicines/catalogue-review";
const outcomes = {
  ready: "Ready to apply",
  unmatched: "No active matching SKU",
  ambiguous: "Conflicting mapping or SKU",
  existing_rate: "Existing rate requires review",
  unchanged: "Already recorded",
};

function parseRates(text) {
  return text
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => {
      const [sku, gstRate, extra] = line
        .split(",")
        .map((field) => field.trim());
      if (
        !sku ||
        !gstRate ||
        extra !== undefined ||
        !/^\d+(?:\.\d+)?$/.test(gstRate)
      ) {
        throw new Error("Enter each mapping as SKU,GST rate on its own line.");
      }
      return { sku, gstRate: Number(gstRate) };
    });
}

export function CatalogueReview({ close, onApplied }) {
  const businessDate = useBusinessDate();
  const [q, setQuery] = useState("");
  const [reason, setReason] = useState("");
  const [mapping, setMapping] = useState("");
  const [selectedDate, setEffectiveDate] = useState(null);
  const effectiveDate = selectedDate ?? businessDate ?? "";
  const [sourceReference, setSource] = useState("");
  const [replaceExisting, setReplace] = useState(false);
  const [preview, setPreview] = useState(null);
  const [feedback, setFeedback] = useState("");
  const queue = useApiPage(path, { q: q.trim(), reason }, 10);
  const write = useWrite();

  function edit(set, value) {
    set(value);
    setPreview(null);
    setFeedback("");
    write.setError("");
  }

  function previewRates(event) {
    event.preventDefault();
    write.submit(async () => {
      const body = {
        items: parseRates(mapping),
        sourceReference,
        effectiveDate,
        replaceExisting,
      };
      return {
        body,
        ...(await apiRequest(`${path}/preview`, { method: "POST", body })),
      };
    }, setPreview);
  }

  function applyRates() {
    write.submit(
      () =>
        apiRequest(`${path}/apply`, {
          method: "POST",
          body: { ...preview.body, previewId: preview.previewId },
        }),
      ({ applied }) => {
        setPreview(null);
        setFeedback(`Verified GST rate saved for ${applied} SKU(s).`);
        queue.refresh();
        onApplied();
      },
    );
  }

  return (
    <Dialog title="Catalogue review" close={close} busy={write.saving}>
      {({ requestClose }) => (
        <section className="dialog-panel max-w-5xl">
          <DialogHeading title="Catalogue review" onClose={requestClose} />
          <div className="dialog-body space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">
                Search incomplete medicines
                <input
                  className="input mt-1"
                  value={q}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <label className="text-sm font-medium">
                Review reason
                <select
                  className="input mt-1"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                >
                  <option value="">All reasons</option>
                  {Object.entries(queue.data?.reasonLabels ?? {}).map(
                    ([code, label]) => (
                      <option key={code} value={code}>
                        {label} ({queue.data.counts[code]})
                      </option>
                    ),
                  )}
                </select>
              </label>
            </div>
            <ApiFeedback
              request={queue}
              loadingText="Checking catalogue data…"
            />
            <Table minWidth={540}>
              <thead className="table-head">
                <tr>
                  {[
                    "Medicine / SKU",
                    "GST",
                    "On hand / unexpired",
                    "Review required",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {queue.items.map((row) => (
                  <tr key={row.id}>
                    <td className="table-cell">
                      <Link className="workspace-link" to={`/stock/${row.id}`}>
                        {row.name}
                      </Link>
                      <span className="block text-xs">{row.sku}</span>
                    </td>
                    <td className="table-cell">
                      {row.gstRate == null ? "Missing" : `${row.gstRate}%`}
                    </td>
                    <td className="table-cell">
                      {row.onHand} / {row.currentUnits} base units
                    </td>
                    <td className="table-cell">
                      {row.reasons.map((code) => (
                        <p key={code}>{queue.data.reasonLabels[code]}</p>
                      ))}
                      <button
                        type="button"
                        className="mt-1 text-sm font-semibold text-brand-700"
                        onClick={() =>
                          edit(setMapping, `${row.sku},${row.gstRate ?? ""}`)
                        }
                      >
                        Review GST for {row.sku}
                      </button>
                    </td>
                  </tr>
                ))}
                {queue.total === 0 && (
                  <tr>
                    <td className="empty-message" colSpan={4}>
                      No medicines match this review.
                    </td>
                  </tr>
                )}
              </tbody>
            </Table>
            <Pagination request={queue} />
            <form className="space-y-3 border-t pt-4" onSubmit={previewRates}>
              <fieldset
                className="grid gap-3 sm:grid-cols-2"
                disabled={write.saving}
              >
                <label className="block text-sm font-medium sm:col-span-2">
                  Verified GST mapping
                  <textarea
                    className="input mt-1"
                    rows={4}
                    maxLength={16000}
                    required
                    value={mapping}
                    onChange={(event) => edit(setMapping, event.target.value)}
                  />
                  <span className="mt-1 block text-xs text-slate-600">
                    Enter SKU,GST rate per line. Enter 0 for verified zero GST.
                  </span>
                </label>
                <label className="text-sm font-medium">
                  Source reference
                  <input
                    className="input mt-1"
                    maxLength={500}
                    required
                    value={sourceReference}
                    onChange={(event) => edit(setSource, event.target.value)}
                  />
                </label>
                <label className="text-sm font-medium">
                  Effective date
                  <input
                    type="date"
                    className="input mt-1"
                    max={businessDate}
                    required
                    value={effectiveDate}
                    onChange={(event) =>
                      edit(setEffectiveDate, event.target.value)
                    }
                  />
                </label>
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={replaceExisting}
                    onChange={(event) => edit(setReplace, event.target.checked)}
                  />
                  Replace an already verified rate for this single SKU
                </label>
              </fieldset>
              <button className="btn-secondary" disabled={write.saving}>
                Preview GST changes
              </button>
            </form>
            {preview && (
              <section className="space-y-2">
                <h3 className="font-semibold">GST preview</h3>
                <ul className="max-h-60 overflow-auto divide-y rounded border px-3 text-sm">
                  {preview.items.map((row) => (
                    <li key={row.sku} className="py-2">
                      <strong>{row.sku}</strong> · {outcomes[row.status]}
                      {row.gstRate != null && ` · Proposed ${row.gstRate}%`}
                      {row.previousRate != null &&
                        ` · Existing ${row.previousRate}%`}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={
                    write.saving ||
                    !preview.items.some((row) => row.status === "ready")
                  }
                  onClick={applyRates}
                >
                  Apply reviewed GST rates
                </button>
              </section>
            )}
            {write.error && (
              <p role="alert" className="api-error">
                {write.error}
              </p>
            )}
            {feedback && <p role="status">{feedback}</p>}
          </div>
        </section>
      )}
    </Dialog>
  );
}
