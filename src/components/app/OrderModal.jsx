import { displayDate, medicineIdentity } from "../../services/records";
import { Dialog, DialogHeading } from "./Dialog";
import { useState } from "react";
import { ArrowRight, Search } from "lucide-react";
import { money } from "./PageLayout";
import { apiRequest, uncertainWrite } from "../../services/api";
import { useCombobox } from "../../hooks/useCombobox";
import { queryPath, useApiData, useBusinessDate } from "../../hooks/useApiData";
import { useCurrentUser } from "../auth/Protected";
import { newOperationKey } from "../../hooks/useOperation";
import { useWrite } from "../../hooks/useWrite";
import { ApiFeedback } from "./ApiFeedback";
import { DecimalField } from "../DecimalField";

function orderIntentStorage(user) {
  return `pharmasense:purchase-order:${user?.storeId ?? ""}:${user?.id ?? ""}`;
}

export function pendingOrderIntent(user) {
  try {
    return JSON.parse(sessionStorage.getItem(orderIntentStorage(user)));
  } catch {
    return null;
  }
}

export function OrderModal({ close, onSaved, initialSupplier }) {
  const businessDate = useBusinessDate();
  const user = useCurrentUser();
  const [pending, setPending] = useState(() => pendingOrderIntent(user));
  const [supplier, setSupplier] = useState(
    initialSupplier?.supplierId ? String(initialSupplier.supplierId) : "",
  );
  const [supplierQuery, setSupplierQuery] = useState("");
  const [expected, setExpected] = useState("");
  const [query, setQuery] = useState("");
  const [lineItems, setLineItems] = useState([]);
  const { submit: write, saving, error, setError } = useWrite();
  const supplierRequest = useApiData(
    queryPath("/orders/suppliers", {
      q: supplierQuery.trim(),
      pageSize: 50,
    }),
  );
  const activeSuppliers = supplierRequest.data?.items || [];
  const selected = activeSuppliers.find((item) => String(item.id) === supplier);
  const [selectedName, setSelectedName] = useState(
    initialSupplier?.supplierName || "",
  );
  const medicines = useApiData(
    query.trim()
      ? queryPath("/orders/catalogue", { q: query.trim(), pageSize: 5 })
      : null,
  );
  const matches = medicines.data?.items ?? [];
  const picker = useCombobox({
    items: matches,
    enabled: Boolean(query.trim()) && !pending,
    onSelect: add,
  });
  const amount = lineItems.reduce(
    (total, item) => total + Number(item.unitCost) * item.quantity,
    0,
  );
  function add(item) {
    if (lineItems.some((line) => line.id === item.id)) {
      setLineItems((current) =>
        current.map((line) =>
          line.id === item.id ? { ...line, quantity: line.quantity + 1 } : line,
        ),
      );
    } else {
      const lookup = supplier ? Symbol() : null;
      setLineItems((current) => [
        ...current,
        { ...item, quantity: 1, unitCost: "", lookup },
      ]);
      if (lookup) lookupCost(item.id, supplier, lookup);
    }
    setError("");
    setQuery("");
  }

  function lookupCost(medicineId, supplierId, lookup) {
    const path = queryPath(`/orders/catalogue/${medicineId}/purchase-cost`, {
      supplierId,
    });
    apiRequest(path).then(
      (cost) => finishCostLookup(lookup, cost),
      () => finishCostLookup(lookup, null, true),
    );
  }

  function finishCostLookup(lookup, cost, failed = false) {
    setLineItems((current) =>
      current.map((line) =>
        line.lookup === lookup
          ? {
              ...line,
              lookup: null,
              unitCost: cost?.unitCost == null ? "" : String(cost.unitCost),
              provenance: cost?.source ? cost : null,
              lookupFailed: failed,
            }
          : line,
      ),
    );
  }

  function chooseSupplier(next, name) {
    setSupplier(next);
    setSelectedName(name);
    setError("");
    const lookups = new Map(
      lineItems
        .filter((line) => !line.manualCost)
        .map((line) => [line.id, next ? Symbol() : null]),
    );
    setLineItems((current) =>
      current.map((line) =>
        lookups.has(line.id) && !line.manualCost
          ? {
              ...line,
              unitCost: "",
              provenance: null,
              lookupFailed: false,
              lookup: lookups.get(line.id),
            }
          : line,
      ),
    );
    for (const [medicineId, lookup] of lookups) {
      if (lookup) lookupCost(medicineId, next, lookup);
    }
  }

  function submit(event) {
    event.preventDefault();
    if (saving) return;
    if (pending) {
      sendIntent(pending);
      return;
    }
    if (!supplier) return setError("Choose an active supplier.");
    if (!lineItems.length) return setError("Add at least one medicine.");
    if (!expected || (businessDate && expected < businessDate))
      return setError("Choose today or a future delivery date.");
    if (
      lineItems.some(
        (item) =>
          item.lookup ||
          item.unitCost === "" ||
          !Number.isFinite(Number(item.unitCost)) ||
          Number(item.unitCost) < 0,
      )
    )
      return setError("Enter a purchase cost per pack for every medicine.");
    sendIntent({
      key: newOperationKey(),
      body: {
        supplierId: Number(supplier),
        expectedDeliveryDate: expected,
        items: lineItems.map(({ id, quantity, unitCost }) => ({
          medicineId: id,
          quantity,
          unitCost: Number(unitCost),
        })),
      },
    });
  }

  function sendIntent(intent) {
    const storageKey = orderIntentStorage(user);
    write(
      async () => {
        try {
          sessionStorage.setItem(storageKey, JSON.stringify(intent));
        } catch {
          throw new Error(
            "Enable browser session storage so this purchase order can be recovered after an interruption.",
          );
        }
        try {
          return await apiRequest("/orders", {
            method: "POST",
            idempotencyKey: intent.key,
            body: intent.body,
            signal: AbortSignal.timeout(15_000),
          });
        } catch (error) {
          if (
            uncertainWrite(error) ||
            (pending && [401, 403].includes(error.status))
          ) {
            setPending(intent);
            throw new Error(
              "ORDER_OUTCOME_UNCERTAIN · Retry the saved order to confirm its original outcome.",
            );
          }
          sessionStorage.removeItem(storageKey);
          setPending(null);
          throw error;
        }
      },
      (order) => {
        sessionStorage.removeItem(storageKey);
        onSaved(order);
        close();
      },
    );
  }

  if (pending) {
    return (
      <Dialog
        title="Confirm pending purchase order"
        close={close}
        busy={saving}
      >
        {({ requestClose }) => (
          <form onSubmit={submit} className="dialog-panel max-w-md">
            <DialogHeading
              title="Confirm pending purchase order"
              onClose={requestClose}
            />
            <div className="dialog-body space-y-2">
              <p>
                Retry the order with {pending.body.items.length} line(s) and
                expected delivery on {pending.body.expectedDeliveryDate}.
              </p>
              {error && (
                <p className="api-error" role="alert">
                  {error}
                </p>
              )}
            </div>
            <div className="dialog-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={requestClose}
              >
                Close
              </button>
              <button className="btn-primary" disabled={saving}>
                {saving ? "Checking…" : "Retry saved order"}
              </button>
            </div>
          </form>
        )}
      </Dialog>
    );
  }
  return (
    <Dialog
      title="New purchase order"
      close={close}
      busy={saving}
      dirty={Boolean(expected || query || lineItems.length)}
    >
      {({ requestClose }) => (
        <form onSubmit={submit} noValidate className="dialog-panel max-w-2xl">
          <DialogHeading
            title="New purchase order"
            description="Choose a supplier and add medicines from your inventory."
            onClose={requestClose}
          />
          <div className="dialog-body">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">
                Supplier
                <select
                  aria-label="Supplier"
                  className="input mt-1"
                  value={supplier}
                  onChange={(event) =>
                    chooseSupplier(
                      event.target.value,
                      event.target.selectedOptions[0]?.text || "",
                    )
                  }
                  aria-invalid={error === "Choose an active supplier."}
                >
                  <option value="">Choose a supplier</option>
                  {supplier && !selected && (
                    <option value={supplier}>{selectedName}</option>
                  )}
                  {activeSuppliers.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
                {error === "Choose an active supplier." && (
                  <span className="mt-1 block text-xs text-rose-700">
                    {error}
                  </span>
                )}
              </label>
              <label className="text-sm font-medium">
                Expected delivery
                <input
                  className="input mt-1"
                  type="date"
                  min={businessDate}
                  required
                  value={expected}
                  onChange={(event) => {
                    setExpected(event.target.value);
                    setError("");
                  }}
                  onInput={(event) => {
                    setExpected(event.target.value);
                    setError("");
                  }}
                  aria-invalid={error.startsWith("Choose today")}
                />
                {error.startsWith("Choose today") && (
                  <span className="mt-1 block text-xs text-rose-700">
                    {error}
                  </span>
                )}
              </label>
            </div>
            <ApiFeedback
              request={supplierRequest}
              loadingText="Loading suppliers…"
            />
            <label className="mt-3 block text-sm font-medium">
              Filter suppliers
              <input
                className="input mt-1"
                value={supplierQuery}
                onChange={(event) => setSupplierQuery(event.target.value)}
              />
            </label>
            <div className="search-field mt-4" onBlur={picker.onBlur}>
              <Search aria-hidden="true" size={15} />
              <input
                {...picker.inputProps}
                aria-label="Search medicines for purchase order"
                autoComplete="off"
                className="input pr-14"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  picker.searchChanged();
                }}
                placeholder="Search medicine to add..."
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear order medicine search"
                  className="absolute right-3 top-2 text-sm font-semibold text-brand-700"
                  onClick={() => {
                    setQuery("");
                    picker.close();
                  }}
                >
                  Clear
                </button>
              )}
              {picker.expanded && (
                <div className="absolute z-10 mt-1 w-full max-h-64 overflow-y-auto overscroll-contain card shadow-lg">
                  <div
                    id={picker.listId}
                    role="listbox"
                    aria-label="Purchase order medicine results"
                  >
                    {matches.map((item, index) => (
                      <button
                        type="button"
                        {...picker.optionProps(index)}
                        key={item.id}
                        aria-label={`Add ${item.name}`}
                        aria-describedby={`order-medicine-identity-${item.id}`}
                        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm [overflow-wrap:anywhere] hover:bg-brand-50 aria-selected:bg-brand-50"
                      >
                        <span className="min-w-0">
                          <b>{item.name}</b>
                          <span
                            className="block text-xs text-slate-600"
                            id={`order-medicine-identity-${item.id}`}
                          >
                            {medicineIdentity(item)}
                          </span>
                        </span>
                        <span className="font-medium text-brand-700">Add</span>
                      </button>
                    ))}
                  </div>
                  <ApiFeedback
                    request={medicines}
                    loadingText="Searching medicines…"
                  />
                  {medicines.data && (
                    <p
                      role="status"
                      className={
                        matches.length
                          ? "sr-only"
                          : "px-3 py-2 text-sm text-slate-600"
                      }
                    >
                      {matches.length
                        ? `${matches.length} matching medicines.`
                        : "No matching medicines."}
                    </p>
                  )}
                </div>
              )}
            </div>
            <div className="mt-4 overflow-hidden rounded-xl border border-slate-100">
              {lineItems.length ? (
                lineItems.map((item) => (
                  <div
                    className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 text-sm last:border-0"
                    key={item.id}
                  >
                    <div>
                      <b>{item.name}</b>
                      <DecimalField
                        label="Purchase cost per pack (₹)"
                        className="mt-1 text-xs text-slate-600"
                        aria-label={`Purchase cost per pack for ${item.name}`}
                        placeholder={
                          item.lookup ? "Looking up last cost…" : undefined
                        }
                        value={item.unitCost}
                        onValueChange={(unitCost) => {
                          setLineItems((current) =>
                            current.map((line) =>
                              line.id === item.id
                                ? {
                                    ...line,
                                    unitCost,
                                    lookup: null,
                                    lookupFailed: false,
                                    manualCost: true,
                                    provenance: null,
                                  }
                                : line,
                            ),
                          );
                        }}
                      />
                      {item.provenance && (
                        <p className="mt-1 text-xs text-slate-600">
                          {
                            {
                              receipt: "Recorded receipt cost",
                              legacy_receipt: "Legacy receipt cost",
                              receipt_quote: "Order quote used on receipt",
                              order_quote: "Prior order quote",
                            }[item.provenance.source]
                          }{" "}
                          · {item.provenance.supplierName} ·{" "}
                          {item.provenance.reference} ·{" "}
                          {displayDate(item.provenance.recordedAt)}
                        </p>
                      )}
                      {supplier &&
                        !item.lookup &&
                        !item.provenance &&
                        !item.manualCost &&
                        !item.lookupFailed && (
                          <p className="mt-1 text-xs text-slate-600">
                            No comparable cost from this supplier. Enter the
                            quote.
                          </p>
                        )}
                      {item.lookupFailed && (
                        <p className="mt-1 text-xs text-slate-600">
                          Could not load the last cost. Enter it manually.
                        </p>
                      )}
                    </div>
                    <span className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label={`Decrease ${item.name} quantity`}
                        onClick={() =>
                          setLineItems((current) =>
                            current
                              .map((line) =>
                                line.id === item.id
                                  ? { ...line, quantity: line.quantity - 1 }
                                  : line,
                              )
                              .filter((line) => line.quantity > 0),
                          )
                        }
                        className="grid h-7 w-7 place-items-center rounded border text-slate-500"
                      >
                        −
                      </button>
                      {item.quantity}
                      <button
                        type="button"
                        aria-label={`Increase ${item.name} quantity`}
                        onClick={() =>
                          setLineItems((current) =>
                            current.map((line) =>
                              line.id === item.id
                                ? { ...line, quantity: line.quantity + 1 }
                                : line,
                            ),
                          )
                        }
                        className="grid h-7 w-7 place-items-center rounded border text-slate-500"
                      >
                        +
                      </button>
                    </span>
                  </div>
                ))
              ) : (
                <p className="p-6 text-center text-sm text-slate-400">
                  Add medicines to build this purchase order.
                </p>
              )}
            </div>
            <div className="mt-5 flex items-center justify-between border-t pt-5">
              <span className="text-sm text-slate-500">
                {lineItems.reduce((total, item) => total + item.quantity, 0)}{" "}
                items
              </span>
              <strong className="text-lg">{money(amount)}</strong>
            </div>
            {!supplierRequest.loading &&
              !supplierRequest.error &&
              !activeSuppliers.length &&
              !supplier && (
                <p role="alert" className="api-error">
                  No active suppliers are available. Add or activate a supplier
                  first.
                </p>
              )}
            {error &&
              !error.startsWith("Choose today") &&
              error !== "Choose an active supplier." && (
                <p role="alert" className="api-error">
                  {error}
                </p>
              )}
          </div>
          <div className="dialog-actions">
            <button
              type="button"
              onClick={requestClose}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button
              disabled={!lineItems.length || !supplier || saving}
              className="btn-primary"
            >
              {saving ? "Saving…" : "Create order"} <ArrowRight size={18} />
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
