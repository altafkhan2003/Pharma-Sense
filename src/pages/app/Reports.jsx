import { useState } from "react";
import { BarChart3, Download } from "lucide-react";
import { PageHeading } from "../../components/AppShell";
import { Layout, Table, money } from "../../components/app/PageLayout";
import { exportCsv } from "../../services/export";
import { useApiPage } from "../../hooks/useApiData";
import { ApiFeedback, Pagination } from "../../components/app/ApiFeedback";
import {
  fetchAllPages,
  expiryView,
  invoiceView,
  medicineView,
  orderView,
  statusLabel,
} from "../../services/records";
import { useCurrentUser } from "../../components/auth/Protected";
import { can } from "../../services/permissions";
import { useWrite } from "../../hooks/useWrite";

const reports = {
  inventory: {
    label: "Inventory",
    permission: "inventory.view",
    statuses: [
      "in_stock",
      "low_stock",
      "out_of_stock",
      "expiring_soon",
      "expired",
    ],
    headers: ["Medicine", "SKU", "Brand", "Stock", "Status", "Expiry"],
    row: (record) => {
      const x = medicineView(record);
      return [
        x.name,
        x.sku,
        x.brand,
        x.stockQty,
        x.statuses.map(statusLabel).join(" · "),
        x.expiryDate,
      ];
    },
  },
  expiry: {
    label: "Expiry",
    permission: "inventory.view",
    statuses: [
      ["week", "Due in 7 days"],
      ["month", "Due in 8–30 days"],
      ["expiring_soon", "Expiring soon"],
      "expired",
      "safe",
    ],
    headers: [
      "Medicine",
      "Brand",
      "Batch",
      "Expiry date",
      "Days left",
      "State",
    ],
    row: (record) => {
      const x = expiryView(record);
      return [
        x.name,
        x.brand,
        x.batch,
        x.date,
        x.days,
        { week: "Due in 7 days", month: "Due in 8–30 days" }[x.state] ||
          statusLabel(x.state),
      ];
    },
  },
  sales: {
    label: "Sales",
    permission: "sales.view",
    statuses: ["paid", "pending", "partial", "refunded", "cancelled"],
    headers: ["Invoice", "Customer", "Items", "Payment", "Amount", "Status"],
    row: (record) => {
      const x = invoiceView(record);
      return [
        x.invoiceNumber,
        x.customer,
        x.items,
        x.payment,
        x.total,
        x.status,
      ];
    },
  },
  orders: {
    label: "Purchase orders",
    permission: "orders.view",
    statuses: [
      "processing",
      "in_transit",
      "partially_received",
      "delayed",
      "received",
      "cancelled",
    ],
    headers: ["Order", "Supplier", "Items", "Expected", "Amount", "Status"],
    row: (record) => {
      const x = orderView(record);
      return [
        x.orderNumber,
        x.supplier,
        x.items,
        x.expectedDeliveryDate,
        x.amount,
        x.deliveryStatus === "Delayed" && x.status !== "Delayed"
          ? `${x.status} · Delayed`
          : x.status,
      ];
    },
  },
};

