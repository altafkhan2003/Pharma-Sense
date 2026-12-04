import { useState } from "react";
import { useApiData } from "../../hooks/useApiData";
import { useWrite } from "../../hooks/useWrite";
import { apiRequest } from "../../services/api";
import { medicinePack } from "../../services/records";
import { ApiFeedback } from "./ApiFeedback";
import { Dialog, DialogHeading } from "./Dialog";

export function MedicineIdentityDialog({ path, medicine, close, onSaved }) {
  const request = useApiData(`${path}/identity`);
  const [draft, setDraft] = useState({});
  const write = useWrite();
  const title = "Review medicine identity";
  const identity = request.data;
  const fields = [
    ["strength", "Strength", 80],
    ["activeIngredient", "Active ingredient", 160],
    ["barcode", "Pack barcode", 64],
  ];

  function value(key) {
    return (
      draft[key] ?? (key === "sourceReference" ? "" : (identity?.[key] ?? ""))
    );
  }

  function submit(event) {
    event.preventDefault();
    write.submit(
      () =>
        apiRequest(`${path}/identity`, {
          method: "PUT",
          body: {
            expectedRevision: identity?.revision ?? null,
            strength: value("strength"),
            activeIngredient: value("activeIngredient"),
            barcode: value("barcode"),
            sourceReference: value("sourceReference"),
            pack: {
              quantity: medicine.packageQuantity,
              packageUnit: medicine.packageUnit,
              baseUnit: medicine.baseUnit,
            },
          },
        }),
      onSaved,
    );
  }

  return (
    <Dialog
      title={title}
      close={close}
      busy={write.saving}
      dirty={Object.keys(draft).length > 0}
    >
      {({ requestClose }) => (
        <section className="dialog-panel max-w-lg">
          <DialogHeading
            title={title}
            description={`${medicine.name} · ${medicine.sku}`}
            onClose={requestClose}
          />
          <div className="dialog-body">
            <ApiFeedback request={request} />
            {identity !== undefined && (
              <form className="space-y-3" onSubmit={submit}>
                <p className="text-sm">
                  Pack to verify ·{" "}
                  {medicinePack(medicine) || "Pack details required"}
                </p>
                {[
                  ...fields,
                  ["sourceReference", "Evidence reference", 250],
                ].map(([key, label, maxLength]) => (
                  <label key={key} className="block text-sm font-medium">
                    {label}
                    <input
                      className="input mt-1"
                      value={value(key)}
                      maxLength={maxLength}
                      required={key === "sourceReference"}
                      onChange={(event) =>
                        setDraft({ ...draft, [key]: event.target.value })
                      }
                    />
                  </label>
                ))}
                {write.error && (
                  <p role="alert" className="api-error">
                    {write.error}
                  </p>
                )}
                <button className="btn-primary" disabled={write.saving}>
                  {write.saving ? "Approving…" : "Approve identity"}
                </button>
              </form>
            )}
          </div>
        </section>
      )}
    </Dialog>
  );
}
