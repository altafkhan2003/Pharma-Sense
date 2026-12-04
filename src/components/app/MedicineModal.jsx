import { useBusinessDate } from "../../hooks/useApiData";
import { recordPath } from "../../services/records";
import { Dialog, DialogHeading } from "./Dialog";
import { useState } from "react";
import { generateSku } from "../../services/inventory";
import { apiRequest } from "../../services/api";
import { useWrite } from "../../hooks/useWrite";
import { DecimalField } from "../DecimalField";
import { MedicineMaintenanceDialog } from "./MedicineMaintenanceDialog";
import { MedicineNameField } from "./MedicineNameField";
import { MedicineBrandField } from "./MedicineBrandField";

const typeDetails = {
  tablets: {
    label: "Tablets per strip",
    dosageForm: "tablet",
    pack: "strip",
    base: "tablet",
  },
  capsule: {
    label: "Capsules per strip",
    dosageForm: "capsule",
    pack: "strip",
    base: "capsule",
  },
  syrup: {
    label: "Quantity (in ml)",
    dosageForm: "syrup",
    pack: "bottle",
    base: "bottle",
  },
  injection: {
    label: "Volume (in ml)",
    dosageForm: "injection",
    pack: "vial",
    base: "vial",
  },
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

export function MedicineModal({ close, onSaved, onEdited, canAdjust = true }) {
  const businessDate = useBusinessDate();
  const [data, setData] = useState({
    name: "",
    sku: "",
    brand: "",
    category: "Pain Relief",
    stockQty: "",
    type: "tablets",
    typeQuantity: "",
    expiryDate: "",
    minimumStock: "0",
    gstRate: "",
    price: "",
    batchNumber: "",
  });
  const [skuEdited, setSkuEdited] = useState(false);
  const [errors, setErrors] = useState({});
  const [editing, setEditing] = useState(null);
  const { submit: write, saving, error: err } = useWrite();
  const packaging = typeDetails[data.type];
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
    if (saving) return;
    const issues = {};
    for (const key of ["name", "sku", ...(canAdjust ? ["batchNumber"] : [])])
      if (!data[key].trim()) issues[key] = "Required field.";
    if (!Number.isSafeInteger(+data.typeQuantity) || +data.typeQuantity < 1)
      issues.typeQuantity = "Enter a positive whole number.";
    for (const key of ["minimumStock", ...(canAdjust ? ["stockQty"] : [])])
      if (
        data[key] === "" ||
        !Number.isSafeInteger(+data[key]) ||
        +data[key] < 0
      )
        issues[key] = "Enter a whole number of zero or more.";
    if (
      data.gstRate !== "" &&
      (!Number.isFinite(+data.gstRate) ||
        +data.gstRate < 0 ||
        +data.gstRate > 100)
    )
      issues.gstRate = "Enter a GST rate between 0 and 100.";
    if (data.price === "" || !Number.isFinite(+data.price) || +data.price < 0)
      issues.price = "Enter a price of zero or more.";
    if (canAdjust) {
      if (!data.expiryDate) issues.expiryDate = "Choose an expiry date.";
      else if (businessDate && data.expiryDate < businessDate)
        issues.expiryDate = "Expiry date cannot be earlier than today.";
    }
    setErrors(issues);
    if (Object.keys(issues).length) return;
    const sealedContainer = packaging.pack === packaging.base;
    const packageQuantity = sealedContainer ? 1 : Number(data.typeQuantity);
    const quantityOnHand = Number(data.stockQty);
    const stockInBaseUnits = quantityOnHand * packageQuantity;
    if (!Number.isSafeInteger(stockInBaseUnits)) {
      setErrors({ stockQty: "Opening stock is too large." });
      return;
    }
    write(
      () =>
        apiRequest("/medicines", {
          method: "POST",
          body: {
            name: data.name,
            sku: data.sku.toUpperCase(),
            brand: data.brand,
            category: data.category,
            dosageForm: packaging.dosageForm,
            packageQuantity,
            packageUnit: packaging.pack,
            baseUnit: packaging.base,
            unit: packaging.pack,
            sellingPrice: Number(data.price),
            minimumStock: Number(data.minimumStock),
            gstRate: data.gstRate === "" ? null : Number(data.gstRate),
            description: sealedContainer
              ? `${data.typeQuantity} mL per ${packaging.pack}`
              : null,
            looseSaleAllowed: false,
            initialBatch: canAdjust
              ? {
                  batchNumber: data.batchNumber,
                  expiryDate: data.expiryDate,
                  quantityOnHand,
                  stockInBaseUnits,
                }
              : undefined,
          },
        }),
      (medicine) => {
        onSaved?.(medicine);
        close();
      },
    );
  }
  if (editing) {
    return (
      <MedicineMaintenanceDialog
        medicine={editing}
        path={recordPath("medicines", editing.id)}
        mode="catalogue"
        close={() => setEditing(null)}
        onSaved={(medicine) => {
          onEdited?.(medicine);
          close();
        }}
      />
    );
  }

  return (
    <Dialog
      title="Add Medicine"
      close={close}
      busy={saving}
      dirty={Boolean(
        data.name || data.brand || data.stockQty || data.batchNumber,
      )}
    >
      {({ requestClose }) => (
        <form onSubmit={submit} noValidate className="dialog-panel max-w-2xl">
          <DialogHeading
            title="Add Medicine"
            description="Add an item to your pharmacy inventory."
            onClose={requestClose}
          />
          <div className="dialog-body">
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <MedicineNameField
                value={data.name}
                onChange={(name) => update("name", name)}
                onSelect={setEditing}
                error={errors.name}
                disabled={saving}
              />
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
                  aria-describedby={
                    errors.sku ? "medicine-sku-error" : undefined
                  }
                  className="input mt-1"
                />
                <FieldError name="sku" errors={errors} />
                <span className="mt-1 block text-xs font-normal text-slate-400">
                  Generated from name, brand, and stock. You can edit it.
                </span>
              </label>
              <MedicineBrandField
                value={data.brand}
                onChange={(brand) => update("brand", brand)}
              />
              {canAdjust && (
                <label className="text-sm font-medium">
                  Opening stock ({packaging.pack}s)
                  <input
                    required
                    type="number"
                    min="0"
                    value={data.stockQty}
                    onChange={(e) => update("stockQty", e.target.value)}
                    aria-invalid={Boolean(errors.stockQty)}
                    aria-describedby={
                      errors.stockQty ? "medicine-stockQty-error" : undefined
                    }
                    className="input mt-1"
                  />
                  <FieldError name="stockQty" errors={errors} />
                </label>
              )}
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
              {canAdjust && (
                <label className="text-sm font-medium">
                  Expiry Date
                  <input
                    required
                    type="date"
                    min={businessDate}
                    value={data.expiryDate}
                    onChange={(e) => update("expiryDate", e.target.value)}
                    onInput={(e) => update("expiryDate", e.target.value)}
                    aria-invalid={Boolean(errors.expiryDate)}
                    aria-describedby={
                      errors.expiryDate
                        ? "medicine-expiryDate-error"
                        : undefined
                    }
                    className="input mt-1"
                  />
                  <FieldError name="expiryDate" errors={errors} />
                </label>
              )}
              <div>
                <DecimalField
                  label="Selling price per pack (₹, GST inclusive)"
                  required
                  value={data.price}
                  onValueChange={(value) => update("price", value)}
                  aria-invalid={Boolean(errors.price)}
                  aria-describedby={
                    errors.price ? "medicine-price-error" : undefined
                  }
                />
                <FieldError name="price" errors={errors} />
              </div>
              {canAdjust && (
                <label className="text-sm font-medium">
                  Opening stock value at selling price (₹)
                  <input
                    readOnly
                    value={totalPrice.toLocaleString("en-IN", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                    className="input mt-1 cursor-not-allowed bg-slate-50 text-slate-500"
                  />
                </label>
              )}
              {canAdjust && (
                <label className="text-sm font-medium">
                  Batch Number
                  <input
                    required
                    value={data.batchNumber}
                    onChange={(e) => update("batchNumber", e.target.value)}
                    aria-invalid={Boolean(errors.batchNumber)}
                    aria-describedby={
                      errors.batchNumber
                        ? "medicine-batchNumber-error"
                        : undefined
                    }
                    className="input mt-1"
                  />
                  <FieldError name="batchNumber" errors={errors} />
                </label>
              )}
              <label className="text-sm font-medium">
                Minimum stock (packs)
                <input
                  className="input mt-1"
                  type="number"
                  value={data.minimumStock}
                  min="0"
                  step="1"
                  onChange={(event) =>
                    update("minimumStock", event.target.value)
                  }
                  aria-invalid={Boolean(errors.minimumStock)}
                  aria-describedby={
                    errors.minimumStock
                      ? "medicine-minimumStock-error"
                      : undefined
                  }
                />
                <FieldError name="minimumStock" errors={errors} />
              </label>
              <div>
                <DecimalField
                  label="GST rate (%)"
                  value={data.gstRate}
                  max={100}
                  onValueChange={(value) => update("gstRate", value)}
                  aria-invalid={Boolean(errors.gstRate)}
                  aria-describedby={
                    errors.gstRate ? "medicine-gstRate-error" : undefined
                  }
                />
                <FieldError name="gstRate" errors={errors} />
              </div>
            </div>
            {err && (
              <p role="alert" className="api-error">
                {err}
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
            <button disabled={saving} className="btn-primary">
              {saving ? "Saving…" : "Add Medicine"}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
