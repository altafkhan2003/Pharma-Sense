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
} from "../../services/records";
import { useWrite } from "../../hooks/useWrite";

const reports = {
  inventory: {
    label: "Inventory",
    headers: ["Medicine", "SKU", "Brand", "Stock", "Status", "Expiry"],
    row: (record) => {
      const x = medicineView(record);
      return [x.name, x.sku, x.brand, x.stockQty, x.statusLabel, x.expiryDate];
    },
  },
  expiry: {
    label: "Expiry",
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
      return [x.name, x.brand, x.batch, x.date, x.days, x.state];
    },
  },
  sales: {
    label: "Sales",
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
    headers: ["Order", "Supplier", "Items", "Expected", "Amount", "Status"],
    row: (record) => {
      const x = orderView(record);
      return [
        x.orderNumber,
        x.supplier,
        x.items,
        x.expectedDeliveryDate,
        x.amount,
        x.status,
      ];
    },
  },
};

export function Reports() {
  const [kind, setKind] = useState("inventory");
  const [status, setStatus] = useState("");
  const path = kind === "expiry" ? "/expiry" : `/reports/${kind}`;
  const request = useApiPage(path);
  const report = reports[kind];
  const rows = request.items.map(report.row);
  const { submit: downloadRequest, saving, error, setError } = useWrite();
  function download() {
    setStatus("");
    downloadRequest(
      async () => {
        const records = await fetchAllPages(path);
        exportCsv(
          `pharma-sense-${kind}.csv`,
          report.headers,
          records.map(report.row),
        );
      },
      () => setStatus(`${report.label} CSV download started.`),
    );
  }
  return (
    <Layout>
      <PageHeading
        icon={BarChart3}
        title="Reports"
        description="Review pharmacy records and export a CSV."
      />
      <section className="card p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <label className="w-full max-w-xs text-sm font-medium">
            Report
            <select
              className="input mt-1"
              value={kind}
              disabled={saving}
              onChange={(e) => {
                setKind(e.target.value);
                setStatus("");
                setError("");
              }}
            >
              {Object.entries(reports).map(([key, { label }]) => (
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
              No {report.label.toLowerCase()} records yet. Create a record in
              its module to preview and export it here.
            </div>
          )
        )}
        <Pagination request={request} />
      </section>
    </Layout>
  );
}
