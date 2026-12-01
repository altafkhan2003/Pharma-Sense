import { AppShell } from "../AppShell";

export function Layout({ children }) {
  return <AppShell>{children}</AppShell>;
}

export function Table({ children }) {
  return (
    <div
      className="overflow-x-auto"
      tabIndex={0}
      role="region"
      aria-label="Scrollable data table"
    >
      <table className="w-full min-w-[760px]">{children}</table>
    </div>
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

export const inventoryTone = {
  "In Stock": "bg-emerald-50 text-emerald-700",
  "Low Stock": "bg-amber-50 text-amber-700",
  "Expiring Soon": "bg-orange-50 text-orange-700",
  "Out of Stock": "bg-rose-50 text-rose-700",
  Expired: "bg-rose-100 text-rose-800",
};
