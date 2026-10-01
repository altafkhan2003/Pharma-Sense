import { useState } from "react";
import { BarChart3, Download } from "lucide-react";
import { PageHeading } from "../../components/AppShell";
import { Layout, Table, money } from "../../components/app/PageLayout";
import { initializeInventory, inventoryStatus } from "../../services/inventory";
import { inventoryExpiry } from "../../services/expiry";
import { getSales } from "../../services/sales";
import { initializeOrders } from "../../services/orders";
import { exportCsv } from "../../services/export";

const choices = {
  inventory: "Inventory",
  expiry: "Expiry",
  sales: "Local sales",
  orders: "Purchase orders",
};
export function Reports() {
  const [kind, setKind] = useState("inventory");
  const [status, setStatus] = useState("");
  const inventory = initializeInventory();
  const datasets = {
    inventory: {
      headers: ["Medicine", "SKU", "Brand", "Stock", "Status", "Expiry"],
      rows: inventory.map((x) => [
        x.name,
        x.sku,
        x.brand,
        x.stockQty,
        inventoryStatus(x),
        x.expiryDate || "",
      ]),
    },
    expiry: {
      headers: [
        "Medicine",
        "Brand",
        "Batch",
        "Expiry date",
        "Days left",
        "State",
      ],
      rows: inventoryExpiry(inventory).map((x) => [
        x.name,
        x.brand,
        x.batch,
        x.date,
        x.days,
        x.state,
      ]),
    },
    sales: {
      headers: ["Invoice", "Customer", "Items", "Payment", "Amount", "Status"],
      rows: getSales().map((x) => [
        x.id,
        x.customer,
        x.items,
        x.payment,
        x.total,
        x.status,
      ]),
    },
    orders: {
      headers: ["Order", "Supplier", "Items", "Expected", "Amount", "Status"],
      rows: initializeOrders().map((x) => [
        x.id,
        x.supplier,
        x.items,
        x.expected,
        x.amount,
        x.status,
      ]),
    },
  };
  const selected = datasets[kind];
  function download() {
    try {
      exportCsv(`pharma-sense-${kind}.csv`, selected.headers, selected.rows);
      setStatus(`${choices[kind]} CSV download started.`);
    } catch {
      setStatus("The CSV could not be prepared. Please try again.");
    }
  }
  return (
    <Layout>
      <PageHeading
        icon={BarChart3}
        title="Reports"
        description="Review the data available in this browser and export a CSV."
      />
      <section className="card p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <label className="w-full max-w-xs text-sm font-medium">
            Report
            <select
              className="input mt-1"
              value={kind}
              onChange={(e) => {
                setKind(e.target.value);
                setStatus("");
              }}
            >
              {Object.entries(choices).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn-primary"
            onClick={download}
            disabled={!selected.rows.length}
          >
            <Download size={18} /> Export CSV
          </button>
        </div>
        <p className="mt-4 text-sm text-slate-500">
          {selected.rows.length} records in this browser. Inventory, suppliers
          and orders may include sample records. Sales exclude sample invoices;
          expiry is calculated from inventory dates.
        </p>
        {status && (
          <p role="status" className="mt-3 text-sm text-brand-700">
            {status}
          </p>
        )}
        {selected.rows.length ? (
          <div className="mt-5">
            <Table>
              <thead className="table-head">
                <tr>
                  {selected.headers.map((h) => (
                    <th scope="col" className="px-4 py-3" key={h}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {selected.rows.map((row, i) => (
                  <tr key={i}>
                    {row.map((cell, j) => (
                      <td className="table-cell" key={j}>
                        {["Amount"].includes(selected.headers[j])
                          ? money(Number(cell))
                          : String(cell ?? "")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        ) : (
          <div className="mt-5 rounded-xl bg-slate-50 p-8 text-center text-slate-600">
            No {choices[kind].toLowerCase()} records yet. Create a record in its
            module to preview and export it here.
          </div>
        )}
      </section>
    </Layout>
  );
}
