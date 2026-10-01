import { Dialog } from "./Dialog";
import { useState } from "react";
import { saveSupplier } from "../../services/suppliers";

const blankSupplier = {
  name: "",
  contactPerson: "",
  phone: "",
  email: "",
  address: "",
  paymentTerms: "30 days",
  categories: "",
  gstin: "",
  status: "Active",
};

export function SupplierModal({ close, supplier, onSaved }) {
  const [form, setForm] = useState(supplier || blankSupplier);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const editing = Boolean(supplier);
  function update(event) {
    setFieldErrors((current) => ({
      ...current,
      [event.target.name]: undefined,
    }));
    setForm((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }));
  }
  function submit(event) {
    event.preventDefault();
    if (saving) return;
    const issues = {};
    for (const key of [
      "name",
      "contactPerson",
      "phone",
      "email",
      "paymentTerms",
      "address",
      "categories",
    ])
      if (!form[key].trim()) issues[key] = "Required field.";
    if (
      form.email.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())
    )
      issues.email = "Enter a valid email address.";
    if (form.phone.trim() && form.phone.replace(/\D/g, "").length < 10)
      issues.phone = "Enter a valid phone number.";
    setFieldErrors(issues);
    if (Object.keys(issues).length) return;
    setSaving(true);
    try {
      saveSupplier({
        ...form,
        name: form.name.trim(),
        contactPerson: form.contactPerson.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        address: form.address.trim(),
        paymentTerms: form.paymentTerms.trim(),
        categories: form.categories.trim(),
        gstin: form.gstin.trim(),
        ...(editing
          ? {}
          : {
              lastOrderDate: "No orders yet",
              outstandingAmount: 0,
              followUp: false,
              monthlyOrderValue: 0,
            }),
      });
      onSaved();
      close();
    } catch (saveError) {
      setError(
        saveError.message ||
          "Could not save the supplier in this browser. Your entries are still here.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog
      title="Supplier details"
      close={close}
      dirty={JSON.stringify(form) !== JSON.stringify(supplier || blankSupplier)}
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
                {editing ? "EDIT SUPPLIER" : "NEW SUPPLIER"}
              </p>
              <h2 className="mt-1 text-xl font-bold">
                {editing ? "Update supplier details" : "Add a supplier"}
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Keep your supplier directory current and easy to reach.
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
          {error && (
            <p
              role="alert"
              className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700"
            >
              {error}
            </p>
          )}
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {[
              ["name", "Supplier name", true],
              ["contactPerson", "Contact person", true],
              ["phone", "Phone", true],
              ["email", "Email", true, "email"],
              ["paymentTerms", "Payment terms", true],
              ["gstin", "GSTIN", false],
            ].map(([name, label, required, type = "text"]) => (
              <label key={name} className="text-sm font-medium">
                {label}
                <input
                  name={name}
                  type={type}
                  required={required}
                  className="input mt-1"
                  value={form[name]}
                  onChange={update}
                  aria-invalid={Boolean(fieldErrors[name])}
                  aria-describedby={
                    fieldErrors[name] ? `supplier-${name}-error` : undefined
                  }
                />
                {fieldErrors[name] && (
                  <span
                    id={`supplier-${name}-error`}
                    className="mt-1 block text-xs text-rose-700"
                  >
                    {fieldErrors[name]}
                  </span>
                )}
              </label>
            ))}
            <label className="text-sm font-medium sm:col-span-2">
              Address
              <textarea
                name="address"
                required
                className="input mt-1 min-h-20"
                value={form.address}
                onChange={update}
                aria-invalid={Boolean(fieldErrors.address)}
                aria-describedby={
                  fieldErrors.address ? "supplier-address-error" : undefined
                }
              />
              {fieldErrors.address && (
                <span
                  id="supplier-address-error"
                  className="mt-1 block text-xs text-rose-700"
                >
                  {fieldErrors.address}
                </span>
              )}
            </label>
            <label className="text-sm font-medium sm:col-span-2">
              Supplied categories
              <input
                name="categories"
                required
                className="input mt-1"
                value={form.categories}
                onChange={update}
                aria-invalid={Boolean(fieldErrors.categories)}
                aria-describedby={
                  fieldErrors.categories
                    ? "supplier-categories-error"
                    : undefined
                }
                placeholder="e.g. Tablets, Syrups, OTC"
              />
              {fieldErrors.categories && (
                <span
                  id="supplier-categories-error"
                  className="mt-1 block text-xs text-rose-700"
                >
                  {fieldErrors.categories}
                </span>
              )}
            </label>
          </div>
          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              onClick={requestClose}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button disabled={saving} className="btn-primary">
              {saving ? "Saving…" : editing ? "Save changes" : "Add supplier"}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
