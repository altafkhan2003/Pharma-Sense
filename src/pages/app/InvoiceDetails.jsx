import { ArrowLeft, CircleDollarSign, FileText } from "lucide-react";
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
import { invoiceView, recordPath } from "../../services/records";

export function InvoiceDetails() {
  const { invoiceId } = useParams();
  const navigate = useNavigate();
  const path = recordPath("sales", invoiceId);
  const request = useApiData(path);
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
  return (
    <Layout>
      <PageHeading
        title={invoice.invoiceNumber}
        description="Review the saved invoice and payment status."
        action={back}
      />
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
              ["Customer name", invoice.customer],
              ["Items", invoice.items],
              ["Payment method", invoice.payment],
              ["Total amount", money(invoice.total)],
              ["Payment status", invoice.status],
            ]}
          />
        </section>
        <section className="card p-4 sm:p-5">
          <SectionHeading icon={CircleDollarSign} title="Totals" />
          <dl className="mt-3 divide-y divide-slate-200 tabular-nums">
            {[
              ["Subtotal", invoice.subtotal],
              ["GST", invoice.tax],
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
                {["Medicine", "SKU", "Packs", "Line total"].map((label) => (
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
                  <td className="table-cell">{line.sku}</td>
                  <td className="table-cell">{line.quantity}</td>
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
