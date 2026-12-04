import { useState } from "react";
import { Download, SlidersHorizontal } from "lucide-react";
import { PageHeading } from "../../components/AppShell";
import {
  Layout,
  SectionHeading,
  Table,
  money,
} from "../../components/app/PageLayout";
import { InvoiceFilters } from "../../components/app/InvoiceFilters";
import { exportCsv } from "../../services/export";
import { useApiPage, useDebouncedFilters } from "../../hooks/useApiData";
import { ApiFeedback, Pagination } from "../../components/app/ApiFeedback";
import { fetchReportSnapshot, statusLabel } from "../../services/records";
import { useCurrentUser } from "../../components/auth/Protected";
import { can, paymentPilotActive } from "../../services/permissions";
import { useWrite } from "../../hooks/useWrite";

const reports = {
  inventory: {
    label: "Stock",
    permission: "inventory.view",
    columns: [
      ["Medicine", "medicineName"],
      ["SKU", "sku"],
      ["Category", "category"],
      ["Batch", "batchNumber"],
      ["Expiry date", "expiryDate"],
      ["Supplier", "supplierName"],
      ["Pack quantity", "quantityOnHand"],
      ["Pack unit", "packageUnit"],
      ["Loose quantity", "looseQuantity"],
      ["Base unit", "baseUnit"],
      ["Lot status", "qualityStatus", statusLabel],
    ],
  },
  expiry: {
    label: "Expiry",
    permission: "inventory.view",
    statuses: [
      ["week", "Due in 7 days"],
      ["month", "Due in 8–30 days"],
      "expiring_soon",
      "expired",
      "held",
      "safe",
    ],
    columns: [
      ["Medicine", "medicineName"],
      ["Brand", "brand"],
      ["Batch", "batchNumber"],
      ["Expiry date", "expiryDate"],
      ["Days left", "daysRemaining"],
      ["Supplier", "supplierName"],
      ["Pack quantity", "quantityOnHand"],
      ["Pack unit", "packageUnit"],
      ["Loose quantity", "looseQuantity"],
      ["Base unit", "baseUnit"],
      ["Status", "status", statusLabel],
    ],
  },
  sales: {
    label: "Sales",
    permission: "sales.view",
    columns: [
      ["Invoice", "invoiceNumber"],
      ["Invoice date", "saleDate"],
      ["Customer", "customerName"],
      ["Medicine", "medicineName"],
      ["Quantity", "quantity"],
      ["Unit", "unitSnapshot"],
      ["Line total", "lineTotal", null, money],
      ["Payment method", "paymentMethod"],
      ["Settlement method", "settlementMethod"],
      ["Status", "paymentStatus", statusLabel],
    ],
  },
  credit: {
    label: "Credit due",
    permission: "sales.view",
    columns: [
      ["Invoice", "invoiceNumber"],
      ["Invoice date", "saleDate"],
      ["Customer", "customerName"],
      ["Phone", "customerPhone"],
      ["Credit outstanding", "amountDue", null, money],
      ["Days since invoice", "ageDays"],
    ],
  },
  "supplier-due": {
    label: "Supplier due",
    permission: "orders.view",
    phased: true,
    columns: [
      ["Order", "orderNumber"],
      ["Order date", "orderDate"],
      ["Supplier", "supplierName"],
      ["Approved payable", "payableAmount", null, money],
      ["Posted payments", "amountPaid", null, money],
      ["Balance due", "amountDue", null, money],
      ["Days since approval", "daysSinceApproval"],
    ],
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
      "short_closed",
      "unpaid_received",
      "cancelled",
    ],
    columns: [
      ["Order", "orderNumber"],
      ["Date", "orderDate"],
      ["Supplier", "supplierName"],
      ["Medicine", "medicineName"],
      ["Ordered quantity", "quantityOrdered"],
      ["Received quantity", "quantityReceived"],
      ["Short-closed quantity", "quantityShortClosed"],
      ["Unit", "packageUnit"],
      ["Cost per pack", "unitCost", null, money],
      ["Quoted line total", "lineTotal", null, money],
      ["Order receipt cost", "receivedAmount", null, money],
      ["Approved order payable", "payableAmount", null, money],
      ["Order paid", "amountPaid", null, money],
      ["Order balance", "payableBalance", null, money],
      ["Status", "status", statusLabel],
      ["Delivery status", "displayStatus", statusLabel],
    ],
  },
};

