import { Building2 } from "lucide-react";
import { SectionHeading } from "./PageLayout";
import { useState } from "react";
import { apiRequest } from "../../services/api";
import { useApiData } from "../../hooks/useApiData";
import { useWrite } from "../../hooks/useWrite";
import { ApiFeedback } from "./ApiFeedback";

const fields = [
  ["storeName", "Store name"],
  ["ownerName", "Owner name"],
  ["licenseNumber", "License number"],
  ["gstin", "GSTIN"],
  ["address", "Address"],
  ["phone", "Phone"],
  ["email", "Email"],
  ["invoicePrefix", "Invoice prefix"],
];

export function StoreProfile({ canEdit }) {
  const request = useApiData("/settings");
  const invoice = useApiData(canEdit ? "/settings/invoice-profile" : null);
  return (
    <section className="card p-4 sm:p-5 lg:col-span-2">
      <SectionHeading icon={Building2} title="Store profile" />
      {!canEdit && (
        <p className="mt-1 text-sm text-slate-600">
          Only the owner can edit the store profile.
        </p>
      )}
      <ApiFeedback request={request} loadingText="Loading store profile…" />
      {request.data && <ProfileForm profile={request.data} canEdit={canEdit} />}
      {canEdit && (
        <section className="mt-6 border-t pt-4">
          <SectionHeading title="Invoice profile" />
          <ApiFeedback
            request={invoice}
            loadingText="Loading invoice profile…"
          />
          {invoice.data !== undefined && request.data && (
            <InvoiceProfileApproval saved={invoice.data} store={request.data} />
          )}
        </section>
      )}
    </section>
  );
}

function ProfileForm({ profile, canEdit }) {
  const [values, setValues] = useState(() =>
    Object.fromEntries(fields.map(([key]) => [key, profile[key] || ""])),
  );
  const [feedback, setFeedback] = useState("");
  const write = useWrite();

  function submit(event) {
    event.preventDefault();
    if (!canEdit) return;
    setFeedback("");
    write.submit(
      () => apiRequest("/settings", { method: "PUT", body: values }),
      (saved) => {
        setValues(
          Object.fromEntries(fields.map(([key]) => [key, saved[key] || ""])),
        );
        setFeedback("Store profile saved.");
      },
    );
  }

  return (
    <form onSubmit={submit}>
      <fieldset
        disabled={write.saving || !canEdit}
        className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2"
      >
        {fields.map(([key, label]) => (
          <label
            key={key}
            className={`text-sm font-medium ${key === "address" ? "sm:col-span-2" : ""}`}
          >
            {label}
            <input
              className="input mt-1"
              type={
                key === "email" ? "email" : key === "phone" ? "tel" : "text"
              }
              required={key === "storeName"}
              value={values[key]}
              onChange={(event) =>
                setValues({ ...values, [key]: event.target.value })
              }
            />
          </label>
        ))}
      </fieldset>
      {write.error && (
        <p role="alert" className="api-error">
          {write.error}
        </p>
      )}
      {feedback && (
        <p role="status" className="mt-3 text-sm text-brand-700">
          {feedback}
        </p>
      )}
      {canEdit && (
        <div className="mt-4 flex justify-end">
          <button className="btn-primary" disabled={write.saving}>
            Save store profile
          </button>
        </div>
      )}
    </form>
  );
}

const approvalFields = [
  ["sellerName", "Verified seller name", "storeName", 160],
  ["address", "Verified seller address", "address", 500],
  ["gstin", "Seller GSTIN", "gstin", 15],
  ["licenseNumber", "Seller license number", "licenseNumber", 40],
  ["phone", "Seller contact", "phone", 30],
  ["stateName", "Place of supply state or territory", null, 80],
  ["sourceReference", "Seller approval source", null, 500],
];

function InvoiceProfileApproval({ saved, store }) {
  const write = useWrite();
  const [documentType, setDocumentType] = useState(
    saved?.documentType ?? "receipt",
  );
  const [feedback, setFeedback] = useState("");
  const [profileId, setProfileId] = useState(saved?.id ?? null);

  function approve(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setFeedback("");
    write.submit(
      () =>
        apiRequest("/settings/invoice-profile", {
          method: "POST",
          body: { ...data, documentType, previousProfileId: profileId },
        }),
      (profile) => {
        setProfileId(profile.id);
        setFeedback("Invoice profile approved.");
      },
    );
  }

  return (
    <form className="mt-3 space-y-3" onSubmit={approve}>
      <p className="text-sm text-slate-600">
        Approve the seller details that will be saved on future sales.
        {profileId
          ? " An approved profile is active."
          : " Sales currently use the basic receipt."}
      </p>
      <fieldset
        className="grid min-w-0 gap-3 sm:grid-cols-2"
        disabled={write.saving}
      >
        <label className="text-sm font-medium">
          Sales document
          <select
            className="input mt-1"
            value={documentType}
            onChange={(event) => setDocumentType(event.target.value)}
          >
            <option value="receipt">Sales receipt</option>
            <option value="gst_local">Local GST invoice</option>
          </select>
        </label>
        {documentType === "gst_local" && (
          <label className="text-sm font-medium">
            Local GST component
            <select
              className="input mt-1"
              name="localTaxLabel"
              defaultValue={saved?.localTaxLabel ?? ""}
              required
            >
              <option value="">Choose the applicable component</option>
              <option>SGST</option>
              <option>UTGST</option>
            </select>
          </label>
        )}
        {approvalFields.map(([name, label, key, maxLength]) => (
          <label key={name} className="text-sm font-medium">
            {label}
            <input
              className="input mt-1"
              name={name}
              maxLength={maxLength}
              defaultValue={saved?.[name] ?? store?.[key] ?? ""}
              required={
                ["sellerName", "address", "sourceReference"].includes(name) ||
                (documentType === "gst_local" &&
                  ["gstin", "stateName"].includes(name))
              }
            />
          </label>
        ))}
      </fieldset>
      {write.error && (
        <p className="api-error" role="alert">
          {write.error}
        </p>
      )}
      {feedback && <p role="status">{feedback}</p>}
      <button className="btn-secondary" disabled={write.saving}>
        Approve invoice profile
      </button>
    </form>
  );
}