export function Reports() {
  const user = useCurrentUser();
  const available = Object.entries(reports).filter(([, report]) =>
    can(user, report.permission),
  );
  const [selection, setSelection] = useState("");
  const kind = available.some(([key]) => key === selection)
    ? selection
    : available[0]?.[0];
  const [filters, setFilters] = useState({});
  const currentFilters = filters.kind === kind ? filters.values : {};
  const [status, setStatus] = useState("");
  const path = kind ? `/reports/${kind}` : null;
  const request = useApiPage(path, currentFilters);
  const report = reports[kind];
  const rows = report ? request.items.map(report.row) : [];
  const { submit: downloadRequest, saving, error, setError } = useWrite();
  function download() {
    setStatus("");
    downloadRequest(
      async () => {
        const records = await fetchAllPages(path, currentFilters);
        exportCsv(
          `pharma-sense-${kind}.csv`,
          report.headers,
          records.map(report.row),
        );
      },
      () => setStatus(`${report.label} CSV download started.`),
    );
  }
  function updateFilter(key, value) {
    setFilters({ kind, values: { ...currentFilters, [key]: value } });
    setStatus("");
    setError("");
  }

  return (
    <Layout>
      <PageHeading
        icon={BarChart3}
        title="Reports"
        description="Review pharmacy records and export a CSV."
      />
      {!report ? (
        <p className="card p-5 text-sm text-slate-600">
          Ask the owner for access to an inventory, sales, or purchase order
          module to view its reports.
        </p>
      ) : (
        <section className="card p-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <label className="w-full max-w-xs text-sm font-medium">
              Report
              <select
                className="input mt-1"
                value={kind}
                disabled={saving}
                onChange={(e) => {
                  setSelection(e.target.value);
                  setFilters({});
                  setStatus("");
                  setError("");
                }}
              >
                {available.map(([key, { label }]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="btn-primary"
              onClick={download}
              disabled={
                saving ||
                request.loading ||
                Boolean(request.error) ||
                !request.total
              }
            >
              <Download size={18} /> {saving ? "Preparing CSV…" : "Export CSV"}
            </button>
          </div>
          <fieldset
            disabled={saving}
            className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <label className="text-sm font-medium">
              Search records
              <input
                className="input mt-1"
                type="search"
                maxLength={200}
                value={currentFilters.q || ""}
                onChange={(event) => updateFilter("q", event.target.value)}
              />
            </label>
            <label className="text-sm font-medium">
              Status
              <select
                className="input mt-1"
                value={currentFilters.status || "all"}
                onChange={(event) => updateFilter("status", event.target.value)}
              >
                <option value="all">All</option>
                {report.statuses.map((entry) => {
                  const [value, label] = Array.isArray(entry)
                    ? entry
                    : [entry, statusLabel(entry)];
                  return (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  );
                })}
              </select>
            </label>
            {["sales", "orders"].includes(kind) &&
              [
                ["from", "From date"],
                ["to", "To date"],
              ].map(([key, label]) => (
                <label key={key} className="text-sm font-medium">
                  {label}
                  <input
                    className="input mt-1"
                    type="date"
                    value={currentFilters[key] || ""}
                    onChange={(event) => updateFilter(key, event.target.value)}
                  />
                </label>
              ))}
            {kind === "sales" && (
              <label className="text-sm font-medium">
                Payment method
                <select
                  className="input mt-1"
                  value={currentFilters.paymentMethod || ""}
                  onChange={(event) =>
                    updateFilter("paymentMethod", event.target.value)
                  }
                >
                  <option value="">All</option>
                  {["Cash", "UPI", "Card", "Credit"].map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
            )}
            {kind === "inventory" && (
              <>
                <label className="text-sm font-medium">
                  Category
                  <input
                    className="input mt-1"
                    maxLength={100}
                    value={currentFilters.category || ""}
                    onChange={(event) =>
                      updateFilter("category", event.target.value)
                    }
                  />
                </label>
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={currentFilters.includeInactive === true}
                    onChange={(event) =>
                      updateFilter("includeInactive", event.target.checked)
                    }
                  />
                  Include inactive medicines
                </label>
              </>
            )}
            {kind === "expiry" && (
              <label className="text-sm font-medium">
                Maximum days to expiry
                <input
                  className="input mt-1"
                  type="number"
                  min={0}
                  max={36500}
                  step={1}
                  value={currentFilters.days || ""}
                  onChange={(event) => updateFilter("days", event.target.value)}
                />
              </label>
            )}
          </fieldset>
          <ApiFeedback request={request} loadingText="Loading report…" />
          {request.data && (
            <p className="mt-4 text-sm text-slate-500">
              {request.total} records
              {request.data.summary?.totalAmount != null &&
                ` · Total ${money(request.data.summary.totalAmount)}`}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-3 text-sm text-rose-700">
              {error}
            </p>
          )}
          {status && (
            <p role="status" className="mt-3 text-sm text-brand-700">
              {status}
            </p>
          )}
          {rows.length ? (
            <div className="mt-5">
              <Table>
                <thead className="table-head">
                  <tr>
                    {report.headers.map((h) => (
                      <th scope="col" className="px-4 py-3" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => (
                    <tr key={i}>
                      {row.map((cell, j) => (
                        <td className="table-cell" key={j}>
                          {["Amount"].includes(report.headers[j])
                            ? money(cell)
                            : String(cell ?? "")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          ) : (
            request.data && (
              <div className="mt-5 rounded-xl bg-slate-50 p-8 text-center text-slate-600">
                No {report.label.toLowerCase()} records match these filters.
              </div>
            )
          )}
          <Pagination request={request} />
        </section>
      )}
    </Layout>
  );
}
