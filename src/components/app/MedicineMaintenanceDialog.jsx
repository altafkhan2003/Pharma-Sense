import { useState } from "react";
import { apiRequest } from "../../services/api";
import { useWrite } from "../../hooks/useWrite";
import { Dialog, DialogHeading } from "./Dialog";
import { DecimalField } from "../DecimalField";

const catalogueFields = [
  ["name", "Medicine name"],
  ["sku", "SKU"],
  ["brand", "Brand"],
  ["category", "Category"],
  ["packageUnit", "Pack name"],
  ["baseUnit", "Base unit"],
  ["packageQuantity", "Base units per pack", 1],
  ["sellingPrice", "Selling price per pack (₹, GST inclusive)", 0, true],
  [
    "unitSellingPrice",
    "Selling price per loose unit (₹, GST inclusive)",
    0,
    true,
  ],
  ["gstRate", "Verified GST rate (%)", 0, true],
  ["hsnCode", "Verified HSN code"],
  ["minimumStock", "Minimum stock in packs", 0],
];
const batchFields = [
  ["batchNumber", "Batch number"],
  ["expiryDate", "Expiry date"],
  ["quantityOnHand", "Pack quantity", 1],
  ["purchasePricePerPack", "Purchase cost per pack (₹)", 0, true],
  ["mrp", "MRP per pack (₹)", 0, true],
];

export function MedicineMaintenanceDialog({
  medicine,
  path,
  mode,
  canAdjust,
  close,
  onSaved,
}) {
  const editing = mode === "catalogue";
  const title = editing ? "Edit catalogue entry" : "Add batch";
  const fields = editing
    ? catalogueFields
    : batchFields.filter(([key]) => canAdjust || key !== "quantityOnHand");
  const [initial] = useState(() =>
    Object.fromEntries(
      fields.map(([key]) => [
        key,
        editing && !(key === "sellingPrice" && medicine.catalogueOnly)
          ? String(medicine[key] ?? "")
          : "",
      ]),
    ),
  );
  const [values, setValues] = useState(initial);
  const [loose, setLoose] = useState(Boolean(medicine.looseSaleAllowed));
  const write = useWrite();

  function submit(event) {
    event.preventDefault();
    const body = editing
      ? {
          ...values,
          dosageForm: medicine.dosageForm,
          unit: values.packageUnit,
          description: medicine.description,
          looseSaleAllowed: loose,
          unitSellingPrice:
            values.unitSellingPrice === ""
              ? null
              : Number(values.unitSellingPrice),
          packageQuantity:
            values.packageQuantity === ""
              ? null
              : Number(values.packageQuantity),
          sellingPrice: Number(values.sellingPrice),
          gstRate: values.gstRate === "" ? null : Number(values.gstRate),
          minimumStock: Number(values.minimumStock),
        }
      : {
          batchNumber: values.batchNumber,
          expiryDate: values.expiryDate,
          quantityOnHand: Number(values.quantityOnHand || 0),
          stockInBaseUnits:
            Number(values.quantityOnHand || 0) *
            (medicine.packageQuantity || 1),
          mrp: values.mrp === "" ? null : Number(values.mrp),
          purchasePricePerPack:
            values.purchasePricePerPack === ""
              ? null
              : Number(values.purchasePricePerPack),
        };
    write.submit(
      () =>
        apiRequest(editing ? path : `${path}/batches`, {
          method: editing ? "PUT" : "POST",
          body,
        }),
      onSaved,
    );
  }

  return (
    <Dialog
      title={title}
      close={close}
      busy={write.saving}
      dirty={
        loose !== Boolean(medicine.looseSaleAllowed) ||
        Object.keys(values).some((key) => values[key] !== initial[key])
      }
    >
      {({ requestClose }) => (
        <form className="dialog-panel max-w-2xl" onSubmit={submit}>
          <DialogHeading
            title={title}
            description={medicine.name}
            onClose={requestClose}
          />
          <div className="dialog-body">
            {editing && (
              <p className="mt-3 text-sm text-slate-500">
                Verify the pack size, selling price, and GST rate before selling
                this medicine.
              </p>
            )}
            <fieldset
              disabled={write.saving}
              className="grid min-w-0 gap-3 sm:grid-cols-2"
            >
              {editing && (
                <label className="flex items-center gap-2 text-sm font-medium sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={loose}
                    onChange={(event) => setLoose(event.target.checked)}
                  />
                  Allow loose unit sales
                </label>
              )}
              {fields
                .filter(([key]) => key !== "unitSellingPrice" || loose)
                .map(([key, label, min, decimal]) =>
                  decimal ? (
                    <DecimalField
                      key={key}
                      label={label}
                      min={min}
                      max={key === "gstRate" ? 100 : undefined}
                      required={
                        key === "sellingPrice" || key === "unitSellingPrice"
                      }
                      value={values[key]}
                      onValueChange={(value) =>
                        setValues({ ...values, [key]: value })
                      }
                    />
                  ) : (
                    <label key={key} className="text-sm font-medium">
                      {label}
                      <input
                        className="input mt-1"
                        type={
                          min !== undefined
                            ? "number"
                            : key === "expiryDate"
                              ? "date"
                              : "text"
                        }
                        min={min}
                        step={min !== undefined ? 1 : undefined}
                        required={
                          !["brand", "category", "hsnCode"].includes(key)
                        }
                        maxLength={key === "hsnCode" ? 20 : undefined}
                        value={values[key]}
                        onInput={
                          key === "expiryDate"
                            ? (event) =>
                                setValues({
                                  ...values,
                                  [key]: event.currentTarget.value,
                                })
                            : undefined
                        }
                        onChange={(event) =>
                          setValues({ ...values, [key]: event.target.value })
                        }
                      />
                    </label>
                  ),
                )}
            </fieldset>
            {write.error && (
              <p role="alert" className="api-error">
                {write.error}
              </p>
            )}
          </div>
          <div className="dialog-actions">
            <button
              className="btn-secondary"
              type="button"
              onClick={requestClose}
              disabled={write.saving}
            >
              Cancel
            </button>
            <button className="btn-primary" disabled={write.saving}>
              {write.saving ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
