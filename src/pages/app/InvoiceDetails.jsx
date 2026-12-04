import { useState } from "react";
import { ArrowLeft, CircleDollarSign, Download, FileText } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { PageHeading } from "../../components/AppShell";
import {
  Layout,
  money,
  InvoiceStatus,
  Table,
  RecordFacts,
  SectionHeading,
} from "../../components/app/PageLayout";
import { useApiData } from "../../hooks/useApiData";
import { ApiFeedback } from "../../components/app/ApiFeedback";
import {
  displayDate,
  displayEventTimestamp,
  invoiceView,
  recordPath,
} from "../../services/records";

import { PaymentDialog } from "../../components/app/PaymentDialog";
import { useCurrentUser } from "../../components/auth/Protected";
import { can, canSettlePayment } from "../../services/permissions";
import { apiRequest } from "../../services/api";
import { downloadBlob } from "../../services/export";
import { useWrite } from "../../hooks/useWrite";

export function InvoiceDetails() {
  const user = useCurrentUser();
  const [paying, setPaying] = useState(false);
  const [feedback, setFeedback] = useState("");
  const { invoiceId } = useParams();
  const navigate = useNavigate();
  const path = recordPath("sales", invoiceId);
  const request = useApiData(path);
  const pdf = useWrite();
  const invoice = request.data ? invoiceView(request.data) : null;
  const back = (
    <button className="btn-secondary" onClick={() => navigate("/sales")}>
      <ArrowLeft size={18} /> Back to sales
    </button>
  );
  if (!invoice) {
    return (
      <Layout>
        <PageHeading title="Invoice details" action={back} />
        {path ? (
          <ApiFeedback request={request} loadingText="Loading invoice…" />
        ) : (
          <p role="alert" className="api-error">
            Open a saved invoice from the sales page.
          </p>
        )}
      </Layout>
    );
  }
  const due = Math.round((invoice.total - invoice.amountPaid) * 100) / 100;
  const canSettle =
    canSettlePayment(user, "credit") &&
    (user?.paymentPolicy !== "enforce" || due > 0) &&
    invoice.payment === "Credit" &&
    ["pending", "partial"].includes(invoice.paymentStatus);
  return (
    <Layout>
      <PageHeading
        title={invoice.invoiceNumber}
        description={
          invoice.documentType === "gst_local"
            ? "Local GST invoice"
            : invoice.documentType === "receipt"
              ? "Sales receipt"
              : "Historical invoice"
        }
        action={
          <>
            {back}
            {can(user, "sales.view") && (
              <button
                type="button"
                className="btn-secondary"
                disabled={pdf.saving}
                onClick={() =>
                  pdf.submit(
                    () =>
                      apiRequest(`${path}/pdf`, { accept: "application/pdf" }),
                    (blob) =>
                      downloadBlob(`${invoice.invoiceNumber}.pdf`, blob),
                  )
                }
              >
                <Download size={16} aria-hidden="true" />
                {pdf.saving ? "Preparing PDF…" : "Download PDF"}
              </button>
            )}
            {canSettle && (
              <button className="btn-primary" onClick={() => setPaying(true)}>
                Clear Credit
              </button>
            )}
          </>
        }
      />
      {pdf.error && (
        <p role="alert" className="api-error mb-4">
          {pdf.error}
        </p>
      )}
      {feedback && (
        <p role="status" className="mb-4 text-sm text-brand-700">
          {feedback}
        </p>
      )}
      {paying && canSettle && (
        <PaymentDialog
          title="Clear Credit"
          path={`${path}/settlement`}
          amount={due}
          close={() => setPaying(false)}
          onSaved={() => {
            setPaying(false);
            setFeedback("Credit payment recorded.");
            request.refresh();
          }}
        />
      )}
      <div className="split-layout">
        <section className="card space-y-4 p-4 sm:p-5">
          <SectionHeading
            icon={FileText}
            title="Invoice details"
            action={<InvoiceStatus status={invoice.paymentStatus} />}
          />
          <RecordFacts
            items={[
              ["Invoice number", invoice.invoiceNumber],
              ["Issued", displayDate(invoice.saleDate)],
              ...(invoice.seller
                ? [
                    ["Seller at issue", invoice.seller.sellerName],
                    ["Seller address", invoice.seller.address],
                    ...(invoice.seller.gstin
                      ? [["Seller GSTIN", invoice.seller.gstin]]
                      : []),
                    ...(invoice.documentType === "gst_local"
                      ? [["Place of supply", invoice.seller.stateName]]
                      : []),
                  ]
                : []),
              ["Customer name", invoice.customer],
              ["Customer phone", invoice.customerPhone || "—"],
              ["Items", invoice.items],
              ["Payment method", invoice.payment],
              ["Total amount", money(invoice.total)],
              ["Payment status", invoice.status],
              ...(invoice.payment === "Credit"
                ? [["Outstanding balance", money(due)]]
                : []),
              ...(invoice.settlementMethod
                ? [
                    ["Settlement method", invoice.settlementMethod],
                    ["Settlement amount", money(invoice.settlementAmount)],
                    [
                      "Recorded",
                      `${displayEventTimestamp(invoice.settledAt)} · ${invoice.settledBy || "—"}`,
                    ],
                  ]
                : []),
            ]}
          />
        </section>
        <section className="card p-4 sm:p-5">
          <SectionHeading icon={CircleDollarSign} title="Totals" />
          <dl className="mt-3 divide-y divide-slate-200 tabular-nums">
            {[
              ["Subtotal", invoice.subtotal],
              ...(invoice.documentType === "gst_local"
                ? [
                    [
                      "CGST",
                      invoice.lines.reduce(
                        (total, line) => total + line.cgstAmount,
                        0,
                      ),
                    ],
                    [
                      invoice.seller.localTaxLabel,
                      invoice.lines.reduce(
                        (total, line) => total + line.localTaxAmount,
                        0,
                      ),
                    ],
                  ]
                : [["GST", invoice.tax]]),
              ["Total amount", invoice.total],
            ].map(([label, amount]) => (
              <div
                className="flex flex-wrap justify-between gap-2 py-3 last:pb-0 last:text-lg last:font-bold"
                key={label}
              >
                <dt>{label}</dt>
                <dd className="font-bold">{money(amount)}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      <section className="card mt-4 overflow-hidden">
        <div className="panel-toolbar">
          <SectionHeading title="Line items" />
        </div>
        {invoice.lines.length ? (
          <Table minWidth={460}>
            <thead className="table-head">
              <tr>
                {[
                  "Medicine",
                  "SKU and HSN",
                  "Batch and expiry",
                  "Quantity",
                  "Unit price",
                  "Line total",
                ].map((label) => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((line) => (
                <tr key={line.id}>
                  <td className="table-cell font-semibold">
                    {line.medicineName}
                  </td>
                  <td className="table-cell">
                    {line.sku}
                    {line.hsnSnapshot && (
                      <span className="block text-xs">
                        HSN {line.hsnSnapshot}
                      </span>
                    )}
                  </td>
                  <td className="table-cell">
                    {line.batchNumber}
                    {line.expirySnapshot && (
                      <span className="block text-xs">
                        {displayDate(line.expirySnapshot)}
                      </span>
                    )}
                  </td>
                  <td className="table-cell">
                    {line.quantity} {line.unitSnapshot || "pack"}
                  </td>
                  <td className="table-cell">{money(line.unitPrice)}</td>
                  <td className="table-cell">{money(line.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <p className="empty-message">No line items recorded.</p>
        )}
      </section>
    </Layout>
  );
}