export function Reports() {
  const user = useCurrentUser();
  const available = Object.entries(reports).filter(
    ([, report]) =>
      can(user, report.permission) &&
      (!report.phased || paymentPilotActive(user)),
  );
  const [selection, setSelection] = useState("");
  const kind = available.some(([key]) => key === selection)
    ? selection
    : available[0]?.[0];
  const [filters, setFilters] = useState({});
  const currentFilters = filters.kind === kind ? filters.values : {};
  const [status, setStatus] = useState("");
  const path = kind ? `/reports/${kind}` : null;
  const { filters: appliedFilters, pending } = useDebouncedFilters(
    currentFilters,
    ["q", "customer", "medicine", "supplier", "category"],
    kind,
  );
  const query = { ...appliedFilters, detail: true };
  const request = useApiPage(path, query, 20, undefined, {
    keepPrevious: true,
  });
  const report = reports[kind];
  const columns = report?.columns || [];
  const { submit: downloadRequest, saving, error, setError } = useWrite();
  function download() {
    setStatus("");
    downloadRequest(
      async () => {
        const records = await fetchReportSnapshot(path, query);
        exportCsv(
          `pharma-sense-${kind}.csv`,
          columns.map(([label]) => label),
          records.map((record) =>
            columns.map(([, key, format]) =>
              format ? format(record[key]) : record[key],
            ),
          ),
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
        title="Reports"
        description="Review pharmacy records and export a CSV."
        action={
          report && (
            <button
              className="btn-primary"
              onClick={download}
              disabled={
                saving ||
                pending ||
                request.loading ||
                Boolean(request.error) ||
                !request.total
              }
            >
              <Download size={18} /> {saving ? "Preparing CSV…" : "Export CSV"}
            </button>
          )
        }
      />
      {!report ? (
        <p className="card p-5 text-sm text-slate-600">
          Ask the owner for access to an inventory, sales, or purchase order
          module to view its reports.
        </p>
      ) : (
        <>
          <section className="card p-4 sm:p-5">
            <SectionHeading icon={SlidersHorizontal} title="Report filters" />
            <fieldset
              disabled={saving}
              className="mt-4 grid min-w-0 gap-3 min-[390px]:grid-cols-2"
            >
              <label className="text-sm font-medium">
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

              <label className="text-sm font-medium">
                Search records
                <input
                  className="input mt-1"
                  type="search"
                  maxLength={200}
                  aria-describedby="report-search-help"
                  value={currentFilters.q || ""}
                  onChange={(event) => updateFilter("q", event.target.value)}
                />
                <span
                  id="report-search-help"
                  className="mt-1 block text-xs text-slate-500"
                >
                  {kind === "expiry"
                    ? "Search by medicine, brand, or batch."
                    : "Filter records in the selected report."}
                </span>
              </label>
              {report.statuses && (
                <label className="text-sm font-medium">
                  Status
                  <select
                    className="input mt-1"
                    value={currentFilters.status || "all"}
                    onChange={(event) =>
                      updateFilter("status", event.target.value)
                    }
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
              )}
              {["sales", "credit"].includes(kind) && (
                <InvoiceFilters
                  values={currentFilters}
                  onChange={updateFilter}
                  statusKey="status"
                  creditOnly={kind === "credit"}
                />
              )}
              {["orders", "supplier-due"].includes(kind) &&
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
                      onChange={(event) =>
                        updateFilter(key, event.target.value)
                      }
                    />
                  </label>
                ))}
              {["orders", "inventory", "supplier-due"].includes(kind) && (
                <label className="text-sm font-medium">
                  Supplier
                  <input
                    className="input mt-1"
                    maxLength={120}
                    value={currentFilters.supplier || ""}
                    onChange={(event) =>
                      updateFilter("supplier", event.target.value)
                    }
                  />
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
                  <label className="text-sm font-medium">
                    Stock availability
                    <select
                      className="input mt-1"
                      value={currentFilters.inStock || ""}
                      onChange={(event) =>
                        updateFilter("inStock", event.target.value)
                      }
                    >
                      <option value="">All</option>
                      <option value="true">In stock</option>
                      <option value="false">
                        No available unexpired stock
                      </option>
                    </select>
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
                    onChange={(event) =>
                      updateFilter("days", event.target.value)
                    }
                  />
                </label>
              )}
            </fieldset>
          </section>
          <section
            className="card mt-4 overflow-hidden"
            aria-busy={request.loading || pending}
          >
            <div className="panel-toolbar">
              <SectionHeading title={`${report.label} report`} />
              {request.data && (
                <p className="text-sm text-slate-600">
                  {request.total} records
                  {request.data.summary?.totalAmount != null &&
                    ` · Gross invoiced ${money(request.data.summary.totalAmount)}`}
                  {request.data.summary?.amountDue != null &&
                    kind === "supplier-due" &&
                    ` · Approved balance due ${money(request.data.summary.amountDue)}`}
                </p>
              )}
            </div>
            {request.data ? (
              <p role="status" className="min-h-7 px-4 text-xs text-slate-600">
                {request.loading || pending ? "Updating results…" : ""}
              </p>
            ) : (
              <ApiFeedback request={request} loadingText="Loading report…" />
            )}
            {error && (
              <p role="alert" className="api-error mx-4">
                {error}
              </p>
            )}
            {status && (
              <p role="status" className="p-4 text-sm text-brand-700">
                {status}
              </p>
            )}
            {request.items.length ? (
              <Table>
                <thead className="table-head">
                  <tr>
                    {columns.map(([h]) => (
                      <th scope="col" className="px-4 py-3" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {request.items.map((record, index) => (
                    <tr key={index}>
                      {columns.map(([label, key, format, display]) => (
                        <td className="table-cell" key={label}>
                          {(display || format)?.(record[key]) ??
                            String(record[key] ?? "")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </Table>
            ) : (
              request.data && (
                <div className="empty-message">
                  No {report.label.toLowerCase()} records match these filters.
                </div>
              )
            )}
            <Pagination request={request} />
          </section>
        </>
      )}
    </Layout>
  );
}
