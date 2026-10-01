import { Dialog } from "./Dialog";
import { useState } from "react";
import {
  generateSku,
  getInventory,
  saveInventory,
} from "../../services/inventory";

const typeDetails = {
  tablets: { label: "Tablets per strip", unit: "Tablet" },
  syrup: { label: "Quantity (in ml)", unit: "Syrup" },
  capsule: { label: "Capsules per strip", unit: "Capsule" },
  injection: { label: "Volume (in ml)", unit: "Injection" },
};

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

function FieldError({ name, errors }) {
  return errors[name] ? (
    <span
      id={`medicine-${name}-error`}
      className="mt-1 block text-xs text-rose-700"
    >
      {errors[name]}
    </span>
  ) : null;
}

export function MedicineModal({ close, onSaved }) {
  const [data, setData] = useState({
    name: "",
    sku: "",
    brand: "",
    category: "Pain Relief",
    stockQty: "",
    type: "tablets",
    typeQuantity: "",
    expiryDate: "",
    status: "In Stock",
    price: "",
    batchNumber: "",
  });
  const [skuEdited, setSkuEdited] = useState(false);
  const [err, setErr] = useState("");
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const totalPrice = Number(data.price || 0) * Number(data.stockQty || 0);
  function update(key, value) {
    const next = { ...data, [key]: value };
    if (["name", "brand", "stockQty"].includes(key) && !skuEdited) {
      next.sku = generateSku(next.name, next.brand, next.stockQty);
    }
    setData(next);
    setErrors((current) => ({ ...current, [key]: undefined }));
  }
  function submit(e) {
    e.preventDefault();
    setErr("");
    if (saving) return;
    const issues = {};
    for (const key of ["name", "brand", "sku", "batchNumber"])
      if (!data[key].trim()) issues[key] = "Required field.";
    for (const key of ["stockQty", "typeQuantity"])
      if (!Number.isInteger(+data[key]) || +data[key] < 1)
        issues[key] = "Enter a positive whole number.";
    if (data.price === "" || !Number.isFinite(+data.price) || +data.price < 0)
      issues.price = "Enter a price of zero or more.";
    if (!data.expiryDate) issues.expiryDate = "Choose an expiry date.";
    else if (data.expiryDate < today())
      issues.expiryDate = "Expiry date cannot be earlier than today.";
    setErrors(issues);
    if (Object.keys(issues).length) return;
    setSaving(true);
    try {
      const inventory = getInventory();
      if (inventory.some((x) => x.sku === data.sku.trim().toUpperCase())) {
        setErrors((current) => ({
          ...current,
          sku: "This SKU already exists.",
        }));
        return;
      }
      saveInventory([
        ...inventory,
        {
          ...data,
          id: `medicine-${Date.now()}`,
          name: data.name.trim(),
          brand: data.brand.trim(),
          batchNumber: data.batchNumber.trim(),
          sku: data.sku.trim().toUpperCase(),
          stockQty: +data.stockQty,
          unit: typeDetails[data.type].unit,
          typeQuantity: +data.typeQuantity,
          price: +data.price,
          totalPrice,
        },
      ]);
      onSaved?.();
      close();
    } catch {
      setErr(
        "Could not save the medicine in this browser. Your entries are still here.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog
      title="Add Medicine"
      close={close}
      dirty={Boolean(
        data.name || data.brand || data.stockQty || data.batchNumber,
      )}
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
                INVENTORY
              </p>
              <h2 className="text-xl font-bold">Add Medicine</h2>
              <p className="text-sm text-slate-500">
                Add an item to your pharmacy inventory.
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
            {[["name", "Medicine Name"]].map(([key, label]) => (
              <label className="text-sm font-medium" key={key}>
                {label}
                <input
                  required
                  type="text"
                  value={data[key]}
                  onChange={(e) => update(key, e.target.value)}
                  aria-invalid={Boolean(errors[key])}
                  aria-describedby={
                    errors[key] ? `medicine-${key}-error` : undefined
                  }
                  className="input mt-1"
                />
                <FieldError name={key} errors={errors} />
              </label>
            ))}
            <label className="text-sm font-medium">
              SKU
              <input
                required
                value={data.sku}
                onChange={(e) => {
                  if (!e.target.value) {
                    setSkuEdited(false);
                    setData({
                      ...data,
                      sku: generateSku(data.name, data.brand, data.stockQty),
                    });
                  } else {
                    setSkuEdited(true);
                    update("sku", e.target.value);
                  }
                }}
                aria-invalid={Boolean(errors.sku)}
                aria-describedby={errors.sku ? "medicine-sku-error" : undefined}
                className="input mt-1"
              />
              <FieldError name="sku" errors={errors} />
              <span className="mt-1 block text-xs font-normal text-slate-400">
                Generated from name, brand, and stock. You can edit it.
              </span>
            </label>
            {[
              ["brand", "Brand", "text"],
              ["stockQty", "Stock", "number"],
            ].map(([key, label, type]) => (
              <label className="text-sm font-medium" key={key}>
                {label}
                <input
                  required
                  type={type}
                  min={key === "stockQty" ? "1" : undefined}
                  value={data[key]}
                  onChange={(e) => update(key, e.target.value)}
                  aria-invalid={Boolean(errors[key])}
                  aria-describedby={
                    errors[key] ? `medicine-${key}-error` : undefined
                  }
                  className="input mt-1"
                />
                <FieldError name={key} errors={errors} />
              </label>
            ))}
            <label className="text-sm font-medium">
              Type
              <select
                className="input mt-1"
                value={data.type}
                onChange={(e) => update("type", e.target.value)}
              >
                <option value="tablets">Tablets</option>
                <option value="syrup">Syrup</option>
                <option value="capsule">Capsule</option>
                <option value="injection">Injection</option>
              </select>
            </label>
            <label className="text-sm font-medium">
              {typeDetails[data.type].label}
              <input
                required
                type="number"
                min="1"
                value={data.typeQuantity}
                onChange={(e) => update("typeQuantity", e.target.value)}
                aria-invalid={Boolean(errors.typeQuantity)}
                aria-describedby={
                  errors.typeQuantity
                    ? "medicine-typeQuantity-error"
                    : undefined
                }
                className="input mt-1"
              />
              <FieldError name="typeQuantity" errors={errors} />
            </label>
            <label className="text-sm font-medium">
              Expiry Date
              <input
                required
                type="date"
                min={today()}
                value={data.expiryDate}
                onChange={(e) => update("expiryDate", e.target.value)}
                onInput={(e) => update("expiryDate", e.target.value)}
                aria-invalid={Boolean(errors.expiryDate)}
                aria-describedby={
                  errors.expiryDate ? "medicine-expiryDate-error" : undefined
                }
                className="input mt-1"
              />
              <FieldError name="expiryDate" errors={errors} />
            </label>
            <label className="text-sm font-medium">
              Price per Unit (₹)
              <input
                required
                type="number"
                min="0"
                step="0.01"
                value={data.price}
                onChange={(e) => update("price", e.target.value)}
                aria-invalid={Boolean(errors.price)}
                aria-describedby={
                  errors.price ? "medicine-price-error" : undefined
                }
                className="input mt-1"
              />
              <FieldError name="price" errors={errors} />
            </label>
            <label className="text-sm font-medium">
              Total Price (₹)
              <input
                readOnly
                value={totalPrice.toLocaleString("en-IN", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
                className="input mt-1 cursor-not-allowed bg-slate-50 text-slate-500"
              />
            </label>
            <label className="text-sm font-medium">
              Batch Number
              <input
                required
                value={data.batchNumber}
                onChange={(e) => update("batchNumber", e.target.value)}
                aria-invalid={Boolean(errors.batchNumber)}
                aria-describedby={
                  errors.batchNumber ? "medicine-batchNumber-error" : undefined
                }
                className="input mt-1"
              />
              <FieldError name="batchNumber" errors={errors} />
            </label>
            <label className="text-sm font-medium">
              Stock flag
              <select
                className="input mt-1"
                value={data.status}
                onChange={(e) => setData({ ...data, status: e.target.value })}
              >
                {["In Stock", "Low Stock"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <span className="mt-1 block text-xs font-normal text-slate-500">
                Expiry and out-of-stock status are calculated from the date and
                quantity.
              </span>
              <FieldError name="status" errors={errors} />
            </label>
          </div>
          {err && (
            <p role="alert" className="mt-3 text-sm text-rose-600">
              {err}
            </p>
          )}
          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              onClick={requestClose}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button disabled={saving} className="btn-primary">
              {saving ? "Saving…" : "Add Medicine"}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
