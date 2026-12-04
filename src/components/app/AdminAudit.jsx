import { History } from "lucide-react";
import { useApiPage } from "../../hooks/useApiData";
import { ApiFeedback, Pagination } from "./ApiFeedback";
import { SectionHeading, Table } from "./PageLayout";

const actions = {
  "batch.hold": "Batch placed on hold",
  "batch.recall": "Batch recall recorded",
  "batch.release": "Batch released",
  "batch.dispose": "Batch disposed",
  "account.created": "Account created",
  "account.updated": "Account updated",
  "account.password_reset": "Password reset by administrator",
  "account.recovery_completed": "Account recovery completed",
  "catalogue.identity_approved": "Medicine identity approved",
  "catalogue.created": "Catalogue item added",
  "catalogue.updated": "Catalogue item edited",
  "catalogue.archived": "Catalogue item archived",
  "catalogue.reactivated": "Catalogue item reactivated",
  "catalogue.gst_approved": "Catalogue GST approved",
  "lot.price_approved": "Lot price approved",
  "supplier.created": "Supplier added",
  "supplier.updated": "Supplier updated",
  "payment.credit_settled": "Customer credit settled",
  "payment.supplier_paid": "Supplier payment recorded",
  "order.received": "Purchase order receipt status changed",
  "order.transitioned": "Purchase order status changed",
  "order.short_closed": "Purchase order short closed",
  "order.payable_approved": "Payable approved",
  "settings.updated": "Store profile updated",
  "settings.invoice_profile_approved": "Invoice profile approved",
};

function values(record) {
  return Object.entries(record).map(([key, value]) => {
    const name = key.replaceAll("_", " ").replace(/([a-z])([A-Z])/g, "$1 $2");
    const text = Array.isArray(value)
      ? value.join(", ") || "None"
      : value == null
        ? "—"
        : String(value);
    return (
      <li key={key}>
        <span className="capitalize">{name}</span> · {text}
      </li>
    );
  });
}

export function AdminAudit() {
  const audit = useApiPage("/settings/admin-audit", {}, 10);
  return (
    <section className="card p-4 sm:p-5 lg:col-span-2">
      <SectionHeading
        icon={History}
        title="Administrative history"
        action={
          <button
            className="btn-secondary"
            type="button"
            onClick={audit.refresh}
          >
            Reload administrative history
          </button>
        }
      />
      <ApiFeedback request={audit} />
      {!audit.loading && !audit.error && !audit.total && (
        <p className="mt-3 text-sm text-slate-500">
          No administrative changes have been recorded.
        </p>
      )}
      {audit.items.length > 0 && (
        <Table label="Administrative history">
          <thead>
            <tr>
              {["Time (UTC)", "Event", "Actor", "Record", "Change"].map(
                (label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {audit.items.map((event) => (
              <tr key={event.id}>
                <td>
                  <time dateTime={event.occurredAt}>
                    {event.occurredAt.slice(0, 19).replace("T", " ")}
                  </time>
                </td>
                <td>{actions[event.action] || event.action}</td>
                <td>
                  {event.actorId
                    ? `Account #${event.actorId}`
                    : "System or first-run setup"}
                </td>
                <td className="capitalize">
                  {event.targetType.replaceAll("_", " ")} #{event.targetId}
                </td>
                <td>
                  <details>
                    <summary className="cursor-pointer">View change</summary>
                    <dl className="space-y-1 text-xs">
                      <dt className="font-semibold">Before</dt>
                      <dd>
                        {Object.keys(event.before).length ? (
                          <ul>{values(event.before)}</ul>
                        ) : (
                          "—"
                        )}
                      </dd>
                      <dt className="font-semibold">After</dt>
                      <dd>
                        {Object.keys(event.after).length ? (
                          <ul>{values(event.after)}</ul>
                        ) : (
                          "—"
                        )}
                      </dd>
                    </dl>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <Pagination request={audit} />
    </section>
  );
}
