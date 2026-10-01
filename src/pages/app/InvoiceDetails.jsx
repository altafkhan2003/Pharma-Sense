import { ArrowLeft, FileText } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { EmptyState, PageHeading } from "../../components/AppShell";
import { Layout, money } from "../../components/app/PageLayout";
import { getInvoiceHistory } from "../../services/sales";

export function InvoiceDetails() {
  const { invoiceId } = useParams();
  const navigate = useNavigate();
  const invoice = getInvoiceHistory().find((item) => item.id === invoiceId);
  if (!invoice)
    return (
      <Layout>
        <PageHeading
          icon={FileText}
          title="Invoice details"
          description="Review local invoice information."
        />
        <EmptyState
          icon={FileText}
          title="Invoice not found"
          message="This invoice is no longer available in local sales records."
        />
      </Layout>
    );
  return (
    <Layout>
      <PageHeading
        icon={FileText}
        title={invoice.id}
        description={
          invoice.lines
            ? "Browser-local invoice details; payment is not externally verified"
            : "Sample invoice summary; line items are unavailable"
        }
        action={
          <button className="btn-secondary" onClick={() => navigate("/sales")}>
            <ArrowLeft size={18} />
            Back to sales
          </button>
        }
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
            ["Invoice number", invoice.id],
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
        {invoice.lines?.length ? (
          <div className="mt-7 border-t pt-5">
            <h3 className="font-bold">Line items</h3>
            <ul className="mt-3 space-y-2">
              {invoice.lines.map((line, index) => (
                <li
                  className="flex justify-between gap-3 text-sm"
                  key={`${line.sku}-${index}`}
                >
                  <span>
                    {line.name} · {line.sku} × {line.quantity}
                  </span>
                  <span>{money(line.price * line.quantity)}</span>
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
