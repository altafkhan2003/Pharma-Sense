import { localDate } from "../../services/records";
import { Dialog } from "./Dialog";
import { useState } from "react";
import { ArrowRight, Search } from "lucide-react";
import { money } from "./PageLayout";
import { apiRequest } from "../../services/api";
import { queryPath, useApiData } from "../../hooks/useApiData";
import { useWrite } from "../../hooks/useWrite";
import { ApiFeedback } from "./ApiFeedback";

export function OrderModal({ close, onSaved, initialSupplier }) {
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
  const matches = medicines.data?.items || [];
  const amount = lineItems.reduce(
    (total, item) => total + Number(item.unitCost) * item.quantity,
    0,
  );
  function add(item) {
    setLineItems((current) => {
      const exists = current.find((line) => line.id === item.id);
      return exists
        ? current.map((line) =>
            line.id === item.id
              ? { ...line, quantity: line.quantity + 1 }
              : line,
          )
        : [...current, { ...item, quantity: 1, unitCost: "" }];
    });
    setQuery("");
  }
  function submit(event) {
    event.preventDefault();
    if (saving) return;
    if (!supplier) return setError("Choose an active supplier.");
    if (!lineItems.length) return setError("Add at least one medicine.");
    if (!expected || expected < localDate())
      return setError("Choose today or a future delivery date.");
    if (
      lineItems.some(
        (item) =>
          item.unitCost === "" ||
          !Number.isFinite(Number(item.unitCost)) ||
          Number(item.unitCost) < 0,
      )
    )
      return setError("Enter a purchase cost per pack for every medicine.");
    write(
      () =>
        apiRequest("/orders", {
          method: "POST",
          body: {
            supplierId: Number(supplier),
            expectedDeliveryDate: expected,
            items: lineItems.map(({ id, quantity, unitCost }) => ({
              medicineId: id,
              quantity,
              unitCost: Number(unitCost),
            })),
          },
        }),
      (order) => {
        onSaved(order);
        close();
      },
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
        <form
          onSubmit={submit}
          noValidate
          className="card max-h-[90vh] w-full max-w-2xl overflow-auto p-6"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold tracking-widest text-brand-600">
                NEW PURCHASE ORDER
              </p>
              <h2 className="mt-1 text-xl font-bold">Restock your pharmacy</h2>
              <p className="mt-1 text-sm text-slate-500">
                Choose a supplier and add medicines from your inventory.
              </p>
            </div>
            <button
              type="button"
              onClick={requestClose}
              className="rounded-lg p-1 text-2xl leading-none text-slate-400 hover:bg-slate-50"
              aria-label="Close"
            >
              ×
            </button>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium">
              Supplier
              <select
                className="input mt-1"
                value={supplier}
                onChange={(event) => {
                  setSupplier(event.target.value);
                  setSelectedName(event.target.selectedOptions[0]?.text || "");
                  setError("");
                }}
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
                min={localDate()}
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
          {supplierRequest.data && (
            <p className="mt-1 text-xs text-slate-500">
              {supplierRequest.data.total === 0
                ? "No active suppliers match."
                : supplierRequest.data.total > activeSuppliers.length
                  ? "Filter suppliers by name or code to find more matches."
                  : null}
            </p>
          )}
          <label className="mt-3 block text-sm font-medium">
            Filter suppliers
            <input
              className="input mt-1"
              value={supplierQuery}
              onChange={(event) => setSupplierQuery(event.target.value)}
            />
          </label>
          <div className="relative mt-4">
            <Search
              className="absolute left-3 top-3 text-slate-400"
              size={18}
            />
            <input
              aria-label="Search medicines for purchase order"
              className="input pl-9"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search medicine to add..."
            />
            {query && (
              <button
                type="button"
                className="absolute right-3 top-2.5 text-sm font-semibold text-brand-700"
                onClick={() => setQuery("")}
              >
                Clear
              </button>
            )}
            {matches.length > 0 && (
              <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border bg-white shadow-lg">
                {matches.map((item) => (
                  <button
                    type="button"
                    aria-label={`Add ${item.name}`}
                    onClick={() => add(item)}
                    className="flex w-full items-center justify-between px-4 py-3 text-left text-sm hover:bg-brand-50"
                    key={item.id}
                  >
                    <span>
                      <b>{item.name}</b>
                      <span className="ml-1 text-slate-400">
                        · {item.brand}
                      </span>
                    </span>
                    <span className="font-medium text-brand-700">Add</span>
                  </button>
                ))}
              </div>
            )}
            <ApiFeedback
              request={medicines}
              loadingText="Searching medicines…"
            />
            {query.trim() &&
              !medicines.loading &&
              !medicines.error &&
              !matches.length && (
                <p className="mt-2 text-sm text-slate-500">
                  No medicines match “{query}”. Clear the search to try again.
                </p>
              )}
          </div>
          <div className="mt-4 overflow-hidden rounded-xl border border-slate-100">
            {lineItems.length ? (
              lineItems.map((item) => (
                <div
                  className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 text-sm last:border-0"
                  key={item.id}
                >
                  <span>
                    <b>{item.name}</b>
                    <label className="mt-1 block text-xs text-slate-600">
                      Purchase cost per pack (₹)
                      <input
                        className="input mt-1"
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label={`Purchase cost per pack for ${item.name}`}
                        value={item.unitCost}
                        onChange={(event) => {
                          const unitCost = event.target.value;
                          setLineItems((current) =>
                            current.map((line) =>
                              line.id === item.id
                                ? { ...line, unitCost }
                                : line,
                            ),
                          );
                        }}
                      />
                    </label>
                  </span>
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
              <p role="alert" className="mt-3 text-sm text-rose-700">
                No active suppliers are available. Add or activate a supplier
                first.
              </p>
            )}
          {error &&
            !error.startsWith("Choose today") &&
            error !== "Choose an active supplier." && (
              <p role="alert" className="mt-3 text-sm text-rose-700">
                {error}
              </p>
            )}
          <div className="mt-5 flex justify-end gap-3">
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
