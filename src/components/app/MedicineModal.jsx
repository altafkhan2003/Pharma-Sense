import { useState } from "react";
import { getInventory, saveInventory } from "../../services/inventory";

export function MedicineModal({ close, onSaved }) {
  const [data, setData] = useState({
    name: "",
    sku: "",
    brand: "",
    category: "Pain Relief",
    stockQty: "",
    minStock: "",
    unit: "Tablet",
    expiryDate: "",
    status: "In Stock",
    price: "",
    batchNumber: "",
  });
  const [err, setErr] = useState("");
  function submit(e) {
    e.preventDefault();
    const inventory = getInventory();
    if (inventory.some((x) => x.sku === data.sku.trim().toUpperCase()))
      return setErr("A medicine with this SKU already exists.");
    saveInventory([
      ...inventory,
      {
        ...data,
        id: `medicine-${Date.now()}`,
        sku: data.sku.trim().toUpperCase(),
        stockQty: +data.stockQty,
        minStock: +data.minStock,
        price: +data.price,
      },
    ]);
    onSaved?.();
    close();
  }
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4 backdrop-blur-sm">
      <form
        onSubmit={submit}
        className="card max-h-[90vh] w-full max-w-2xl overflow-auto p-6"
      >
        <div className="flex justify-between">
          <div>
            <h2 className="text-xl font-bold">Add Medicine</h2>
            <p className="text-sm text-slate-500">
              Add an item to your pharmacy inventory.
            </p>
          </div>
          <button type="button" onClick={close}>
            ×
          </button>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {[
            ["name", "Medicine Name"],
            ["sku", "SKU"],
            ["brand", "Brand"],
            ["stockQty", "Stock Quantity", "number"],
            ["minStock", "Minimum Stock Quantity", "number"],
            ["expiryDate", "Expiry Date", "date"],
            ["price", "Price (₹)", "number"],
            ["batchNumber", "Batch Number"],
          ].map(([key, label, type]) => (
            <label className="text-sm font-medium" key={key}>
              {label}
              <input
                required
                type={type || "text"}
                value={data[key]}
                onChange={(e) => setData({ ...data, [key]: e.target.value })}
                className="input mt-1"
              />
            </label>
          ))}
          <label className="text-sm font-medium">
            Status
            <select
              className="input mt-1"
              value={data.status}
              onChange={(e) => setData({ ...data, status: e.target.value })}
            >
              {["In Stock", "Low Stock", "Expiring Soon", "Out of Stock"].map(
                (x) => (
                  <option key={x}>{x}</option>
                ),
              )}
            </select>
          </label>
          <label className="text-sm font-medium">
            Unit
            <select
              className="input mt-1"
              value={data.unit}
              onChange={(e) => setData({ ...data, unit: e.target.value })}
            >
              {[
                "Tablet",
                "Capsule",
                "Bottle",
                "Syrup",
                "Injection",
                "Tube",
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        </div>
        {err && <p className="mt-3 text-sm text-rose-600">{err}</p>}
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" onClick={close} className="btn-secondary">
            Cancel
          </button>
          <button className="btn-primary">Add Medicine</button>
        </div>
      </form>
    </div>
  );
}
