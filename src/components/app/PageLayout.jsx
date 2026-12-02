import { statusKey, statusLabel } from "../../services/records";
import { AppShell } from "../AppShell";

export function Layout({ children }) {
  return <AppShell>{children}</AppShell>;
}

export function Table({ children, minWidth = 680 }) {
  return (
    <div
      className="table-scroll"
      tabIndex={0}
      role="region"
      aria-label="Scrollable data table"
    >
      <table
        className="data-table"
        style={{ "--table-min-width": `${minWidth}px` }}
      >
        {children}
      </table>
    </div>
  );
}

export function SectionHeading({ icon: Icon, title, action }) {
  return (
    <header className="section-heading">
      <h2>
        {Icon && <Icon size={18} aria-hidden="true" />}
        {title}
      </h2>
      {action}
    </header>
  );
}

export function RecordFacts({ items }) {
  return (
    <dl className="record-facts">
      {items.map(([label, value]) => (
        <div className="min-w-0" key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export const money = (value) =>
  value == null
    ? "—"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 2,
      }).format(value);

const inventoryTone = {
  in_stock: "bg-emerald-50 text-emerald-700",
  low_stock: "bg-amber-50 text-amber-700",
  expiring_soon: "bg-orange-50 text-orange-700",
  out_of_stock: "bg-rose-50 text-rose-700",
  expired: "bg-rose-100 text-rose-800",
};

export function InventoryStatuses({ statuses }) {
  return (
    <div className="flex flex-wrap gap-1">
      {statuses.map((status) => (
        <span key={status} className={`status ${inventoryTone[status] || ""}`}>
          {statusLabel(status)}
        </span>
      ))}
    </div>
  );
}

export function InvoiceStatus({ status }) {
  const tone =
    statusKey(status) === "paid"
      ? "bg-emerald-50 text-emerald-700"
      : "bg-amber-50 text-amber-700";
  return <span className={`status ${tone}`}>{statusLabel(status)}</span>;
}
