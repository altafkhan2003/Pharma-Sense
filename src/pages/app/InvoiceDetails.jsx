import { ArrowLeft, FileText } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { PageHeading } from "../../components/AppShell";
import { Layout, money } from "../../components/app/PageLayout";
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
        <PageHeading icon={FileText} title="Invoice details" action={back} />
        {path ? (
          <ApiFeedback request={request} loadingText="Loading invoice…" />
        ) : (
          <p role="alert" className="p-3 text-sm text-rose-700">
            Open a saved invoice from the sales page.
          </p>
        )}
      </Layout>
    );
  }
  return (
    <Layout>
      <PageHeading
        icon={FileText}
        title={invoice.invoiceNumber}
        description="Review the saved invoice and payment status."
        action={back}
      />
      <section className="card max-w-3xl p-6">
        <div className="flex items-center justify-between gap-4 border-b pb-5">
          <div>
            <p className="text-xs font-bold tracking-widest text-brand-600">
              INVOICE DETAILS
            </p>
            <h2 className="mt-1 text-xl font-bold">
              Invoice for {invoice.customer}
            </h2>
          </div>
          <span
            className={`status ${invoice.status === "Paid" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}
          >
            {invoice.status}
          </span>
        </div>
        <dl className="mt-6 grid gap-5 sm:grid-cols-2">
          {[
            ["Invoice number", invoice.invoiceNumber],
            ["Customer name", invoice.customer],
            ["Items", invoice.items],
            ["Payment method", invoice.payment],
            ["Total amount", money(invoice.total)],
            ["Payment status", invoice.status],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-slate-400">{label}</dt>
              <dd className="mt-1 font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
        {Array.isArray(invoice.lines) && invoice.lines.length ? (
          <div className="mt-7 border-t pt-5">
            <h3 className="font-bold">Line items</h3>
            <ul className="mt-3 space-y-2">
              {invoice.lines.map((line) => (
                <li
                  className="flex justify-between gap-3 text-sm"
                  key={line.id}
                >
                  <span>
                    {line.medicineName} · {line.sku} × {line.quantity}
                  </span>
                  <span>{money(line.lineTotal)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-right text-sm text-slate-500">
              Subtotal {money(invoice.subtotal)} · GST {money(invoice.tax)}
            </p>
          </div>
        ) : null}
      </section>
    </Layout>
  );
}
