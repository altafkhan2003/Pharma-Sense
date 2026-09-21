import { useMemo, useState } from "react";
import { ArrowRight, Search } from "lucide-react";
import { money } from "./PageLayout";
import { initializeInventory } from "../../services/inventory";
import { nextOrder, saveOrder } from "../../services/orders";
import { initializeSuppliers } from "../../services/suppliers";

export function OrderModal({ close, onSaved, initialSupplier }) {
  const [inventory] = useState(() => initializeInventory());
  const [suppliers] = useState(() => initializeSuppliers());
  const [supplier, setSupplier] = useState(
    initialSupplier || "MedPlus Distributors",
  );
  const [expected, setExpected] = useState("");
  const [query, setQuery] = useState("");
  const [lineItems, setLineItems] = useState([]);
  const matches = useMemo(
    () =>
      query
        ? inventory
            .filter((item) =>
              [item.name, item.brand, item.sku].some((value) =>
                value.toLowerCase().includes(query.toLowerCase()),
              ),
            )
            .slice(0, 5)
        : [],
    [inventory, query],
  );
  const amount = lineItems.reduce(
    (total, item) => total + item.price * item.quantity,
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
        : [...current, { ...item, quantity: 1 }];
    });
    setQuery("");
  }
  function submit(event) {
    event.preventDefault();
    if (!lineItems.length) return;
    const date = new Date(`${expected}T00:00:00`);
    saveOrder({
      id: nextOrder(),
      supplier,
      items: lineItems.reduce((total, item) => total + item.quantity, 0),
      amount,
      status: "Processing",
      expected: new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(date),
    });
    onSaved();
    close();
  }
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-sm">
      <form
        onSubmit={submit}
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
            onClick={close}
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
              onChange={(event) => setSupplier(event.target.value)}
            >
              {suppliers.map((item) => (
                <option key={item.id}>{item.name}</option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium">
            Expected delivery
            <input
              className="input mt-1"
              type="date"
              required
              value={expected}
              onChange={(event) => setExpected(event.target.value)}
            />
          </label>
        </div>
        <div className="relative mt-4">
          <Search className="absolute left-3 top-3 text-slate-400" size={18} />
          <input
            className="input pl-9"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search medicine to add..."
          />
          {matches.length > 0 && (
            <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border bg-white shadow-lg">
              {matches.map((item) => (
                <button
                  type="button"
                  onClick={() => add(item)}
                  className="flex w-full items-center justify-between px-4 py-3 text-left text-sm hover:bg-brand-50"
                  key={item.id}
                >
                  <span>
                    <b>{item.name}</b>
                    <span className="ml-1 text-slate-400">· {item.brand}</span>
                  </span>
                  <span className="font-medium text-brand-700">Add</span>
                </button>
              ))}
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
                <span>
                  <b>{item.name}</b>
                  <span className="block text-xs text-slate-400">
                    {money(item.price)} each
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <button
                    type="button"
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
            {lineItems.reduce((total, item) => total + item.quantity, 0)} items
          </span>
          <strong className="text-lg">{money(amount)}</strong>
        </div>
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" onClick={close} className="btn-secondary">
            Cancel
          </button>
          <button disabled={!lineItems.length} className="btn-primary">
            Create order <ArrowRight size={18} />
          </button>
        </div>
      </form>
    </div>
  );
}
