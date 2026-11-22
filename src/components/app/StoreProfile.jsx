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
  return (
    <section className="card p-6 lg:col-span-2">
      <h2 className="text-lg font-bold">Store profile</h2>
      <ApiFeedback request={request} loadingText="Loading store profile…" />
      {request.data && <ProfileForm profile={request.data} canEdit={canEdit} />}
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
          <label key={key} className="text-sm font-medium">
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
        <p role="alert" className="mt-3 text-sm text-rose-700">
          {write.error}
        </p>
      )}
      {feedback && (
        <p role="status" className="mt-3 text-sm text-brand-700">
          {feedback}
        </p>
      )}
      {canEdit && (
        <button className="btn-primary mt-4" disabled={write.saving}>
          Save store profile
        </button>
      )}
    </form>
  );
}
